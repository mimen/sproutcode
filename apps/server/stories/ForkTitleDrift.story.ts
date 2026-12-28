import { assert, describe, it } from "@effect/vitest";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkTitleCheck } from "@t3tools/contracts/forkTitleDrift";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { beforeEach } from "vite-plus/test";

import { forkTitleDrift, TITLE_CHECK_EVERY } from "../src/orchestration-v2/ForkTitleDrift.ts";
import { Provider, Story, Thread } from "../testkit/story/Story.ts";
import type { CommandBuilder } from "../testkit/story/ThreadCommands.ts";

const rename = (threadId: ThreadId, title: string): CommandBuilder => ({
  _tag: "CommandBuilder",
  label: `rename (${title})`,
  threadId,
  build: (ctx, id) =>
    Effect.succeed({
      type: "thread.metadata.update",
      commandId: ctx.nextCommandId("rename"),
      threadId: id,
      title,
    }),
});

describe("Spec: a thread's row says when its title no longer fits", () => {
  const asked: Array<string | undefined> = [];
  beforeEach(() => void asked.splice(0));
  const story = Story.make({
    name: "fork-title-drift",
    forkBots: true,
    forkTitleModel: ({ previousTitle, message }) => {
      asked.push(previousTitle);
      return message.includes("tax") && previousTitle !== "Tax return"
        ? "Tax return"
        : // A title that only changes case has not drifted.
          (previousTitle ?? "").toUpperCase();
    },
  });
  const turns = (threadId: ThreadId, text: string, count: number) =>
    Array.from({ length: count }, (_, index) => [
      Story.when(Thread.send(threadId, `${text} ${index}`)),
      Story.turnStarts(threadId),
      Story.emit(Provider.turnCompleted(threadId)),
    ]).flat(2);
  const marked = (threadId: ThreadId, expected: boolean) =>
    Story.shell(threadId, (shell) =>
      assert.strictEqual(shell.titleCheck?.drifted ?? false, expected),
    );
  const checks = (threadId: ThreadId, expected: ReadonlyArray<string>) =>
    Story.shell(threadId, () => assert.deepStrictEqual(asked, [...expected]));

  it.effect("looks every few messages, marks a title that drifted, and clears on a rename", () => {
    const t1 = Thread.ref("trip");
    return story(
      Story.when(Thread.create(t1, { title: "Plan the trip" })),
      turns(t1, "book a train", TITLE_CHECK_EVERY - 1),
      checks(t1, []),
      turns(t1, "book a hotel", 1),
      checks(t1, ["Plan the trip"]),
      marked(t1, false),
      turns(t1, "do my tax return", TITLE_CHECK_EVERY),
      checks(t1, ["Plan the trip", "Plan the trip"]),
      marked(t1, true),
      // Marked already, so nothing more to ask.
      turns(t1, "do my tax return", TITLE_CHECK_EVERY),
      checks(t1, ["Plan the trip", "Plan the trip"]),
      Story.when(rename(t1, "Tax return")),
      Story.call(Provider.applyThreadTitle, { threadId: t1 }),
      Story.succeed(Provider.applyThreadTitle),
      marked(t1, false),
      // The first message after a rename starts the count over.
      turns(t1, "do my tax return", TITLE_CHECK_EVERY),
      checks(t1, ["Plan the trip", "Plan the trip"]),
      turns(t1, "do my tax return", 1),
      checks(t1, ["Plan the trip", "Plan the trip", "Tax return"]),
      marked(t1, false),
    );
  });

  it.effect("does not carry the mark into a fork", () => {
    const source = Thread.ref("drifted");
    const fork = Thread.ref("fork");
    return story(
      Story.when(Thread.create(source, { title: "Plan the trip" })),
      turns(source, "do my tax return", TITLE_CHECK_EVERY),
      marked(source, true),
      Story.when(Thread.fork(source, fork, { title: "Plan the trip" })),
      marked(fork, false),
    );
  });

  it("clears once a regeneration keeps the title, and stays when it failed", () => {
    const titleCheck = {
      title: "Plan the trip",
      userMessages: 5,
      drifted: true,
      checkedAt: "2026-12-27T12:00:00.000Z",
    } satisfies ForkTitleCheck;
    const after = (status: "unchanged" | "failed") =>
      forkTitleDrift({
        title: "Plan the trip",
        titleCheck,
        lastTitleRegeneration: {
          status,
          requestId: "command:regenerate" as never,
          completedAt: DateTime.makeUnsafe("2026-12-27T12:01:00.000Z"),
        },
      });
    assert.deepStrictEqual(after("unchanged"), {});
    assert.deepStrictEqual(after("failed"), { titleCheck });
  });
});
