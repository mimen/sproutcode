import { CommandId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { isDelegatedAppThread } from "@t3tools/contracts/orchestrationV2";
import { formatThreadTitleContext } from "@t3tools/provider-core/server/threadTitleContext";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import {
  currentTitleCheck,
  isSameTitle,
  TITLE_CHECK_EVERY,
  TITLE_CHECK_INSTRUCTIONS,
} from "./ForkTitleDrift.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProjectStore from "./ProjectStore.ts";

// Checks run one at a time, so a provider that hangs would hold up every other thread's.
const CHECK_TIMEOUT = "60 seconds";

/**
 * Fork: every few messages, has the title model say whether a thread's title still names what the
 * user is working on, and marks the thread when it does not.
 */
export class ForkTitleDriftReactor extends Context.Service<
  ForkTitleDriftReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly drain: Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ForkTitleDriftReactor") {}

const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const sql = yield* SqlClient.SqlClient;

  const countUserMessages = (threadId: ThreadId) =>
    sql<{ readonly count: number }>`
      SELECT COUNT(*) AS "count"
      FROM orchestration_v2_projection_messages
      WHERE thread_id = ${threadId}
        AND role = 'user'
        AND json_extract(payload_json, '$.createdBy') = 'user'
        AND json_extract(payload_json, '$.senderThreadId') IS NULL
        AND json_extract(payload_json, '$.linkedSender') IS NULL
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => rows[0]?.count ?? 0),
    );

  const hasDrifted = Effect.fn("ForkTitleDriftReactor.hasDrifted")(function* (threadId: ThreadId) {
    const { thread, messages } = yield* projections.getThreadRecords(threadId, ["messages"], {
      messageRoles: ["user", "assistant"],
    });
    const project = yield* projects.get(thread.projectId);
    const { message } = formatThreadTitleContext(messages.filter((each) => !each.streaming));
    if (Option.isNone(project) || message.length === 0) return false;
    const { settings } = resolveProjectSettings(
      yield* serverSettings.getSettings,
      thread.projectId,
    );
    const result = yield* textGeneration.generateThreadTitle({
      cwd: project.value.workspaceRoot,
      // A fork's title also names history it inherited, which these messages leave out.
      message: thread.forkedFrom === null ? message : `[Earlier content truncated]\n\n${message}`,
      projectTitle: project.value.title,
      previousTitle: thread.title,
      instructions: TITLE_CHECK_INSTRUCTIONS,
      // Empty rather than absent, so a check never looks up the pull requests a thread links.
      linkedContext: "",
      modelSelection: settings.textGenerationModelSelection,
      projectId: thread.projectId,
    });
    return (
      !result.declined && result.title.trim() !== "" && !isSameTitle(result.title, thread.title)
    );
  });

  const check = Effect.fn("ForkTitleDriftReactor.check")(
    function* (threadId: ThreadId) {
      const { thread } = yield* projections.getThreadRecords(threadId, []);
      if (
        thread.deletedAt !== null ||
        thread.archivedAt !== null ||
        thread.settledOverride === "settled" ||
        thread.botId ||
        thread.titleRegeneration != null ||
        isDelegatedAppThread(thread)
      )
        return;
      const last = currentTitleCheck(thread);
      // The mark stays until the title changes or a regeneration keeps it.
      if (last?.drifted) return;
      const userMessages = yield* countUserMessages(threadId);
      const record = Effect.fnUntraced(function* (drifted: boolean) {
        const checkedAt = DateTime.formatIso(yield* DateTime.now);
        yield* orchestrator.dispatch({
          type: "thread.title-check.record",
          commandId: CommandId.make(
            `server:fork-title-check:${threadId}:${userMessages}:${checkedAt}`,
          ),
          threadId,
          check: { title: thread.title, userMessages, drifted, checkedAt },
        });
      });
      // A new title was written for the thread as it is now, so the count starts over from here.
      if (thread.titleCheck && last === undefined) return yield* record(false);
      if (userMessages - (last?.userMessages ?? 0) < TITLE_CHECK_EVERY) return;
      const drifted = yield* hasDrifted(threadId).pipe(
        Effect.timeout(CHECK_TIMEOUT),
        // Counts as a look, so a broken provider is tried every few messages and not on each one.
        Effect.catch((cause) =>
          Effect.logWarning("title check failed", { threadId, cause }).pipe(Effect.as(false)),
        ),
      );
      yield* record(drifted);
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterruptsOnly(cause),
          (cause) =>
            Effect.logWarning("title check could not run", {
              threadId,
              cause: Cause.pretty(cause),
            }),
        ),
      ),
  );

  const worker = yield* makeDrainableWorker(check);

  const start: ForkTitleDriftReactor["Service"]["start"] = () =>
    forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
        event.type === "run.updated" && event.payload.status === "completed"
          ? worker.enqueue(event.threadId)
          : Effect.void,
      ).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("title check event stream failed", { cause }),
        ),
      ),
    );

  return ForkTitleDriftReactor.of({ start, drain: worker.drain });
});

export const layer = Layer.effect(ForkTitleDriftReactor, make);
