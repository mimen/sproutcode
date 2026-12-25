import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

export const FORK_OPENROUTER_EXCHANGE_TIMEOUT = Duration.seconds(15);
const STATUS_WAIT_TIMEOUT = Duration.seconds(20);

/**
 * Tracks in-flight OpenRouter OAuth code exchanges so `status(state)` waits for the owning
 * exchange to finish (and store its outcome) instead of reporting `"expired"` mid-flight,
 * while protecting the exchange from HTTP route cancellation when a browser tab closes.
 */
export function forkMakeOpenRouterExchanges() {
  const inFlight = new Map<string, Deferred.Deferred<void>>();

  const track = <A, E, R>(
    state: string,
    owned: boolean,
    run: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> => {
    if (!owned) return run;
    return Effect.gen(function* () {
      const done = yield* Deferred.make<void>();
      inFlight.set(state, done);
      return yield* run.pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            if (inFlight.get(state) === done) inFlight.delete(state);
            yield* Deferred.succeed(done, undefined);
          }),
        ),
        Effect.uninterruptible,
      );
    });
  };

  const wrapFinish = <E, R>(
    finish: (state: string, code: string) => Effect.Effect<void, E, R>,
    isOwned: (state: string) => boolean,
  ) =>
    Effect.fn("OpenRouterSignIn.trackFinish")(function* (state: string, code: string) {
      return yield* track(state, isOwned(state), finish(state, code));
    });

  /** Returns `true` if the exchange is still in flight after waiting up to 20s. */
  const waitIfInFlight = Effect.fn("OpenRouterSignIn.waitIfInFlight")(function* (state: string) {
    const done = inFlight.get(state);
    if (done === undefined) return false;
    const settled = yield* Deferred.await(done).pipe(Effect.timeoutOption(STATUS_WAIT_TIMEOUT));
    return Option.isNone(settled);
  });

  return { track, wrapFinish, waitIfInFlight };
}
