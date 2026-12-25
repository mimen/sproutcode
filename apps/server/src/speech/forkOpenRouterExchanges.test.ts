import { assert, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import { forkMakeOpenRouterExchanges } from "./forkOpenRouterExchanges.ts";

it.effect(
  "waitIfInFlight waits for the owning exchange to finish and ignores unowned replays (T2)",
  () =>
    Effect.gen(function* () {
      const exchanges = forkMakeOpenRouterExchanges();
      const release = yield* Deferred.make<void>();
      let outcome: string | null = null;

      const finishFiber = yield* exchanges
        .track(
          "state-1",
          true,
          Effect.gen(function* () {
            yield* Deferred.await(release);
            outcome = "signed-in";
          }),
        )
        .pipe(Effect.forkChild);

      yield* Effect.yieldNow;
      // Unowned replay must not clear or interfere with the owning exchange.
      yield* exchanges.track("state-1", false, Effect.void);

      const statusFiber = yield* exchanges.waitIfInFlight("state-1").pipe(Effect.forkChild);
      yield* Effect.yieldNow;
      yield* Deferred.succeed(release, undefined);

      const stillPending = yield* Fiber.join(statusFiber);
      yield* Fiber.join(finishFiber);
      assert.isFalse(stillPending);
      assert.strictEqual(outcome, "signed-in");
    }),
);
