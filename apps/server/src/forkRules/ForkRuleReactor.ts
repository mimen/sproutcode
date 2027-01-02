import type { RunId } from "@t3tools/contracts/baseSchemas";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import { forkParked } from "../serverActivation.ts";
import { recordForkRuleUses } from "./forkRuleUses.ts";
import { makeForkRulesReader } from "./readForkRules.ts";

/** Fork: keeps what agents say they did under a rule. It looks when a run is over, never while it writes. */
export class ForkRuleReactor extends Context.Service<
  ForkRuleReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly drain: Effect.Effect<void>;
  }
>()("t3/forkRules/ForkRuleReactor") {}

const OVER = new Set(["completed", "interrupted", "failed", "cancelled"]);

const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const sql = yield* SqlClient.SqlClient;
  const readRules = yield* makeForkRulesReader(sql);
  const worker = yield* makeDrainableWorker((runId: RunId) =>
    recordForkRuleUses(sql, runId, readRules).pipe(
      Effect.catchCauseIf(
        (cause) => !Cause.hasInterruptsOnly(cause),
        (cause) => Effect.logWarning("rules: uses not kept", { runId, cause: Cause.pretty(cause) }),
      ),
    ),
  );
  return ForkRuleReactor.of({
    start: Effect.fn("ForkRuleReactor.start")(() =>
      forkParked(
        Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
          event.type === "run.updated" && OVER.has(event.payload.status)
            ? worker.enqueue(event.payload.id)
            : Effect.void,
        ).pipe(
          Effect.catchCause((cause) => Effect.logWarning("rules: event stream failed", { cause })),
        ),
      ),
    ),
    drain: worker.drain,
  });
});

export const layer = Layer.effect(ForkRuleReactor, make);
