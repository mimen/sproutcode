import { assert, it } from "@effect/vitest";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import * as Effect from "effect/Effect";

import {
  COPILOT_TEST_LAYER,
  FakeCopilotRuntime,
  makeFakeCopilotAdapter,
} from "./fakeCopilotSdk.ts";

it.layer(COPILOT_TEST_LAYER)("Copilot bot threads", (it) => {
  it.effect("tells a thread that becomes a bot's from its next turn, in the same session", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const copilot = new FakeCopilotRuntime();
        const harness = yield* AdapterHarness.open(yield* makeFakeCopilotAdapter(copilot), {
          cwd: "/work/project",
          model: "auto",
        });
        const thread = yield* harness.ensureThread();
        const told = () => copilot.sessions.at(-1)!.options.systemMessage?.content ?? "";
        yield* thread.turn("Hello");
        const id = copilot.sessions.at(-1)!.sessionId;
        assert.notInclude(told(), "<bot");
        yield* thread.turn("And now?", { botInstructions: '<bot id="news">Ask early.</bot>' });
        assert.include(told(), '<bot id="news">Ask early.</bot>');
        assert.equal(copilot.sessions.at(-1)!.sessionId, id);
      }),
    ),
  );
});
