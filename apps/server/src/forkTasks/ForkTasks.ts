import { CommandId, MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotId } from "@t3tools/contracts/forkBots";
import {
  FORK_TASK_LONG_MINUTES,
  type ForkTask,
  type ForkTaskAction,
  type ForkTaskActInput,
  type ForkTaskContent,
  ForkTaskError,
  forkTaskGap,
  ForkTaskId,
  ForkTaskResult,
  ForkTaskSaved,
  type ForkTasksSnapshot,
  type ForkTaskState,
  isForkTaskOpen,
} from "@t3tools/contracts/forkTasks";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import { forkTaskMessage } from "./forkTaskText.ts";

/** Time to press Undo before the bot hears of it. */
const TELL_AFTER = Duration.seconds(10);
const TELL_AGAIN_AFTER = Duration.minutes(5);
const RECENT_DAYS = 14;
const RECENT_LIMIT = 30;

const ContentJson = Schema.fromJsonString(ForkTaskSaved);
const ResultJson = Schema.fromJsonString(ForkTaskResult);
const encodeContent = Schema.encodeEffect(ContentJson);
const encodeResult = Schema.encodeEffect(ResultJson);
const decodeContent = Schema.decodeUnknownOption(ContentJson);
const decodeResult = Schema.decodeUnknownOption(ResultJson);

interface Row {
  readonly id: string;
  readonly threadId: string;
  readonly botId: string;
  readonly state: ForkTaskState;
  readonly version: number;
  readonly content: string;
  readonly result: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly tellAt: string | null;
}
const read = (row: Row): ForkTask[] =>
  Option.match(decodeContent(row.content), {
    onNone: () => [],
    onSome: (content) => {
      const result = Option.getOrUndefined(decodeResult(row.result));
      return [
        {
          ...content,
          id: ForkTaskId.make(row.id),
          threadId: row.threadId as ThreadId,
          botId: row.botId,
          state: row.state,
          version: row.version,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          ...(result ? { result } : {}),
        },
      ];
    },
  });

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const ENDED = { done: "done", "hand-back": "handed-back", drop: "dropped" } as const;
function resultOf(
  action: Exclude<ForkTaskAction, { readonly type: "undo" | "snooze" }>,
  questions: number,
): ForkTaskResult | undefined {
  if (action.type === "drop") return undefined;
  const note = action.note?.trim();
  const answers = action.type === "done" ? (action.answers ?? []).slice(0, questions) : [];
  const result = {
    ...(answers.some((answer) => answer.trim()) ? { answers } : {}),
    ...(note ? { note } : {}),
    ...(action.type === "hand-back" && action.reason ? { reason: action.reason } : {}),
  };
  return Object.keys(result).length ? result : undefined;
}

/** The bot a tool call speaks for. */
export interface ForkTaskGiver {
  readonly threadId: ThreadId;
  readonly botId: ForkBotId | null | undefined;
}
export interface ForkTaskGiven {
  readonly content: ForkTaskContent;
  /** False while the agent still prepares it. */
  readonly ready: boolean;
  /** Changes this one instead of making another. */
  readonly change?: { readonly taskId: ForkTaskId; readonly version: number };
}

/** An agent's request that T3 does not take, in words it can act on. */
export class ForkTaskRefused extends Schema.TaggedError<ForkTaskRefused>()("ForkTaskRefused", {
  message: Schema.String,
}) {}
const isRefused = Schema.is(ForkTaskRefused);
const isTaskError = Schema.is(ForkTaskError);
const refuse = (message: string) => new ForkTaskRefused({ message });

export class ForkTasks extends Context.Service<
  ForkTasks,
  {
    /** Whether this bot may hand the user tasks. */
    readonly allows: (botId: ForkBotId | null | undefined) => Effect.Effect<boolean>;
    readonly give: (
      giver: ForkTaskGiver,
      input: ForkTaskGiven,
    ) => Effect.Effect<{ readonly task: ForkTask; readonly note?: string }, ForkTaskRefused>;
    readonly withdraw: (
      giver: ForkTaskGiver,
      taskId: ForkTaskId,
    ) => Effect.Effect<ForkTask, ForkTaskRefused>;
    readonly listFor: (
      giver: ForkTaskGiver,
    ) => Effect.Effect<ReadonlyArray<ForkTask>, ForkTaskRefused>;
    /** What the user does with a task. */
    readonly act: (input: ForkTaskActInput) => Effect.Effect<ForkTask, ForkTaskError>;
    /** Every open task now, and again whenever one changes. */
    readonly snapshots: Stream.Stream<ForkTasksSnapshot, ForkTaskError>;
    /** Tells threads what is due, and answers how long until more is. Null when nothing is left. */
    readonly tellDue: Effect.Effect<Duration.Duration | null>;
    /** Tells each thread in time what the user did, including what a restart left untold. */
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/forkTasks/ForkTasks") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const threads = yield* Threads.ThreadManagementService;
  const settings = yield* ServerSettings.ServerSettingsService;
  const random = yield* SecureRandom.SecureRandom;
  const changes = yield* SubscriptionRef.make(0);
  const changed = SubscriptionRef.update(changes, (count) => count + 1);

  const columns = sql.literal(
    `task_id AS "id", thread_id AS "threadId", bot_id AS "botId", state, version,
     content_json AS "content", result_json AS "result", created_at AS "createdAt",
     updated_at AS "updatedAt", tell_at AS "tellAt"`,
  );
  const isOpen = sql`state IN ('preparing', 'ready')`;
  const find = (id: ForkTaskId) =>
    sql<Row>`SELECT ${columns} FROM fork_tasks WHERE task_id = ${id}`.pipe(
      Effect.map(([row]) => (row ? { row, task: read(row)[0] } : undefined)),
    );

  /** Saves the next version of a task. Undefined when another change came first. */
  const save = Effect.fn("ForkTasks.save")(function* (
    before: { readonly id: ForkTaskId; readonly version: number } | null,
    next: {
      readonly id: ForkTaskId;
      readonly giver: { readonly threadId: ThreadId; readonly botId: ForkBotId };
      readonly state: ForkTaskState;
      readonly content: ForkTaskSaved;
      readonly result?: ForkTaskResult | undefined;
      readonly byUser: boolean;
      readonly tellAt: string | null;
    },
  ) {
    const now = DateTime.formatIso(yield* DateTime.now);
    const content = yield* encodeContent(next.content);
    const result = next.result ? yield* encodeResult(next.result) : null;
    const version = (before?.version ?? 0) + 1;
    const saved = yield* sql.withTransaction(
      Effect.gen(function* () {
        const rows = before
          ? yield* sql<Row>`
              UPDATE fork_tasks SET state = ${next.state}, version = ${version},
                thread_id = ${next.giver.threadId}, content_json = ${content},
                result_json = ${result}, updated_at = ${now}, tell_at = ${next.tellAt}
              WHERE task_id = ${before.id} AND version = ${before.version}
              RETURNING ${columns}`
          : yield* sql<Row>`
              INSERT INTO fork_tasks (task_id, thread_id, bot_id, state, version, content_json,
                result_json, created_at, updated_at, tell_at)
              VALUES (${next.id}, ${next.giver.threadId}, ${next.giver.botId}, ${next.state},
                ${version}, ${content}, ${result}, ${now}, ${now}, ${next.tellAt})
              RETURNING ${columns}`;
        if (rows[0])
          yield* sql`
            INSERT INTO fork_task_history (task_id, version, by_user, state, content_json,
              result_json, at)
            VALUES (${next.id}, ${version}, ${next.byUser ? 1 : 0}, ${next.state}, ${content},
              ${result}, ${now})`;
        return rows[0] && read(rows[0])[0];
      }),
    );
    if (saved) yield* changed;
    return saved;
  });

  const allows: ForkTasks["Service"]["allows"] = (botId) =>
    botId
      ? settings.getSettings.pipe(
          Effect.map(({ forkTaskBotsOff }) => !forkTaskBotsOff.includes(botId)),
          Effect.orElseSucceed(() => false),
        )
      : Effect.succeed(false);

  const giverOf = Effect.fn("ForkTasks.giver")(function* ({ threadId, botId }: ForkTaskGiver) {
    if (!botId || !(yield* allows(botId)))
      return yield* refuse(
        "This thread may not hand the user tasks. Only bots can, unless the user turned it off. Keep the work, or ask with t3_ask_user.",
      );
    return { threadId, botId };
  });
  const own = Effect.fn("ForkTasks.own")(function* (botId: ForkBotId, taskId: ForkTaskId) {
    const found = yield* find(taskId);
    if (!found?.task || found.row.botId !== botId)
      return yield* refuse("No task of yours has this taskId. Look it up with t3_user_task_list.");
    if (found.row.tellAt)
      return yield* refuse(
        "The user just did something with this task. Wait for the message that says what.",
      );
    if (!isForkTaskOpen(found.row.state) && found.row.state !== "handed-back")
      return yield* refuse(`This task is closed (${found.row.state}).`);
    return found.task;
  });
  /** A failed read or write says so, without the database's own words. */
  const orRefused = <A, E, R>(effect: Effect.Effect<A, E | ForkTaskRefused, R>) =>
    effect.pipe(
      Effect.catchCause((cause) => {
        const error = Cause.squash(cause);
        return isRefused(error)
          ? Effect.fail(error)
          : Effect.logWarning("tasks: an agent's change failed", { cause }).pipe(
              Effect.andThen(Effect.fail(refuse("T3 could not save this. Try once more."))),
            );
      }),
    );

  const give: ForkTasks["Service"]["give"] = Effect.fn("ForkTasks.give")(function* (input, given) {
    const giver = yield* giverOf(input);
    const { content, change, ready } = given;
    const gap = forkTaskGap(content);
    if (gap) return yield* refuse(gap);
    const before = change ? yield* own(giver.botId, change.taskId) : null;
    if (change && before && before.version !== change.version)
      return yield* refuse(
        `The task is at version ${before.version} now. Read it with t3_user_task_list first.`,
      );
    if (!before) {
      const rows = yield* sql<Row>`
        SELECT ${columns} FROM fork_tasks
        WHERE bot_id = ${giver.botId} AND (${isOpen} OR state IN ('dropped', 'handed-back'))`;
      const twin = rows.flatMap(read).find((task) => sameTitle(task.title, content.title));
      if (twin?.state === "dropped")
        return yield* refuse("The user dropped this task. Do not bring it back.");
      if (twin)
        return yield* refuse(
          `You already have this task: ${twin.id}, version ${twin.version}, ${twin.state}. Pass that taskId to change it.`,
        );
    }
    const id = before?.id ?? ForkTaskId.make(`task-${yield* random.uuidV4()}`);
    const task = yield* save(before, {
      id,
      giver,
      state: ready ? "ready" : "preparing",
      content,
      byUser: false,
      tellAt: null,
    });
    if (!task) return yield* refuse("The task changed meanwhile. Read it again first.");
    return content.minutes > FORK_TASK_LONG_MINUTES
      ? {
          task,
          note: "This is long. If it is several jobs, split it so each can be done on its own.",
        }
      : { task };
  }, orRefused);

  const withdraw: ForkTasks["Service"]["withdraw"] = Effect.fn("ForkTasks.withdraw")(function* (
    input,
    taskId,
  ) {
    const giver = yield* giverOf(input);
    const before = yield* own(giver.botId, taskId);
    const task = yield* save(before, {
      id: taskId,
      giver,
      state: "withdrawn",
      content: before,
      result: before.result,
      byUser: false,
      tellAt: null,
    });
    return task ?? (yield* refuse("The task changed meanwhile. Read it again first."));
  }, orRefused);

  const listFor: ForkTasks["Service"]["listFor"] = Effect.fn("ForkTasks.listFor")(function* (
    input,
  ) {
    const giver = yield* giverOf(input);
    const rows = yield* sql<Row>`
      SELECT ${columns} FROM fork_tasks
      WHERE bot_id = ${giver.botId} AND (${isOpen} OR state = 'handed-back')
      ORDER BY created_at`;
    return rows.flatMap(read);
  }, orRefused);

  const openStateOf = (taskId: ForkTaskId) =>
    sql<{ readonly state: ForkTaskState }>`
      SELECT state FROM fork_task_history WHERE task_id = ${taskId} AND ${isOpen}
      ORDER BY version DESC LIMIT 1`.pipe(Effect.map(([last]) => last?.state ?? "ready"));
  const failed = new ForkTaskError({ reason: "failed" });
  const act: ForkTasks["Service"]["act"] = Effect.fn("ForkTasks.act")(
    function* ({ taskId, version, action }) {
      const found = yield* find(taskId);
      if (!found?.task) return yield* new ForkTaskError({ reason: "gone" });
      const { row, task } = found;
      if (row.state === "withdrawn") return yield* new ForkTaskError({ reason: "withdrawn" });
      if (row.version !== version) return yield* new ForkTaskError({ reason: "changed" });
      // In the contract for the apps to build on. The server takes it with the rest of outcomes.
      if (action.type === "snooze") return yield* failed;
      const open = isForkTaskOpen(row.state);
      const soon = DateTime.formatIso(DateTime.addDuration(yield* DateTime.now, TELL_AFTER));
      if (open === (action.type === "undo"))
        return yield* new ForkTaskError({ reason: open ? "open" : "closed" });
      const next =
        action.type === "undo"
          ? // Its thread never heard of what is taken back, so there is nothing to tell it.
            { state: yield* openStateOf(taskId), tellAt: row.tellAt ? null : soon }
          : {
              state: ENDED[action.type],
              tellAt: soon,
              result: resultOf(action, task.questions?.length ?? 0),
            };
      const saved = yield* save(task, {
        id: taskId,
        giver: task,
        content: task,
        byUser: true,
        ...next,
      });
      return saved ?? (yield* new ForkTaskError({ reason: "changed" }));
    },
    Effect.catchCause((cause) => {
      const error = Cause.squash(cause);
      return isTaskError(error)
        ? Effect.fail(error)
        : Effect.logWarning("tasks: the user's change failed", { cause }).pipe(
            Effect.andThen(Effect.fail(failed)),
          );
    }),
  );

  const snapshot = Effect.fn("ForkTasks.snapshot")(function* () {
    const since = DateTime.formatIso(
      DateTime.subtractDuration(yield* DateTime.now, Duration.days(RECENT_DAYS)),
    );
    const open = yield* sql<Row>`
      SELECT ${columns} FROM fork_tasks WHERE ${isOpen} ORDER BY created_at`;
    const recent = yield* sql<Row>`
      SELECT ${columns} FROM fork_tasks
      WHERE state IN ('done', 'handed-back', 'dropped') AND updated_at > ${since}
      ORDER BY updated_at DESC LIMIT ${RECENT_LIMIT}`;
    return { open: open.flatMap(read), recent: recent.flatMap(read) };
  });
  const snapshots: ForkTasks["Service"]["snapshots"] = SubscriptionRef.changes(changes).pipe(
    Stream.mapEffect(() =>
      snapshot().pipe(
        // A failure here ends the subscription, and a busy database is free again in a moment.
        Effect.retry({ times: 3, schedule: Schedule.spaced("500 millis") }),
        Effect.tapCause((cause) => Effect.logWarning("tasks: the list read failed", { cause })),
        Effect.mapError(() => failed),
      ),
    ),
  );

  /** True once its thread has the message, or no thread is left to have it. */
  const tell = Effect.fn("ForkTasks.tell")(function* (task: ForkTask) {
    const thread = yield* threads.getThreadShell(task.threadId);
    if (!thread || thread.deletedAt !== null) return true;
    const messageId = `fork-task:${task.id}:${task.version}`;
    const text = forkTaskMessage(task);
    // An archived thread takes no turn, so it reads this when it is next opened.
    if (thread.archivedAt !== null) {
      yield* threads.dispatch({
        type: "thread.bot.inbox",
        commandId: CommandId.make(`server:${messageId}`),
        threadId: task.threadId,
        add: { messageId, text },
      });
      return true;
    }
    yield* threads.sendToThread({
      projectId: thread.projectId,
      commandId: CommandId.make(`server:${messageId}`),
      threadId: task.threadId,
      messageId: MessageId.make(messageId),
      text,
      attachments: [],
      mode: "queue",
      createdBy: "agent",
      creationSource: "server",
    });
    return true;
  });
  const tellDue = Effect.fn("ForkTasks.tellDue")(
    function* () {
      const now = yield* DateTime.now;
      const rows = yield* sql<Row>`
      SELECT ${columns} FROM fork_tasks WHERE tell_at IS NOT NULL ORDER BY tell_at`;
      for (const row of rows) {
        if (row.tellAt! > DateTime.formatIso(now))
          return Duration.millis(Date.parse(row.tellAt!) - DateTime.toEpochMillis(now));
        const [task] = read(row);
        const told = task
          ? yield* tell(task).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("tasks: the thread could not be told", {
                  taskId: row.id,
                  cause,
                }).pipe(Effect.as(false)),
              ),
            )
          : true;
        const again = told
          ? null
          : DateTime.formatIso(DateTime.addDuration(yield* DateTime.now, TELL_AGAIN_AFTER));
        yield* sql`
        UPDATE fork_tasks SET tell_at = ${again}
        WHERE task_id = ${row.id} AND version = ${row.version}`;
      }
      const [left] = yield* sql<{ readonly at: string | null }>`
      SELECT min(tell_at) AS at FROM fork_tasks`;
      return left?.at ? TELL_AGAIN_AFTER : null;
    },
    Effect.uninterruptible,
    (effect) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("tasks: telling threads failed", { cause }).pipe(
            Effect.as(TELL_AGAIN_AFTER),
          ),
        ),
      ),
  );
  const start: ForkTasks["Service"]["start"] = () =>
    forkParked(
      SubscriptionRef.changes(changes).pipe(
        Stream.switchMap(() =>
          Stream.fromEffect(
            Effect.gen(function* () {
              while (true) {
                const wait = yield* tellDue();
                if (!wait) return;
                yield* Effect.sleep(wait);
              }
            }),
          ),
        ),
        Stream.runDrain,
      ),
    );

  return ForkTasks.of({
    allows,
    give,
    withdraw,
    listFor,
    act,
    snapshots,
    tellDue: tellDue(),
    start,
  });
});

export const layer = Layer.effect(ForkTasks, make);
