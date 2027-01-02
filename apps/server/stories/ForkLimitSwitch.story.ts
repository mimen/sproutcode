import { assert, describe, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";

import { Provider, Story, Thread } from "../testkit/story/Story.ts";

const claudeModel = { instanceId: ProviderInstanceId.make("claude"), model: "claude-opus-5-6" };
const astra = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6.3-astra" };

describe("Spec: a limited thread continues on the model its notice offers", () => {
  const story = Story.make({
    name: "fork-limit-switch",
    defaultModel: claudeModel,
    providers: { claude: { driver: "claudeAgent" }, codex: { driver: "codex" } },
  });
  const { claude, codex } = story.providers;

  it.effect("brings the conversation along, then runs what was queued", () => {
    const t1 = Thread.ref("limit-switch");
    return story(
      Story.runningTurn(t1, "Fix the login page"),
      Story.emit(Provider.assistantMessage(t1, "Found it in session.ts")),
      Story.when(Thread.queue(t1, "Then update the docs")),
      Story.emit(
        Provider.turnFailed(t1, {
          message: "Usage limit reached",
          class: "usage_limit",
          code: "usage_limit",
          resetInMs: 60 * 60_000,
        }),
      ),
      Story.runs(t1, ["failed", "queued"]),

      Story.when(Thread.send(t1, "Continue where you left off.", { modelSelection: astra })),
      Story.call(claude.unloadThread, { threadId: t1 }),
      Story.succeed(claude.unloadThread),
      Story.turnStarts(
        t1,
        /Fix the login page[\s\S]*Found it in session\.ts[\s\S]*Continue where you left off\./,
        { provider: codex, model: "gpt-6.3-astra" },
      ),
      Story.projection(t1, (p) => assert.deepStrictEqual(p.thread.modelSelection, astra)),
      Story.emit(Provider.turnCompleted(t1)),
      Story.turnStarts(t1, /Then update the docs/),
      Story.emit(Provider.turnCompleted(t1)),
    );
  });
});
