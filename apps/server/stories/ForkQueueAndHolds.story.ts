import { describe, it } from "@effect/vitest";

import { Provider, Story, Thread } from "../testkit/story/Story.ts";

describe("Spec: Queue and Holds", () => {
  it.effect(
    "clears queueHeld when promoting a held queued message over an agent compaction or slash command (F4)",
    () => {
      const story = Story.make({ name: "queue-promote-clears-held-f4" });
      const t1 = Thread.ref("promote-held-compact");
      const t2 = Thread.ref("promote-held-command");
      return story(
        // Case 1: active agent /compact while a user message is held in the queue.
        Story.runningTurn(t1, "initial"),
        Story.when(Thread.queue(t1, "user follow-up")),
        Story.emit(Provider.turnFailed(t1, { message: "transient 502" })),
        Story.runs(t1, ["failed", "queued:held"]),
        Story.when(Thread.send(t1, "/compact", { createdBy: "agent", creationSource: "mcp" })),
        Story.call(Provider.compactThread, { threadId: t1 }),
        Story.succeed(Provider.compactThread),
        Story.emit(Provider.turnRunning(t1)),
        Story.when(Thread.promoteQueued(t1, 0)),
        Story.call(Provider.interruptTurn, { threadId: t1 }),
        Story.succeed(Provider.interruptTurn),
        Story.emit(Provider.turnInterrupted(t1)),
        Story.turnStarts(t1, "user follow-up"),
        Story.emit(Provider.turnCompleted(t1)),
        Story.runs(t1, ["failed", "interrupted", "completed"]),

        // Case 2: active agent turn while a held slash command is first in queue.
        Story.runningTurn(t2, "initial"),
        Story.when(Thread.queue(t2, "/compact")),
        Story.emit(Provider.turnFailed(t2, { message: "transient 502" })),
        Story.runs(t2, ["failed", "queued:held"]),
        Story.when(Thread.send(t2, "agent tick", { createdBy: "agent", creationSource: "mcp" })),
        Story.turnStarts(t2, /agent tick/),
        Story.when(Thread.promoteQueued(t2, 0)),
        Story.emit(Provider.turnCompleted(t2)),
        Story.call(Provider.compactThread, { threadId: t2 }),
        Story.succeed(Provider.compactThread),
        Story.emit(Provider.turnRunning(t2)),
        Story.emit(Provider.turnCompleted(t2)),
        Story.runs(t2, ["failed", "completed", "completed"]),
      );
    },
  );
});
