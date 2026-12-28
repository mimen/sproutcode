import { describe, expect, it } from "@effect/vitest";
import type { ApplicationStoredEvent } from "@t3tools/contracts/applicationEvent";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import {
  applyShellStreamWireOptions,
  coalesceShellApplicationEvents,
  shellStreamItemFromThreadShell,
  toShellApplicationEvent,
} from "./ShellStream.ts";

describe("diffThreadShell and applyShellStreamWireOptions", () => {
  const at = (ms: number) => DateTime.makeUnsafe(Date.parse("2026-10-01T00:00:00.000Z") + ms);

  it.effect(
    "delivers Inbox revisions between token updates, even when only updatedAt changes",
    () =>
      Effect.gen(function* () {
        const shell = {
          ...liveThreadShell(ThreadId.make("a"), { activeRunId: null }),
          createdAt: at(0),
          updatedAt: at(0),
        };
        const batch = (sequence: number, type: string) => {
          const [stored] = coalesceShellApplicationEvents(
            [type, "assistant_message"].map((item, index) =>
              toShellApplicationEvent({
                sequence: sequence + index,
                event: { threadId: shell.id, type: "turn-item.updated", payload: { type: item } },
              } as ApplicationStoredEvent),
            ),
          );
          if (!stored || !("event" in stored)) throw new Error("missing thread event");
          return shellStreamItemFromThreadShell({
            stored,
            shell: { ...shell, updatedAt: at(sequence) },
          });
        };
        const sent = yield* applyShellStreamWireOptions(
          Stream.fromIterable([
            batch(1, "assistant_message"),
            batch(3, "user_input_request"),
            batch(5, "assistant_message"),
            batch(7, "secret_request"),
            batch(9, "comma_draft"),
          ]),
          { acceptShellDeltas: true },
        ).pipe(
          Stream.runCollect,
          Effect.map((items) => Array.from(items)),
        );
        expect(sent).toMatchObject([
          { kind: "thread.updated", sequence: 2 },
          { kind: "thread.patched", sequence: 4, patch: { updatedAt: at(3) } },
          { kind: "thread.patched", sequence: 8, patch: { updatedAt: at(7) } },
          { kind: "thread.patched", sequence: 10, patch: { updatedAt: at(9) } },
        ]);
      }),
  );
});
