import { assert, it } from "@effect/vitest";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import * as Effect from "effect/Effect";

import {
  COPILOT_TEST_LAYER,
  FakeCopilotRuntime,
  makeFakeCopilotAdapter,
} from "./fakeCopilotSdk.ts";

it.layer(COPILOT_TEST_LAYER)((it) => {
  it.effect("tells Copilot a bot's role", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const copilot = new FakeCopilotRuntime();
        const adapter = yield* makeFakeCopilotAdapter(copilot);
        const harness = yield* AdapterHarness.open(
          {
            ...adapter,
            openSession: (input) =>
              adapter.openSession(input).pipe(
                Effect.map((session) => ({
                  ...session,
                  startTurn: (turn) =>
                    session.startTurn({ ...turn, botInstructions: "You are the scheduler bot." }),
                })),
              ),
          },
          { cwd: "/work/project", model: "auto" },
        );
        const thread = yield* harness.ensureThread();
        yield* thread.turn("Hello");
        const { systemMessage } = copilot.session.options;
        assert.include(JSON.stringify(systemMessage), "You are the scheduler bot.");
      }),
    ),
  );
});
