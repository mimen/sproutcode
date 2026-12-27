import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { assert } from "@effect/vitest";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as TestClock from "effect/testing/TestClock";

import * as ClaudeAdapter from "./ClaudeAdapter.ts";
import { FORK_DEFERRED_TOOL_SETTINGS_NOTICE } from "./forkClaudeBackgroundPolicy.ts";

/** Non-narrowing check so the upstream add-server branch below stays untouched. */
export const isForkAddServerChange = (change: string): boolean => change === "add server";

/**
 * Verifies through ClaudeAdapter itself that a user turn after adding a global MCP server
 * reuses the live process while ScheduleWakeup is active, emits one visible deferred-settings
 * notice, still refuses permission/runtimePolicy changes, preserves the wakeup, and loads the
 * new MCP server on the fresh process once background work ends.
 */
export const assertForkAddServerReusesLiveTurn = Effect.fnUntraced(function* (input: {
  readonly h: {
    readonly startTurn: (
      text: string,
      options?: {
        readonly providerTurnOrdinal?: number;
        readonly runtimePolicy?: { readonly runtimeMode?: "approval-required" };
      },
    ) => Effect.Effect<unknown, ProviderAdapter.ProviderAdapterError>;
    readonly startWakeTurn: (
      text: string,
      options?: { readonly providerTurnOrdinal?: number },
    ) => Effect.Effect<unknown, ProviderAdapter.ProviderAdapterError>;
    readonly finishTurn: (text?: string) => Effect.Effect<unknown>;
    readonly awaitContinuation: (count: number) => Effect.Effect<unknown>;
    readonly hasPendingBackgroundWork: Effect.Effect<boolean>;
    readonly publishedRoster: () => ReadonlyArray<unknown>;
    readonly claude: {
      readonly emitAndWait: (frame: SDKMessage) => Effect.Effect<unknown>;
      readonly closeCount: () => number;
      readonly processCount: () => number;
      readonly latestOptions: () =>
        | {
            readonly resume?: string;
            readonly mcpServers?: Record<string, unknown>;
          }
        | undefined;
    };
    readonly harness: {
      readonly eventsOf: (type: "turn_item.updated") => ReadonlyArray<{
        readonly turnItem: { readonly type: string; readonly message?: string };
      }>;
      readonly terminals: () => ReadonlyArray<{ readonly status: string }>;
    };
  };
  readonly wakeTurnInit: SDKMessage;
  readonly assistantText: (text: string) => SDKMessage;
  readonly firedAfter: "30 seconds" | "60 seconds";
  readonly nativeSession: string;
}) {
  const { h, wakeTurnInit, assistantText, firedAfter, nativeSession } = input;
  const notices = () =>
    h.harness
      .eventsOf("turn_item.updated")
      .flatMap((e) =>
        e.turnItem.type === "system_notice" && e.turnItem.message !== undefined
          ? [e.turnItem.message]
          : [],
      );

  // User turn after global MCP server addition reuses the live process and emits one notice.
  yield* h.startTurn("Read my files.", { providerTurnOrdinal: 3 });
  yield* h.claude.emitAndWait(wakeTurnInit);
  yield* h.claude.emitAndWait(assistantText("Still running."));
  yield* h.finishTurn("Still running.");
  assert.equal(h.claude.closeCount(), 0);
  assert.equal(h.claude.processCount(), 1);
  assert.deepEqual(notices(), [FORK_DEFERRED_TOOL_SETTINGS_NOTICE]);
  assert.isTrue(yield* h.hasPendingBackgroundWork);

  // A second user turn with the same deferred MCP change reuses the process without repeating the notice.
  yield* h.startTurn("Any progress?", { providerTurnOrdinal: 4 });
  yield* h.claude.emitAndWait(wakeTurnInit);
  yield* h.claude.emitAndWait(assistantText("Working."));
  yield* h.finishTurn("Working.");
  assert.equal(h.claude.processCount(), 1);
  assert.deepEqual(notices(), [FORK_DEFERRED_TOOL_SETTINGS_NOTICE]);

  // A permission/runtimePolicy change still refuses replacement while scheduled work is active.
  const refused = yield* Effect.exit(
    h.startTurn("Require approval.", {
      providerTurnOrdinal: 5,
      runtimePolicy: { runtimeMode: "approval-required" },
    }),
  );
  assert.isTrue(Exit.isFailure(refused));
  if (Exit.isFailure(refused)) {
    assert.instanceOf(
      (Cause.squash(refused.cause) as { readonly cause?: unknown }).cause,
      ClaudeAdapter.ClaudeBackgroundWorkBlocksQueryReplacementError,
    );
  }
  assert.equal(h.claude.closeCount(), 0);

  // The scheduled wakeup still fires and completes cleanly.
  yield* TestClock.adjust(firedAfter);
  yield* h.claude.emitAndWait(wakeTurnInit);
  yield* h.awaitContinuation(1);
  yield* h.startWakeTurn("say WOKE", { providerTurnOrdinal: 6 });
  yield* h.claude.emitAndWait(assistantText("WOKE"));
  yield* h.finishTurn("WOKE");
  assert.equal(h.harness.terminals().at(-1)?.status, "completed");
  assert.isFalse(yield* h.hasPendingBackgroundWork);

  // Once scheduled work ends, the next user turn opens a fresh process with the new MCP server.
  yield* h.startTurn("Read my files.", { providerTurnOrdinal: 7 });
  assert.equal(h.claude.processCount(), 2);
  assert.equal(h.claude.latestOptions()?.resume, nativeSession);
  assert.include(h.claude.latestOptions()?.mcpServers?.files as object, { command: "files" });
  yield* h.finishTurn();
});
