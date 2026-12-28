// Lets the user press a card again once the turn that was working on it is over.
import { CommandId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import { forkParked } from "../serverActivation.ts";
import { isStandingSecretCard } from "./ForkSecretCards.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { isTerminalRunStatus } from "./ThreadManagementService.ts";

export class ForkAccessCardReactor extends Context.Service<
  ForkAccessCardReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly drain: Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ForkAccessCardReactor") {}

const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;

  const release = Effect.fn("ForkAccessCardReactor.release")(
    function* (threadId: ThreadId) {
      const { turnItems } = yield* projections.getThreadRecords(threadId, ["turnItems"], {
        turnItemTypes: ["secret_request"],
        turnItemStatuses: ["waiting"],
        messageRoles: [],
      });
      for (const card of turnItems)
        if (isStandingSecretCard(card) && card.forkAccess?.waiting)
          yield* orchestrator.dispatch({
            type: "fork.secret-card.record",
            commandId: CommandId.make(`server:fork-access-release:${card.id}:${card.forkRevision}`),
            threadId,
            turnItemId: card.id,
            change: { type: "release" },
          });
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterruptsOnly(cause),
          (cause) =>
            Effect.logWarning("access card release failed", {
              threadId,
              cause: Cause.pretty(cause),
            }),
        ),
      ),
  );
  const worker = yield* makeDrainableWorker(release);

  const start: ForkAccessCardReactor["Service"]["start"] = () =>
    forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
        event.type === "run.updated" && isTerminalRunStatus(event.payload.status)
          ? worker.enqueue(event.threadId)
          : Effect.void,
      ).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("access card event stream failed", { cause }),
        ),
      ),
    );

  return ForkAccessCardReactor.of({ start, drain: worker.drain });
});

export const layer = Layer.effect(ForkAccessCardReactor, make);
