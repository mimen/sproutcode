import { describe, it } from "@effect/vitest";

import { Provider, Story, Thread } from "../testkit/story/Story.ts";

describe("Regressions: Delegated Completion & Restart Recovery", () => {
  it.effect(
    "notes undelivered delegated child completions on the parent's next turn after a wake fails before prompt delivery (E1)",
    () => {
      const parent = Thread.ref("wake-note-parent");
      const child = Thread.ref("wake-note-child");
      const noteStory = Story.make({ name: "delegated-wake-undelivered-note-e1" });
      return noteStory(
        Story.runningTurn(parent, "Delegate work"),
        Story.when(Thread.delegate(parent, "Run checks", { as: child, completionWake: "always" })),
        Story.turnStarts(child, /Run checks/),
        Story.emit(Provider.turnCompleted(parent)),

        Story.emit(Provider.assistantMessage(child, "CHECKS_PASSED")),
        Story.emit(Provider.turnCompleted(child)),

        // Wake fails before prompt delivery through its retry budget (3 attempts).
        Story.call(Provider.startTurn, { threadId: parent, text: /CHECKS_PASSED/ }),
        Story.fail(
          Provider.startTurn,
          Provider.startError("transient failure 1", { refusedBeforePrompt: true }),
        ),
        Story.advance("5 seconds"),
        Story.call(Provider.startTurn, { threadId: parent, text: /CHECKS_PASSED/ }),
        Story.fail(
          Provider.startTurn,
          Provider.startError("transient failure 2", { refusedBeforePrompt: true }),
        ),
        Story.advance("30 seconds"),
        Story.call(Provider.startTurn, { threadId: parent, text: /CHECKS_PASSED/ }),
        Story.fail(
          Provider.startTurn,
          Provider.startError("transient failure 3", { refusedBeforePrompt: true }),
        ),
        Story.runs(parent, ["completed", "failed", "failed", "failed"]),

        // Next turn on the parent must be told the child result never reached it.
        Story.when(Thread.send(parent, "Continue where you left off.")),
        Story.call(Provider.startTurn, {
          threadId: parent,
          text: /undelivered|never reached|task_status/i,
        }),
        Story.succeed(Provider.startTurn),
        Story.emit(Provider.turnRunning(parent)),
        Story.emit(Provider.turnCompleted(parent)),
      );
    },
  );
});
