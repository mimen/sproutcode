// Sends the answers that were still in the queue when the server stopped. Upstream holds what is
// queued for the user to look over, and has nothing that starts the rest once the server is back.
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { isForkInboxAnswer } from "@t3tools/contracts/forkInbox";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";

import { forkParked } from "../serverActivation.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

export class ForkQueuedAnswerReactor extends Context.Service<
  ForkQueuedAnswerReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly drain: Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ForkQueuedAnswerReactor") {}

const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const outbox = yield* EffectOutbox.EffectOutboxV2;

  const send = Effect.fn("ForkQueuedAnswerReactor.send")(
    function* (threadId: ThreadId) {
      const { runs } = yield* projections.getThreadRecords(threadId, ["runs"], {
        messageRoles: [],
      });
      const waits = runs.some(
        (run) =>
          run.status === "queued" &&
          run.queueHeld !== true &&
          isForkInboxAnswer({ id: run.userMessageId }),
      );
      if (!waits) return;
      // Nothing starts while the last turn's checkpoint is still being saved, and one that was
      // already recorded before the stop says nothing when it is done.
      yield* Effect.forEach(
        runs.filter(({ status }) => status === "completed").slice(-1),
        (run) => outbox.awaitSettled(`effect:checkpoint.capture:${run.id}`),
        { discard: true },
      );
      yield* orchestrator.resumeQueuedRuns;
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterruptsOnly(cause),
          (cause) =>
            Effect.logWarning("queued answer was not sent", {
              threadId,
              cause: Cause.pretty(cause),
            }),
        ),
      ),
  );
  // One thread's checkpoint must not keep another thread's answer waiting.
  const sweep = projections
    .getRecoveryThreadIds("queued-runs")
    .pipe(
      Effect.flatMap((threadIds) =>
        Effect.forEach(threadIds, send, { concurrency: "unbounded", discard: true }),
      ),
    );
  const worker = yield* makeDrainableWorker((_: "sweep") => sweep);

  const start: ForkQueuedAnswerReactor["Service"]["start"] = () =>
    forkParked(worker.enqueue("sweep"));

  return ForkQueuedAnswerReactor.of({ start, drain: worker.drain });
});

export const layer = Layer.effect(ForkQueuedAnswerReactor, make);
