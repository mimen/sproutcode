import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { ForkBotId } from "@t3tools/contracts/forkBots";
import { ForkTaskPayment } from "@t3tools/contracts/forkTaskPayment";
import {
  FORK_TASK_LONG_MINUTES,
  type ForkTask,
  type ForkTaskAction,
  type ForkTaskActInput,
  type ForkTaskContent,
  ForkTaskError,
  forkPaymentPart,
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
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as Struct from "effect/Struct";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as ServerConfig from "../config.ts";
import * as AttachmentClaims from "../orchestration-v2/AttachmentClaims.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import {
  forkFeedbackKey,
  givenFeedback,
  readForkFeedbackOn,
  removeForkItemFeedback,
  saveForkItemFeedback,
} from "../orchestration-v2/forkItemFeedbackTable.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import { copyForkTasksBack, openForkTaskStore } from "./forkTaskStore.ts";
import { makeForkTaskTeller } from "./forkTaskTell.ts";
import { forkTaskMessage } from "./forkTaskText.ts";

/** Time to press Undo before the bot hears of it. */
export const TELL_AFTER = Duration.seconds(10);
export const TELL_AGAIN_AFTER = Duration.minutes(5);
/** Due this long after the change, it failed before: a first try is due after `TELL_AFTER`. */
const TRIED_BEFORE_MS = Duration.toMillis(Duration.minutes(1));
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
  readonly snoozedUntil: string | null;
  readonly waitingSince: string | null;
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
          ...(row.snoozedUntil ? { snoozedUntil: row.snoozedUntil } : {}),
          ...(row.waitingSince ? { waitingSince: row.waitingSince } : {}),
          ...(row.tellAt && Date.parse(row.tellAt) - Date.parse(row.updatedAt) > TRIED_BEFORE_MS
            ? { untold: true }
            : {}),
        },
      ];
    },
  });

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const PAID_DAYS = 60;
/** What tells one payment from another. */
const Paid = ForkTaskPayment.mapFields(Struct.pick(["payee", "amount", "currency", "for"]));
const decodePaid = Schema.decodeUnknownOption(Schema.fromJsonString(Paid));
const samePayment = (a: typeof Paid.Type | undefined, b: ForkTaskPayment) =>
  a !== undefined &&
  sameTitle(a.payee, b.payee) &&
  Number(a.amount) === Number(b.amount) &&
  a.currency === b.currency &&
  sameTitle(a.for, b.for);

/** It ended with its bot asking the payee first, so it is meant to come back. */
const isToConfirm = ({ outcomes, result }: ForkTask) =>
  outcomes?.find(({ label }) => label === result?.outcome)?.confirms === true;

const ENDED = { done: "done", "hand-back": "handed-back", drop: "dropped" } as const;
type Said = Exclude<ForkTaskAction, { readonly type: "undo" | "snooze" }>;

/** What they picked and filled in. Undefined when the task no longer has that outcome. */
function pickedOf(action: Said, task: ForkTask): ForkTaskResult | undefined {
  if (action.type !== "done") return {};
  const { outcome: label, fields: given = {} } = action;
  if (!task.outcomes) {
    // Every app adds the one outcome itself, and it asks the questions saved with the task.
    const answers = (task.questions ?? []).map(
      (_, index) => action.answers?.[index] ?? given[`question-${index}`] ?? "",
    );
    return answers.some((answer) => answer.trim()) ? { answers } : {};
  }
  if (label === undefined) return {};
  const outcome = task.outcomes.find((other) => other.label === label);
  if (!outcome) return undefined;
  const filled = (outcome.questions ?? []).flatMap(({ id }) => {
    const value = given[id]?.trim();
    return value ? [[id, value] as const] : [];
  });
  return {
    outcome: label,
    ...(filled.length ? { fields: Object.fromEntries(filled) } : {}),
  };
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
    /** Says that some task changed, once at first. */
    readonly changes: Stream.Stream<unknown>;
    /** Every open task, whichever bot gave it. */
    readonly open: Effect.Effect<readonly ForkTask[], ForkTaskError>;
    /** Tells threads what is due, and answers how long until more is. Null when nothing is left. */
    readonly tellDue: Effect.Effect<Duration.Duration | null>;
    /** Tells each thread in time what the user did, including what a restart left untold. */
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/forkTasks/ForkTasks") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const tellThread = yield* makeForkTaskTeller;
  const settings = yield* ServerSettings.ServerSettingsService;
  const random = yield* SecureRandom.SecureRandom;
  const changes = yield* SubscriptionRef.make(0);
  const uploads = yield* Effect.context<
    ServerConfig.ServerConfig | FileSystem.FileSystem | DocumentText.DocumentText
  >();
  /** Uploads expire, so they become the thread's own before it is told of them. */
  const claim = (threadId: ThreadId, attachments: readonly ChatAttachment[]) =>
    AttachmentClaims.claimPendingAttachments({ threadId, attachments }).pipe(
      Effect.map((claimed) => claimed.attachments),
      Effect.provide(uploads),
    );
  const changed = SubscriptionRef.update(changes, (count) => count + 1);

  const store = yield* openForkTaskStore(sql);
  const table = sql(store.table);
  const history = sql(store.history);
  const idColumn = sql(store.id);
  const isTask = store.moved ? sql`type = 'task'` : sql`1 = 1`;
  /** An older build reads the old tables for one release. Failing that must not undo the change. */
  const copyBack = (ids: readonly string[]) =>
    store.moved
      ? copyForkTasksBack(sql, ids).pipe(
          sql.withTransaction,
          Effect.catchCause((cause) =>
            Effect.logWarning("tasks: an older build will not see this change", { ids, cause }),
          ),
        )
      : Effect.void;
  const columns = sql.literal(
    `${store.id} AS "id", thread_id AS "threadId", bot_id AS "botId", state, version,
     content_json AS "content", result_json AS "result", created_at AS "createdAt",
     updated_at AS "updatedAt", tell_at AS "tellAt", snoozed_until AS "snoozedUntil",
     ${store.waiting} AS "waitingSince"`,
  );
  const isOpen = sql`state IN ('preparing', 'ready')`;
  const find = (id: ForkTaskId) =>
    sql<Row>`SELECT ${columns} FROM ${table} WHERE ${idColumn} = ${id} AND ${isTask}`.pipe(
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
      readonly snoozedUntil?: string | null | undefined;
      readonly waitingSince?: string | null | undefined;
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
              UPDATE ${table} SET state = ${next.state}, version = ${version},
                thread_id = ${next.giver.threadId}, content_json = ${content},
                result_json = ${result}, updated_at = ${now}, tell_at = ${next.tellAt},
                snoozed_until = ${next.snoozedUntil ?? null},
                ${sql(store.waiting)} = ${next.waitingSince ?? null}
              WHERE ${idColumn} = ${before.id} AND version = ${before.version}
              RETURNING ${columns}`
          : yield* sql<Row>`
              INSERT INTO ${table} ${sql.insert({
                ...store.own,
                [store.id]: next.id,
                thread_id: next.giver.threadId,
                bot_id: next.giver.botId,
                state: next.state,
                version,
                content_json: content,
                result_json: result,
                created_at: now,
                updated_at: now,
                tell_at: next.tellAt,
              })}
              RETURNING ${columns}`;
        if (rows[0])
          yield* sql`
            INSERT INTO ${history} (${idColumn}, version, by_user, state, content_json,
              result_json, at)
            VALUES (${next.id}, ${version}, ${next.byUser ? 1 : 0}, ${next.state}, ${content},
              ${result}, ${now})`;
        return rows[0] && read(rows[0])[0];
      }),
    );
    if (saved) {
      yield* copyBack([saved.id]);
      yield* changed;
    }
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
    const gap = forkTaskGap(content, ready);
    if (gap) return yield* refuse(gap);
    const before = change ? yield* own(giver.botId, change.taskId) : null;
    if (change && before && before.version !== change.version)
      return yield* refuse(
        `The task is at version ${before.version} now. Read it with t3_user_task_list first.`,
      );
    if (!before) {
      const rows = yield* sql<Row>`
        SELECT ${columns} FROM ${table}
        WHERE ${isTask} AND bot_id = ${giver.botId} AND (${isOpen} OR state IN ('dropped', 'handed-back'))`;
      const twin = rows.flatMap(read).find((task) => sameTitle(task.title, content.title));
      // All that is left of one whose thread is deleted.
      const refused = yield* sql<{ readonly title: string }>`
        SELECT json_extract(content_json, '$.title') AS title FROM ${table}
        WHERE ${isTask} AND bot_id = ${giver.botId} AND state = 'refused'`;
      if (twin?.state === "dropped" || refused.some(({ title }) => sameTitle(title, content.title)))
        return yield* refuse("The user dropped this task. Do not bring it back.");
      if (twin)
        return yield* refuse(
          `You already have this task: ${twin.id}, version ${twin.version}, ${twin.state}. Pass that taskId to change it.`,
        );
    }
    const { payment } = content;
    if (payment && !before) {
      const since = DateTime.formatIso(
        DateTime.subtractDuration(yield* DateTime.now, Duration.days(PAID_DAYS)),
      );
      // From any bot: two that read the same invoice must not get it paid twice.
      const rows = yield* sql<Row>`
        SELECT ${columns} FROM ${table}
        WHERE ${isTask} AND (${isOpen} OR (state = 'done' AND updated_at > ${since}))
          AND json_extract(content_json, '$.payment') IS NOT NULL`;
      // All that is left of one whose thread is deleted: whom, how much and what for.
      const paid = yield* sql<{
        readonly payment: string;
        readonly outcome: string | null;
        readonly updatedAt: string;
      }>`
        SELECT json_extract(content_json, '$.payment') AS payment,
          json_extract(result_json, '$.outcome') AS outcome, updated_at AS "updatedAt"
        FROM ${table} WHERE ${isTask} AND state = 'paid' AND updated_at > ${since}`;
      const same = [
        ...rows.flatMap(read).filter((task) => !isToConfirm(task)),
        ...paid.map((row) => ({
          state: "done" as const,
          updatedAt: row.updatedAt,
          payment: Option.getOrUndefined(decodePaid(row.payment)),
          result: row.outcome === null ? undefined : { outcome: row.outcome },
        })),
      ].find((task) => samePayment(task.payment, payment));
      if (same)
        return yield* refuse(
          same.state === "done"
            ? `The user already finished this payment on ${same.updatedAt.slice(0, 10)}, as "${same.result?.outcome ?? "Paid"}": same payee, amount and reason. If money is still owed, say why in payment.for.`
            : "The user already has this payment on their page: same payee, amount and reason. If it is another one, say which in payment.for.",
        );
    }
    const id = before?.id ?? ForkTaskId.make(`task-${yield* random.uuidV4()}`);
    const task = yield* save(before, {
      id,
      giver,
      state: ready ? "ready" : "preparing",
      content: {
        ...content,
        part: content.part ?? (content.payment ? forkPaymentPart(content.payment) : content.title),
      },
      byUser: false,
      tellAt: null,
      snoozedUntil: before?.snoozedUntil,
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
      SELECT ${columns} FROM ${table}
      WHERE ${isTask} AND bot_id = ${giver.botId} AND (${isOpen} OR state = 'handed-back')
      ORDER BY created_at`;
    return rows.flatMap(read);
  }, orRefused);

  const openStateOf = (taskId: ForkTaskId) =>
    sql<{ readonly state: ForkTaskState }>`
      SELECT state FROM ${history} WHERE ${idColumn} = ${taskId} AND ${isOpen}
      ORDER BY version DESC LIMIT 1`.pipe(Effect.map(([last]) => last?.state ?? "ready"));
  const failed = new ForkTaskError({ reason: "failed" });
  /** What an action makes of a task, and when its bot is to hear of it. */
  const nextOf = Effect.fn("ForkTasks.next")(function* (
    row: Row,
    task: ForkTask,
    action: ForkTaskAction,
  ) {
    const open = isForkTaskOpen(row.state);
    const now = yield* DateTime.now;
    const soon = DateTime.formatIso(DateTime.addDuration(now, TELL_AFTER));
    /** Words on their way to the bot, which a second thought must not lose. */
    const unsent = open && row.tellAt ? task.result : undefined;
    if (action.type === "rate") return yield* new ForkTaskError({ reason: "failed" });
    if (action.type === "undo") {
      if (unsent) return { state: row.state, tellAt: null, snoozedUntil: row.snoozedUntil };
      if (open) return yield* new ForkTaskError({ reason: row.waitingSince ? "told" : "open" });
      // Its thread never heard of what is taken back, so there is nothing to tell it.
      return { state: yield* openStateOf(task.id), tellAt: row.tellAt ? null : soon };
    }
    if (!open) return yield* new ForkTaskError({ reason: "closed" });
    if (action.type === "snooze")
      return {
        state: row.state,
        tellAt: row.tellAt,
        result: task.result,
        waitingSince: row.waitingSince,
        snoozedUntil: action.until,
      };
    const picked = pickedOf(action, task);
    if (!picked) return yield* new ForkTaskError({ reason: "changed" });
    const note = [unsent?.note, action.note?.trim()].filter(Boolean).join("\n\n");
    const files = yield* claim(task.threadId, [...(unsent?.files ?? []), ...(action.files ?? [])]);
    if (action.type === "reply" && !note && files.length === 0)
      return yield* new ForkTaskError({ reason: "empty" });
    const result = {
      ...picked,
      ...(note ? { note } : {}),
      ...(files.length ? { files } : {}),
      ...(action.type === "hand-back" && action.reason ? { reason: action.reason } : {}),
    };
    const said = Object.keys(result).length ? result : undefined;
    return action.type === "reply"
      ? {
          state: row.state,
          tellAt: soon,
          result: said,
          waitingSince: DateTime.formatIso(now),
        }
      : { state: ENDED[action.type], tellAt: soon, result: said };
  });
  /** Feedback is about being given such a task. It is no change to it, and its bot is not told. */
  const rate = Effect.fn("ForkTasks.rate")(function* (
    task: ForkTask,
    { rating, reason, words }: Extract<ForkTaskAction, { type: "rate" }>,
  ) {
    const given = rating && {
      rating,
      ...(reason ? { reason } : {}),
      ...(words ? { words } : {}),
    };
    if (given)
      yield* saveForkItemFeedback(sql, task.threadId, {
        ...given,
        itemId: task.id,
        botId: task.botId,
        type: "task",
        title: task.title,
        at: task.createdAt,
        ratedAt: DateTime.formatIso(yield* DateTime.now),
      });
    else yield* removeForkItemFeedback(sql, task.threadId, task.id);
    yield* changed;
    return { ...task, ...(given ? { feedback: given } : {}) };
  });
  const withFeedback = Effect.fn("ForkTasks.withFeedback")(function* (tasks: readonly ForkTask[]) {
    const given = yield* readForkFeedbackOn(
      sql,
      tasks.map(({ id, threadId }) => ({ itemId: id, threadId })),
    );
    return tasks.map((task): ForkTask => {
      const feedback = given.get(forkFeedbackKey(task.threadId, task.id));
      return feedback ? { ...task, feedback: givenFeedback(feedback) } : task;
    });
  });
  const act: ForkTasks["Service"]["act"] = Effect.fn("ForkTasks.act")(
    function* ({ taskId, version, action }) {
      const found = yield* find(taskId);
      if (!found?.task) return yield* new ForkTaskError({ reason: "gone" });
      const { row, task } = found;
      if (action.type === "rate") return yield* rate(task, action);
      if (row.state === "withdrawn") return yield* new ForkTaskError({ reason: "withdrawn" });
      if (row.version !== version) return yield* new ForkTaskError({ reason: "changed" });
      const next = yield* nextOf(row, task, action);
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
      SELECT ${columns} FROM ${table} WHERE ${isTask} AND ${isOpen} ORDER BY created_at`;
    const recent = yield* sql<Row>`
      SELECT ${columns} FROM ${table}
      WHERE ${isTask} AND state IN ('done', 'handed-back', 'dropped') AND updated_at > ${since}
      ORDER BY updated_at DESC LIMIT ${RECENT_LIMIT}`;
    return {
      open: yield* withFeedback(open.flatMap(read)),
      recent: yield* withFeedback(recent.flatMap(read)),
      rates: true as const,
    };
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

  const tell = (task: ForkTask) =>
    tellThread(
      task.threadId,
      `fork-task:${task.id}:${task.version}`,
      forkTaskMessage(task),
      task.result?.files,
    );
  const tellDue = Effect.fn("ForkTasks.tellDue")(
    function* () {
      const now = yield* DateTime.now;
      const rows = yield* sql<Row>`
      SELECT ${columns} FROM ${table} WHERE ${isTask} AND tell_at IS NOT NULL ORDER BY tell_at`;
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
        UPDATE ${table} SET tell_at = ${again},
          -- Words about an open task belong to the thread once it has them.
          result_json = CASE WHEN ${again} IS NULL AND ${isOpen} THEN NULL ELSE result_json END
        WHERE ${idColumn} = ${row.id} AND version = ${row.version}`;
        yield* copyBack([row.id]);
        if (told === (task?.untold === true)) yield* changed;
      }
      const [left] = yield* sql<{ readonly at: string | null }>`
      SELECT min(tell_at) AS at FROM ${table} WHERE ${isTask}`;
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
    changes: SubscriptionRef.changes(changes),
    open: sql<Row>`SELECT ${columns} FROM ${table} WHERE ${isTask} AND ${isOpen} ORDER BY created_at`.pipe(
      Effect.map((rows) => rows.flatMap(read)),
      Effect.mapError(() => failed),
    ),
    tellDue: tellDue(),
    start,
  });
});

export const layer = Layer.effect(ForkTasks, make);
