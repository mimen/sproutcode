import * as TextGenerationOperations from "@t3tools/provider-core/server/textGenerationOperations";
import { CALM_HOST_PRESSURE } from "@t3tools/contracts/resourceTelemetry";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type * as SqlClient from "effect/sql/SqlClient";

import * as ForkBotLimits from "../../src/orchestration-v2/ForkBotLimits.ts";
import * as ForkBotRetryReactor from "../../src/orchestration-v2/ForkBotRetryReactor.ts";
import * as ForkCrashResumeReactor from "../../src/orchestration-v2/ForkCrashResumeReactor.ts";
import * as ForkInboxFollowReactor from "../../src/orchestration-v2/ForkInboxFollowReactor.ts";
import * as ForkInboxTalkReactor from "../../src/orchestration-v2/ForkInboxTalkReactor.ts";
import * as ForkAccessCardReactor from "../../src/orchestration-v2/ForkAccessCardReactor.ts";
import * as ForkQueuedAnswerReactor from "../../src/orchestration-v2/ForkQueuedAnswerReactor.ts";
import type * as EffectOutbox from "../../src/orchestration-v2/EffectOutbox.ts";
import * as ForkOneShotSettleReactor from "../../src/orchestration-v2/ForkOneShotSettleReactor.ts";
import * as ForkTitleDriftReactor from "../../src/orchestration-v2/ForkTitleDriftReactor.ts";
import type * as Orchestrator from "../../src/orchestration-v2/Orchestrator.ts";
import type * as ProjectionStore from "../../src/orchestration-v2/ProjectionStore.ts";
import * as ProjectStore from "../../src/orchestration-v2/ProjectStore.ts";
import type * as ThreadManagementService from "../../src/orchestration-v2/ThreadManagementService.ts";
import * as HostResources from "../../src/resourceTelemetry/HostResources.ts";
import * as ServerSettings from "../../src/serverSettings.ts";
import * as TextGeneration from "../../src/textGeneration/TextGeneration.ts";
import { testPeers } from "../../src/forkTasks/forkTaskPeers.testkit.ts";
import * as ForkHarnessSettings from "../forkHarnessSettings.ts";

type Services =
  | EffectOutbox.EffectOutboxV2
  | Orchestrator.OrchestratorV2
  | ProjectionStore.ProjectionStoreV2
  | ThreadManagementService.ThreadManagementService
  | ForkHarnessSettings.ForkHarnessSettings
  | SqlClient.SqlClient;

/** Stories make threads without the project they name. */
const STORY_PROJECT = {
  title: "Story",
  hasCustomTitle: false,
  workspaceRoot: "/story",
  defaultModelSelection: null,
  defaultThreadEnvMode: null,
  autoPull: false,
  faviconPath: null,
  projectIcon: null,
  scripts: [],
  trackedFolders: [],
  pinnedAt: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
};

/** Stands in for the title model, which otherwise finds that every title fits. */
export type StoryTitleModel = (input: TextGeneration.ThreadTitleGenerationInput) => string;

/** Runs the reactors that keep bots, their Inbox items, crashed runs and one-shot threads going, rebuilt from nothing when a story restarts the server. */
export const make = Effect.fn("Story.ForkBotsRuntime.make")(function* (
  harness: Context.Context<Services>,
  titleModel: StoryTitleModel = ({ previousTitle }) => previousTitle ?? "",
) {
  const runtime = Context.add(
    harness,
    ServerSettings.ServerSettingsService,
    Context.get(harness, ForkHarnessSettings.ForkHarnessSettings),
  );
  const storyScope = yield* Effect.scope;
  let current:
    | {
        readonly scope: Scope.Closeable;
        readonly drain: Effect.Effect<void>;
      }
    | undefined;
  const stop = Effect.suspend(() => {
    const running = current;
    current = undefined;
    return running === undefined ? Effect.void : Scope.close(running.scope, Exit.void);
  });
  const start = Effect.gen(function* () {
    const scope = yield* Scope.fork(storyScope);
    yield* Effect.gen(function* () {
      const reactor = yield* ForkBotRetryReactor.ForkBotRetryReactor;
      const talk = yield* ForkInboxTalkReactor.ForkInboxTalkReactor;
      const crashes = yield* ForkCrashResumeReactor.ForkCrashResumeReactor;
      yield* reactor.start();
      yield* talk.start();
      const oneShots = yield* ForkOneShotSettleReactor.ForkOneShotSettleReactor;
      yield* crashes.start();
      yield* oneShots.start();
      const titles = yield* ForkTitleDriftReactor.ForkTitleDriftReactor;
      yield* titles.start();
      const accessCards = yield* ForkAccessCardReactor.ForkAccessCardReactor;
      yield* accessCards.start();
      const queuedAnswers = yield* ForkQueuedAnswerReactor.ForkQueuedAnswerReactor;
      yield* queuedAnswers.start();
      const follows = yield* ForkInboxFollowReactor.ForkInboxFollowReactor;
      yield* follows.start();
      current = {
        scope,
        drain: Effect.all(
          [
            reactor.drain,
            talk.drain,
            crashes.drain,
            oneShots.drain,
            titles.drain,
            accessCards.drain,
            queuedAnswers.drain,
            follows.drain,
          ],
          {
            discard: true,
          },
        ),
      };
    }).pipe(
      Effect.provide(
        yield* Layer.buildWithScope(
          Layer.mergeAll(
            ForkBotRetryReactor.makeLayer().pipe(Layer.provide(ForkBotLimits.layer)),
            ForkInboxTalkReactor.layer,
            ForkOneShotSettleReactor.layer,
            ForkAccessCardReactor.layer,
            ForkQueuedAnswerReactor.layer,
            ForkInboxFollowReactor.layer.pipe(Layer.provide(testPeers())),
            ForkTitleDriftReactor.layer.pipe(
              Layer.provide([
                Layer.succeed(TextGeneration.TextGeneration, {
                  // Only titles are asked for here; anything else gets a reply that fails to decode.
                  ...TextGenerationOperations.fromRunner("ForkBotsRuntime", (request) =>
                    TextGenerationOperations.decodeJsonReply(request, "ForkBotsRuntime", "{}"),
                  ),
                  generateThreadTitle: (input) => Effect.sync(() => ({ title: titleModel(input) })),
                }),
                Layer.effect(
                  ProjectStore.ProjectStoreV2,
                  Effect.map(ProjectStore.ProjectStoreV2, (real) => ({
                    ...real,
                    get: (projectId) => Effect.succeedSome({ ...STORY_PROJECT, projectId }),
                  })),
                ).pipe(Layer.provide(ProjectStore.layer)),
              ]),
            ),
            ForkCrashResumeReactor.layer.pipe(
              Layer.provide(
                // The machine running the stories must not decide how long one waits.
                Layer.succeed(
                  HostResources.HostResources,
                  HostResources.HostResources.of({
                    read: Effect.die("stories read no host resources"),
                    pressure: Stream.make(CALM_HOST_PRESSURE),
                    readPressure: Effect.succeed({ ...CALM_HOST_PRESSURE, unmeasured: [] }),
                  }),
                ),
              ),
            ),
          ),
          scope,
        ).pipe(Effect.provide(runtime)),
      ),
      Scope.provide(scope),
    );
  });
  yield* start;
  return {
    stop,
    start,
    drain: Effect.suspend(() => current?.drain ?? Effect.void),
  };
});
