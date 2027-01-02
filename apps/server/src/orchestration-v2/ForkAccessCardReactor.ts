// Lets the user press a card again once the turn that was working on it is over.
import { CommandId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import { forkParked } from "../serverActivation.ts";
import { isStandingSecretCard } from "./ForkSecretCards.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { isTerminalRunStatus } from "./ThreadManagementService.ts";
import { readablePayload } from "./ForkReadableRows.ts";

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
  const sql = yield* SqlClient.SqlClient;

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
            // New each time: one sent while another turn is next does nothing, and must not use up
            // the id of the one that counts.
            commandId: CommandId.make(`server:fork-access-release:${yield* randomUuidV4}`),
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

  /** A turn can end while the server is down, which no event tells. */
  const sweep = sql<{ readonly threadId: string }>`
    SELECT DISTINCT card.thread_id AS "threadId"
    FROM orchestration_v2_projection_turn_items card INDEXED BY fork_turn_items_waiting_secret_idx
    WHERE card.type = 'secret_request' AND card.status = 'waiting'
      AND json_type(${readablePayload(sql, "card")}, '$.forkAccess.waiting') = 'object'`.pipe(
    Effect.flatMap((rows) =>
      Effect.forEach(rows, (row) => worker.enqueue(ThreadId.make(row.threadId)), { discard: true }),
    ),
    Effect.catchCause((cause) => Effect.logWarning("access card sweep failed", { cause })),
  );

  const watch = Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
    event.type === "run.updated" && isTerminalRunStatus(event.payload.status)
      ? worker.enqueue(event.threadId)
      : Effect.void,
  ).pipe(
    Effect.catchCause((cause) => Effect.logWarning("access card event stream failed", { cause })),
  );

  const start: ForkAccessCardReactor["Service"]["start"] = () =>
    // Together, so that no turn ends unseen between the two.
    forkParked(Effect.all([watch, sweep], { concurrency: "unbounded", discard: true }));

  return ForkAccessCardReactor.of({ start, drain: worker.drain });
});

export const layer = Layer.effect(ForkAccessCardReactor, make);
