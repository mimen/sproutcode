import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  FORK_CALENDAR_STEP,
  type ForkTimeWindow,
  forkWallDay,
  forkWallMinutes,
} from "@t3tools/contracts/forkCalendar";
import {
  FORK_TASK_SCHEDULER,
  ForkTaskBlock,
  ForkTaskBlockId,
  type ForkTaskPlan,
  ForkTaskPlanError,
  type ForkTaskPlanInput,
  type ForkTaskPlanResult,
  type ForkTaskScheduleInput,
  ForkTaskWeek,
} from "@t3tools/contracts/forkTaskPlan";
import type { ForkTask, ForkTaskId } from "@t3tools/contracts/forkTasks";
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
import * as Semaphore from "effect/Semaphore";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import {
  clashes,
  endOf,
  instantOf,
  overlaps,
  readCalendarDays,
  wallOf,
  windowProblem,
} from "../orchestration-v2/ForkInboxCalendar.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as PeerLinks from "../peer/PeerLinks.ts";
import * as PeerMcpClient from "../peer/PeerMcpClient.ts";
import { forkParked } from "../serverActivation.ts";
import * as ForkCalendarReader from "./ForkCalendarReader.ts";
import {
  FORK_TASK_REFRESH_MESSAGE,
  forkTaskBookMessage,
  forkTaskClearMessage,
  FORK_TASK_TAKEN,
  forkTaskUnconfirmed,
} from "./forkTaskPlanText.ts";
import * as ForkTasks from "./ForkTasks.ts";
import { openForkTaskStore } from "./forkTaskStore.ts";
import { makeForkTaskTeller } from "./forkTaskTell.ts";

/** A second press of Refresh asks nothing new. */
const ASK_AGAIN_AFTER = Duration.minutes(5);

/**
 * How long the scheduler has to say how it went. Reading the calendar and writing one event takes it
 * a few minutes. While its thread is at work it has longer, as its message waits for that run to end,
 * but a run that never ends must not hide this from the user. A thread on another machine cannot be
 * looked at, so it gets a time of its own.
 */
const REPORTS_WITHIN = Duration.toMillis(Duration.minutes(10));
const REPORTS_WITHIN_AWAY = Duration.toMillis(Duration.minutes(30));
const REPORTS_AT_LAST = Duration.toMillis(Duration.hours(1));
const LOOK_AGAIN_AFTER = Duration.toMillis(Duration.minutes(5));

/** A page that opens on a copy older than this has it read again. */
const WEEK_AGE = Duration.toMillis(Duration.minutes(3));
/** A second press of Read again, before the first could show anything. */
const READ_AGAIN_AFTER = Duration.toMillis(Duration.seconds(15));
/** Today and the days after it, as the scheduler reads them. */
const WEEK_DAYS = 14;

const BlockJson = Schema.fromJsonString(ForkTaskBlock);
const WeekJson = Schema.fromJsonString(ForkTaskWeek);
/** What an undo brings back: the block as it was, or nothing. */
const BeforeJson = Schema.fromJsonString(Schema.NullOr(ForkTaskBlock));
const encodeBlock = Schema.encodeEffect(BlockJson);
const encodeBefore = Schema.encodeEffect(BeforeJson);
const encodeWeek = Schema.encodeEffect(WeekJson);
const decodeBlock = Schema.decodeUnknownOption(BlockJson);
const decodeBefore = Schema.decodeUnknownOption(BeforeJson);
const decodeWeek = Schema.decodeUnknownOption(WeekJson);

interface Row {
  readonly block: string;
  readonly before: string | null;
  readonly told: number;
  readonly tellAt: string | null;
  readonly asked: string | null;
  readonly askedAt: string | null;
  readonly over: string | null;
}
interface Saved {
  readonly block: ForkTaskBlock;
  /** Undefined once it is too late to undo. */
  readonly before: ForkTaskBlock | null | undefined;
  /** The scheduler has heard of this block before. */
  readonly told: boolean;
  readonly tellAt: string | null;
  /** The block as the scheduler was last told of it, while it has not said how that went. */
  readonly asked: ForkTaskBlock | null;
  readonly askedAt: string | null;
  /** Something lay there when the user picked it. Undefined for a pick from before T3 kept this. */
  readonly over: boolean | undefined;
}
const read = (row: Row): Saved[] =>
  Option.match(decodeBlock(row.block), {
    onNone: () => [],
    onSome: (block) => [
      {
        block,
        before: row.before === null ? undefined : Option.getOrUndefined(decodeBefore(row.before)),
        told: row.told === 1,
        tellAt: row.tellAt,
        asked: row.asked === null ? null : Option.getOrNull(decodeBlock(row.asked)),
        askedAt: row.askedAt,
        over: row.over === null ? undefined : row.over === "1",
      },
    ],
  });

/** On the page: it holds its tasks until it is over. */
const HOLDS: ReadonlySet<string> = new Set(["suggested", "booking", "scheduled", "failed"]);
const isPicked = ({ state }: ForkTaskBlock) => state === "booking" || state === "scheduled";

/** Not booked as far as T3 knows, and still there is or may be an event for it. */
const mayHaveEvent = ({ block, asked }: Saved) => block.eventId !== undefined || asked !== null;
/**
 * It answers what was asked, though the block moved on since: T3 stopped waiting, or the user changed
 * it and took that back. What they chose stands either way.
 */
const isLateReport = ({ block, asked, tellAt }: Saved, version: number) =>
  (block.state === "failed" || block.state === "booking") &&
  tellAt === null &&
  asked?.state === "booking" &&
  (version === asked.version || version === block.version);

const startsAt = ({ start, timeZone }: Pick<ForkTaskBlock, "start" | "timeZone">) =>
  DateTime.toEpochMillis(instantOf(start, DateTime.zoneMakeNamedUnsafe(timeZone)));
const endsAt = ({ end, timeZone }: ForkTaskBlock) =>
  DateTime.toEpochMillis(instantOf(end, DateTime.zoneMakeNamedUnsafe(timeZone)));
/** A suggestion nobody took in time is no longer one. */
const isCurrent = (block: ForkTaskBlock, nowMs: number) =>
  HOLDS.has(block.state) && (block.state !== "suggested" || startsAt(block) > nowMs);

const sameTasks = (a: readonly ForkTaskId[], b: readonly ForkTaskId[]) =>
  a.length === b.length && a.every((id) => b.includes(id));
const sameTime = (a: ForkTimeWindow, b: ForkTimeWindow) => a.start === b.start && a.end === b.end;

/** Something else is on the calendar then. The block's own event is not in its way. */
const inTheWay = (
  week: ForkTaskWeek,
  { eventId, ...time }: ForkTimeWindow & { readonly eventId?: string | undefined },
) =>
  clashes(
    time,
    week.events.filter(({ id }) => !id || id !== eventId),
  ) !== undefined;

const isPlanError = Schema.is(ForkTaskPlanError);
const isUnread = Schema.is(ForkCalendarReader.CalendarUnread);
const isRefused = Schema.is(ForkTasks.ForkTaskRefused);
const refuse = (message: string) => new ForkTasks.ForkTaskRefused({ message });
const fail = (reason: ForkTaskPlanError["reason"]) => new ForkTaskPlanError({ reason });

/** What the scheduler sees after each call. */
export interface ForkTaskSchedule {
  readonly tasks: readonly ForkTask[];
  readonly blocks: readonly ForkTaskBlock[];
  readonly ignored: readonly ForkTaskBlock[];
  readonly readAt: string | null;
  readonly notes: readonly string[];
}

export class ForkTaskPlanner extends Context.Service<
  ForkTaskPlanner,
  {
    /** What the scheduler read, suggests and booked. Answers how everything stands. */
    readonly schedule: (
      giver: ForkTasks.ForkTaskGiver,
      input: ForkTaskScheduleInput,
    ) => Effect.Effect<ForkTaskSchedule, ForkTasks.ForkTaskRefused>;
    /** What the user does with a time. */
    readonly plan: (
      input: ForkTaskPlanInput,
    ) => Effect.Effect<ForkTaskPlanResult, ForkTaskPlanError>;
    readonly plans: Stream.Stream<ForkTaskPlan | null, ForkTaskPlanError>;
    readonly weeks: Stream.Stream<ForkTaskWeek | null, ForkTaskPlanError>;
    /** Tells the scheduler what is due, and answers how long until more is. */
    readonly tellDue: Effect.Effect<Duration.Duration | null>;
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/forkTasks/ForkTaskPlanner") {}

const make = Effect.gen(function* () {
  const scope = yield* Effect.scope;
  const reader = yield* ForkCalendarReader.ForkCalendarReader;
  const sql = yield* SqlClient.SqlClient;
  const tellThread = yield* makeForkTaskTeller;
  const threads = yield* Threads.ThreadManagementService;
  const tasks = yield* ForkTasks.ForkTasks;
  const random = yield* SecureRandom.SecureRandom;
  const store = yield* openForkTaskStore(sql);
  const changes = yield* SubscriptionRef.make(0);
  const changed = SubscriptionRef.update(changes, (count) => count + 1);

  const columns = sql.literal(
    `block_json AS "block", before_json AS "before", told, tell_at AS "tellAt",
      asked_json AS "asked", asked_at AS "askedAt", picked_over AS "over"`,
  );
  const holding = Effect.map(
    sql<Row>`
      SELECT ${columns} FROM fork_task_blocks
      WHERE state IN ('suggested', 'booking', 'scheduled', 'failed') ORDER BY updated_at`,
    (rows) => rows.flatMap(read),
  );
  const find = (id: ForkTaskBlockId) =>
    sql<Row>`SELECT ${columns} FROM fork_task_blocks WHERE block_id = ${id}`.pipe(
      Effect.map((rows) => rows.flatMap(read)[0]),
    );
  const weekRow = sql<{
    readonly threadId: string;
    readonly week: string;
    readonly askedAt: string | null;
  }>`SELECT thread_id AS "threadId", week_json AS "week", asked_at AS "askedAt" FROM fork_task_week`.pipe(
    Effect.map(([row]) => {
      const week = row && Option.getOrUndefined(decodeWeek(row.week));
      return row && week
        ? { threadId: row.threadId as ThreadId, week, askedAt: row.askedAt }
        : undefined;
    }),
  );

  /** Saves the next version. Undefined when another change came first. */
  const save = Effect.fn("ForkTaskPlanner.save")(function* (
    last: Saved | null,
    next: Omit<ForkTaskBlock, "version" | "updatedAt">,
    keep: {
      readonly before?: ForkTaskBlock | null;
      readonly tellAt?: string | null;
      /** The scheduler said how it went, so nothing is open between it and T3. */
      readonly answered?: boolean;
      /** It failed only because the scheduler never said so much. Any other change ends that. */
      readonly unconfirmed?: boolean | undefined;
      readonly over?: boolean;
    } = {},
  ) {
    const at = DateTime.formatIso(yield* DateTime.now);
    const version = (last?.block.version ?? 0) + 1;
    const { unconfirmed: _unconfirmed, ...rest } = next;
    const block: ForkTaskBlock = {
      ...rest,
      ...(keep.unconfirmed ? { unconfirmed: true } : {}),
      version,
      updatedAt: at,
    };
    const json = yield* encodeBlock(block);
    const before = keep.before === undefined ? null : yield* encodeBefore(keep.before);
    const tellAt = keep.tellAt ?? null;
    const over = keep.over === undefined ? null : keep.over ? "1" : "0";
    const rows = last
      ? yield* sql`
          UPDATE fork_task_blocks SET state = ${block.state}, version = ${version},
            block_json = ${json}, before_json = ${before}, updated_at = ${at}, tell_at = ${tellAt},
            picked_over = ${over},
            asked_json = ${keep.answered ? null : sql("asked_json")}
          WHERE block_id = ${block.id} AND version = ${last.block.version} RETURNING block_id`
      : yield* sql`
          INSERT INTO fork_task_blocks
            (block_id, state, version, block_json, before_json, updated_at, tell_at, picked_over)
          VALUES (${block.id}, ${block.state}, ${version}, ${json}, ${before}, ${at}, ${tellAt},
            ${over})
          RETURNING block_id`;
    return rows.length ? block : undefined;
  });
  const newId = Effect.map(random.uuidV4(), (id) => ForkTaskBlockId.make(`block-${id}`));
  const soon = Effect.map(DateTime.now, (now) =>
    DateTime.formatIso(DateTime.addDuration(now, ForkTasks.TELL_AFTER)),
  );

  const saveWeek = Effect.fn("ForkTaskPlanner.saveWeek")(function* (
    threadId: ThreadId,
    input: NonNullable<ForkTaskScheduleInput["calendar"]>,
  ) {
    const given = yield* readCalendarDays(input).pipe(Effect.mapError(refuse));
    // A time still to come would keep every later reading out.
    const now = DateTime.formatIso(yield* DateTime.now);
    const week = given.readAt > now ? { ...given, readAt: now } : given;
    const last = (yield* weekRow)?.week;
    if (last && last.readAt > week.readAt) {
      yield* sql`UPDATE fork_task_week SET thread_id = ${threadId}, asked_at = NULL`;
      return last;
    }
    const json = yield* encodeWeek(week);
    yield* sql`
      INSERT INTO fork_task_week (id, thread_id, week_json) VALUES (1, ${threadId}, ${json})
      ON CONFLICT (id) DO UPDATE SET thread_id = ${threadId}, week_json = ${json}, asked_at = NULL`;
    return week;
  });

  const reading = yield* Semaphore.make(1);
  let tried: { readonly at: number; readonly ok: boolean } | undefined;
  /**
   * Reads the calendar here, unless it was read at `since` or later. One at a time, for
   * every page that asks. False leaves the last copy, with its own age.
   */
  const readWeek = Effect.fn("ForkTaskPlanner.readWeek")(
    function* (since: number) {
      const row = yield* weekRow;
      if (!row) return false;
      if (Date.parse(row.week.readAt) >= since) return true;
      if (tried && tried.at >= since) return tried.ok;
      const now = yield* DateTime.now;
      const at = DateTime.toEpochMillis(now);
      tried = { at, ok: false };
      const { timeZone } = row.week;
      const today = DateTime.formatIsoDate(
        DateTime.setZone(now, DateTime.zoneMakeNamedUnsafe(timeZone)),
      );
      // As far as the scheduler looked, when that is further.
      const last = ForkCalendarReader.dayPlus(today, WEEK_DAYS - 1);
      const to = row.week.to > last ? row.week.to : last;
      // A day more on both sides, as the days of the command are not the user's in every time zone.
      const events = yield* reader.read({
        from: ForkCalendarReader.dayPlus(today, -1),
        until: ForkCalendarReader.dayPlus(to, 2),
      });
      if (!events) return false;
      const week = yield* readCalendarDays({
        timeZone,
        readAt: DateTime.formatIso(now),
        from: today,
        to,
        events,
      });
      // More likely a reading that went wrong than two weeks that emptied at once.
      if (!week.events.length && row.week.events.some(({ end }) => end > today)) {
        yield* Effect.logWarning("tasks: the calendar came back empty");
        return false;
      }
      // The scheduler may have read it meanwhile.
      const saved = yield* sql`
        UPDATE fork_task_week SET week_json = ${yield* encodeWeek(week)}
        WHERE id = 1 AND json_extract(week_json, '$.readAt') <= ${week.readAt} RETURNING id`;
      tried = { at, ok: true };
      if (saved.length) yield* changed;
      yield* Effect.logInfo("tasks: read the calendar", {
        ms: DateTime.toEpochMillis(yield* DateTime.now) - at,
      });
      return true;
    },
    // What is on a calendar stays out of the log, so only the kind of failure goes in.
    Effect.catchCause((cause) => {
      const error = Cause.squash(cause);
      return Effect.logWarning("tasks: the calendar could not be read", {
        reason: isUnread(error) ? error.reason : "unexpected",
      }).pipe(Effect.as(false));
    }),
    reading.withPermit,
  );
  const currentMs = Effect.map(DateTime.now, DateTime.toEpochMillis);
  /** Goes on when the page that wanted it closes, and nothing waits for it. */
  const inBackground = <A>(work: Effect.Effect<A>) =>
    work.pipe(Effect.forkIn(scope), Effect.asVoid);

  /** A block as the scheduler names it, at the version it read. */
  const named = Effect.fn("ForkTaskPlanner.named")(function* (
    name: string,
    blockId: ForkTaskBlockId,
    version: number,
  ) {
    const saved = yield* find(blockId);
    if (!saved) return yield* refuse(`${name}: there is no block ${blockId}.`);
    return { saved, stale: saved.block.version !== version };
  });

  const suggestAll = Effect.fn("ForkTaskPlanner.suggest")(function* (
    week: ForkTaskWeek,
    suggestions: NonNullable<ForkTaskScheduleInput["suggest"]>,
  ) {
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    const zone = DateTime.zoneMakeNamedUnsafe(week.timeZone);
    const open = new Map((yield* tasks.open).map((task) => [task.id, task]));
    const held = (yield* holding).filter(({ block }) => isCurrent(block, nowMs));
    // One whose time went by is open to a new suggestion, as one that could not be booked is.
    const picked = held.filter(({ block }) => isPicked(block) && endsAt(block) > nowMs);
    const events = week.events.filter(
      ({ id }) => !id || !held.some(({ block }) => block.eventId === id),
    );
    const ignored = yield* sql<Row>`
      SELECT ${columns} FROM fork_task_blocks WHERE state = 'ignored'`;
    const turnedDown = ignored.flatMap(read).map(({ block }) => block);
    const notes: string[] = [];
    const next: Omit<ForkTaskBlock, "id" | "version" | "updatedAt">[] = [];
    for (const [index, given] of suggestions.entries()) {
      const name = `suggest[${index}]`;
      const start = wallOf(given.start, zone);
      const end = wallOf(given.end, zone);
      if (!start || !end)
        return yield* refuse(`${name} needs a start and an end, both date-times.`);
      const time = { start, end: endOf(start, end) };
      const wanted = given.taskIds.map((id) => open.get(id));
      if (new Set(given.taskIds).size !== given.taskIds.length)
        return yield* refuse(`${name} names a task twice.`);
      const needed =
        wanted.reduce((sum, task) => sum + (task?.minutes ?? 0), 0) + (given.travel ?? 0);
      for (const [at, task] of wanted.entries()) {
        const id = given.taskIds[at]!;
        if (!task) return yield* refuse(`${name}: ${id} is not an open task.`);
        if (task.state !== "ready")
          return yield* refuse(`${name}: ${id} is still being prepared by its bot.`);
        if (picked.some(({ block }) => block.taskIds.includes(id)))
          return yield* refuse(`${name}: the user already picked a time for ${id}.`);
        if (next.some(({ taskIds }) => taskIds.includes(id)))
          return yield* refuse(`${name}: ${id} is in another suggestion too.`);
        const day = forkWallDay(start);
        if (task.notBefore && day < task.notBefore)
          return yield* refuse(`${name}: ${id} can't be done before ${task.notBefore}.`);
        if (task.deadline && day > task.deadline.date)
          return yield* refuse(`${name}: ${id} is due by ${task.deadline.date}.`);
      }
      const length = forkWallMinutes(time.end) - forkWallMinutes(start);
      if (length < needed)
        return yield* refuse(`${name} is ${length} minutes. Its tasks and travel need ${needed}.`);
      const problem = windowProblem(time, { ...week, minutes: 5 as never });
      if (problem) return yield* refuse(`Every suggestion ${problem}. ${name} does not.`);
      if (startsAt({ start, timeZone: week.timeZone }) <= nowMs)
        return yield* refuse(`${name} has already started.`);
      const clash = clashes(time, events);
      if (clash)
        return yield* refuse(
          `${name} is over calendar.events[${week.events.indexOf(clash)}], ${clash.start} to ${clash.end}. Suggest free time only.`,
        );
      if ([...picked.map(({ block }) => block), ...next].some((other) => overlaps(other, time)))
        return yield* refuse(`${name} overlaps another block.`);
      if (
        turnedDown.some((other) => sameTasks(other.taskIds, given.taskIds) && sameTime(other, time))
      ) {
        notes.push(`${name} was left out: the user closed this same suggestion before.`);
        continue;
      }
      next.push({
        state: "suggested",
        taskIds: given.taskIds,
        ...time,
        timeZone: week.timeZone,
        ...(given.travel ? { travel: given.travel } : {}),
        ...(given.reason ? { reason: given.reason } : {}),
      });
    }
    const replaced = held.filter(({ block }) => block.state === "suggested");
    for (const saved of replaced) {
      const { block } = saved;
      const at = next.findIndex(
        (other) => sameTasks(other.taskIds, block.taskIds) && sameTime(other, block),
      );
      // The same suggestion again keeps its place, so nothing moves under the user's pointer.
      if (at >= 0) {
        const [same] = next.splice(at, 1);
        if (same!.reason === block.reason && same!.travel === block.travel) continue;
        yield* save(saved, { ...block, ...same! });
      } else yield* save(saved, { ...block, state: "cleared" });
    }
    for (const block of next) {
      const over = held.filter(
        (other) =>
          (other.block.state === "failed" ||
            (isPicked(other.block) && endsAt(other.block) <= nowMs)) &&
          other.block.taskIds.some((id) => block.taskIds.includes(id)),
      );
      for (const other of over) {
        // One nobody confirmed may be on the calendar. The user can only see the new one from here.
        const tellAt =
          other.asked && endsAt(other.block) > nowMs
            ? DateTime.formatIso(yield* DateTime.now)
            : null;
        yield* save(other, { ...other.block, state: "cleared" }, { tellAt });
      }
      // A new time for what could not be booked says what was in the way.
      const problem = over.find((other) => other.block.problem && !other.asked)?.block.problem;
      yield* save(null, {
        ...block,
        id: yield* newId,
        ...(problem ? { problem } : {}),
      });
    }
    return notes;
  });

  const standing = Effect.fn("ForkTaskPlanner.standing")(function* () {
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    const open = yield* tasks.open;
    const ids = new Set(open.map(({ id }) => id));
    const blocks = (yield* holding).flatMap(({ block }) =>
      isCurrent(block, nowMs) && block.taskIds.some((id) => ids.has(id)) ? [block] : [],
    );
    return { open, blocks };
  });

  const schedule: ForkTaskPlanner["Service"]["schedule"] = Effect.fn("ForkTaskPlanner.schedule")(
    function* ({ threadId, botId }, input) {
      if (botId !== FORK_TASK_SCHEDULER || !(yield* tasks.allows(botId)))
        return yield* refuse(
          "Only the scheduler bot plans the user's time. Put when it can be done in the task itself.",
        );
      const notes = yield* sql.withTransaction(
        Effect.gen(function* () {
          const said: string[] = [];
          const week = input.calendar
            ? yield* saveWeek(threadId, input.calendar)
            : (yield* weekRow)?.week;
          if (input.calendar === undefined)
            yield* sql`UPDATE fork_task_week SET thread_id = ${threadId}`;
          for (const [index, given] of (input.booked ?? []).entries()) {
            const name = `booked[${index}]`;
            const { saved, stale } = yield* named(name, given.blockId, given.version);
            const event = {
              eventId: given.eventId,
              ...(given.eventUrl ? { eventUrl: given.eventUrl } : {}),
            };
            const { block } = saved;
            if ((stale || !isPicked(block)) && !isLateReport(saved, given.version)) {
              if (sameBooking(block, given)) continue;
              // The user changed their mind meanwhile. The message on its way names this event.
              if (saved.tellAt || isPicked(block))
                yield* sql`
                  UPDATE fork_task_blocks SET told = 1,
                    block_json = ${yield* encodeBlock({ ...block, ...event })}
                  WHERE block_id = ${block.id}`;
              // Or it went out before T3 knew of the event, so one that does has to follow.
              else
                yield* save(
                  saved,
                  { ...block, ...event, state: "cleared" },
                  { tellAt: DateTime.formatIso(yield* DateTime.now) },
                );
              said.push(
                `${name}: the user changed this block since. Leave its event as it is and wait for the message that says what to do.`,
              );
              continue;
            }
            let time: ForkTimeWindow = { start: block.start, end: block.end };
            if (given.start && given.end) {
              const zone = DateTime.zoneMakeNamedUnsafe(block.timeZone);
              const start = wallOf(given.start, zone);
              const end = wallOf(given.end, zone);
              if (!start || !end || end <= start)
                return yield* refuse(`${name} needs a start and an end, both date-times.`);
              time = { start, end: endOf(start, end) };
            }
            const { problem: _problem, ...rest } = block;
            yield* save(
              saved,
              { ...rest, ...time, ...event, state: "scheduled" },
              { answered: true },
            );
          }
          for (const [index, given] of (input.failed ?? []).entries()) {
            const name = `failed[${index}]`;
            const { saved, stale } = yield* named(name, given.blockId, given.version);
            const late = isLateReport(saved, given.version);
            if ((stale || saved.block.state !== "booking") && !late) {
              said.push(`${name}: this block changed since. Nothing was done.`);
              continue;
            }
            yield* save(
              saved,
              { ...saved.block, state: "failed", problem: given.reason },
              { answered: true },
            );
          }
          for (const id of input.removed ?? []) {
            const saved = yield* find(id);
            if (!saved || saved.block.state === "ignored") continue;
            const { eventId: _id, eventUrl: _url, ...rest } = saved.block;
            // What it was asked to free is free. The user has picked a new time for it since.
            if (
              saved.block.state === "cleared" ||
              (saved.block.state === "booking" && saved.asked?.state === "cleared")
            ) {
              yield* sql`
                UPDATE fork_task_blocks
                SET block_json = ${yield* encodeBlock(rest)}, asked_json = NULL
                WHERE block_id = ${id}`;
              continue;
            }
            yield* save(saved, { ...rest, state: "cleared" }, { answered: true });
          }
          if (input.suggest) {
            if (!week)
              return yield* refuse("Read the calendar first, and pass it in this same call.");
            said.push(...(yield* suggestAll(week, input.suggest)));
          }
          return said;
        }),
      );
      if (Object.values(input).some((part) => part !== undefined)) yield* changed;
      const { open, blocks } = yield* standing();
      const ignored = yield* sql<Row>`
        SELECT ${columns} FROM fork_task_blocks WHERE state = 'ignored'
        ORDER BY updated_at DESC LIMIT 20`;
      return {
        tasks: open,
        blocks,
        ignored: ignored.flatMap(read).map(({ block }) => block),
        readAt: (yield* weekRow)?.week.readAt ?? null,
        notes,
      };
    },
    Effect.catchCause((cause) => {
      const error = Cause.squash(cause);
      return isRefused(error)
        ? Effect.fail(error)
        : Effect.logWarning("tasks: the scheduler's change failed", { cause }).pipe(
            Effect.andThen(Effect.fail(refuse("T3 could not save this. Try once more."))),
          );
    }),
  );

  const pick = Effect.fn("ForkTaskPlanner.pick")(function* (
    input: Extract<ForkTaskPlanInput, { type: "schedule" }>,
  ) {
    const week = (yield* weekRow)?.week;
    if (!week) return yield* fail("none");
    const { taskIds, start, end } = input;
    if (
      windowProblem({ start, end }, { ...week, minutes: FORK_CALENDAR_STEP as never }) ||
      new Set(taskIds).size !== taskIds.length
    )
      return yield* fail("invalid");
    const now = yield* DateTime.now;
    const nowMs = DateTime.toEpochMillis(now);
    if (startsAt({ start, timeZone: week.timeZone }) <= nowMs) return yield* fail("passed");
    const open = new Set((yield* tasks.open).map(({ id }) => id));
    if (taskIds.some((id) => !open.has(id))) return yield* fail("closed");
    const held = yield* holding;
    const last = input.block ? held.find(({ block }) => block.id === input.block!.blockId) : null;
    if (last === undefined) return yield* fail("gone");
    if (last && last.block.version !== input.block!.version) return yield* fail("changed");
    if (
      held.some(
        ({ block }) =>
          block.id !== last?.block.id &&
          isCurrent(block, nowMs) &&
          block.taskIds.some((id) => taskIds.includes(id)),
      )
    )
      return yield* fail("changed");
    const time = { start, end };
    const over =
      inTheWay(week, { ...time, eventId: last?.block.eventId }) ||
      held.some(
        ({ block }) => block.id !== last?.block.id && isPicked(block) && overlaps(block, time),
      );
    const { problem: _problem, ...rest } = last?.block ?? { id: yield* newId };
    return yield* save(
      last,
      { ...rest, state: "booking", taskIds, start, end, timeZone: week.timeZone },
      // A second thought before the scheduler heard of the first goes back to what it knows.
      {
        before: last?.tellAt ? (last.before ?? null) : (last?.block ?? null),
        tellAt: yield* soon,
        over,
      },
    );
  });

  const undo = Effect.fn("ForkTaskPlanner.undo")(function* (saved: Saved) {
    const { block, before } = saved;
    if (before === undefined) return yield* fail("told");
    if (before === null) return yield* save(saved, { ...block, state: "cleared" });
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    const taken = (yield* holding).some(
      (other) =>
        other.block.id !== block.id &&
        isCurrent(other.block, nowMs) &&
        other.block.taskIds.some((id) => before.taskIds.includes(id)),
    );
    if (taken) return yield* fail("changed");
    return yield* save(saved, before, { unconfirmed: before.unconfirmed });
  });

  /** Where T3 can't read the calendar itself. */
  const askForWeek = Effect.gen(function* () {
    const row = yield* weekRow;
    if (!row) return;
    const now = yield* DateTime.now;
    const last = row.askedAt === null ? 0 : Date.parse(row.askedAt);
    if (DateTime.toEpochMillis(now) - last < Duration.toMillis(ASK_AGAIN_AFTER)) return;
    const at = DateTime.formatIso(now);
    yield* tellThread(row.threadId, `fork-task-week:${at}`, FORK_TASK_REFRESH_MESSAGE);
    yield* sql`UPDATE fork_task_week SET asked_at = ${at}`;
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("tasks: the scheduler could not be asked to read", { cause }),
    ),
  );

  const plan: ForkTaskPlanner["Service"]["plan"] = Effect.fn("ForkTaskPlanner.plan")(
    function* (input) {
      if (input.type === "refresh") {
        const row = yield* weekRow;
        if (!row) return yield* fail("none");
        yield* inBackground(
          readWeek((yield* currentMs) - READ_AGAIN_AFTER).pipe(
            Effect.flatMap((ok) => (ok ? Effect.void : askForWeek)),
          ),
        );
        return { block: null };
      }
      const block = yield* sql.withTransaction(
        Effect.gen(function* () {
          if (input.type === "schedule") return yield* pick(input);
          const saved = yield* find(input.blockId);
          if (!saved) return yield* fail("gone");
          if (saved.block.version !== input.version) return yield* fail("changed");
          if (input.type === "undo") return yield* undo(saved);
          if (!HOLDS.has(saved.block.state)) return yield* fail("changed");
          const { block } = saved;
          if (input.type === "ignore" && isPicked(block)) return yield* fail("changed");
          // Closing a time that failed is no more than that, unless an event may be left of it.
          if (input.type === "ignore" && !(block.state === "failed" && mayHaveEvent(saved)))
            return yield* save(saved, { ...block, state: "ignored" }, { before: block });
          // Only what the scheduler knows of is on a calendar, or on its way there. What is over stays
          // on it, as the record of a day gone by.
          const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
          const known = (block.eventId !== undefined || saved.told) && endsAt(block) > nowMs;
          return yield* save(
            saved,
            { ...block, state: "cleared" },
            {
              before: saved.tellAt ? (saved.before ?? null) : block,
              tellAt: known ? yield* soon : null,
            },
          );
        }),
      );
      if (!block) return yield* fail("changed");
      yield* changed;
      // So that what came up since the last copy is known before the scheduler is told.
      if (input.type === "schedule") yield* inBackground(readWeek(Date.parse(block.updatedAt)));
      return { block };
    },
    Effect.catchCause((cause) => {
      const error = Cause.squash(cause);
      return isPlanError(error)
        ? Effect.fail(error)
        : Effect.logWarning("tasks: the user's time could not be saved", { cause }).pipe(
            Effect.andThen(Effect.fail(fail("failed"))),
          );
    }),
  );

  const planNow = Effect.fn("ForkTaskPlanner.planNow")(function* () {
    const row = yield* weekRow;
    if (!row || !(yield* tasks.allows(FORK_TASK_SCHEDULER))) return null;
    const { blocks } = yield* standing();
    return { threadId: row.threadId, readAt: row.week.readAt, blocks };
  });
  const again = <A, E>(
    source: Stream.Stream<unknown>,
    reading: Effect.Effect<A, E>,
  ): Stream.Stream<A, ForkTaskPlanError> =>
    source.pipe(
      Stream.mapEffect(() =>
        reading.pipe(
          Effect.retry({ times: 3, schedule: Schedule.spaced("500 millis") }),
          Effect.tapCause((cause) => Effect.logWarning("tasks: the plan read failed", { cause })),
          Effect.mapError(() => fail("failed")),
        ),
      ),
    );
  const ownChanges = SubscriptionRef.changes(changes);
  const plans = again(Stream.merge(ownChanges, Stream.drop(tasks.changes, 1)), planNow());
  // Only a page that draws the days asks for this, so nothing is read while nobody looks.
  const readOnOpen = currentMs.pipe(
    Effect.flatMap((now) => inBackground(readWeek(now - WEEK_AGE))),
  );
  const weeks = Stream.unwrap(
    Effect.as(
      readOnOpen,
      again(ownChanges, weekRow.pipe(Effect.map((row) => row?.week ?? null))).pipe(
        Stream.changesWith((a, b) => a?.readAt === b?.readAt && a?.from === b?.from),
      ),
    ),
  );

  /** A time whose every task is over before it came is the user's again. */
  const freeEmpty = Effect.fn("ForkTaskPlanner.freeEmpty")(function* () {
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    const open = new Set<string>((yield* tasks.open).map(({ id }) => id));
    // Undo can still bring these back.
    const fresh = yield* sql<{ readonly id: string }>`
      SELECT ${sql(store.id)} AS "id" FROM ${sql(store.table)} WHERE tell_at IS NOT NULL`;
    for (const { id } of fresh) open.add(id);
    for (const saved of yield* holding) {
      const { block } = saved;
      if (!isPicked(block) && !(block.state === "failed" && mayHaveEvent(saved))) continue;
      if (saved.tellAt || endsAt(block) <= nowMs) continue;
      if (block.taskIds.some((id) => open.has(id))) continue;
      yield* save(
        saved,
        { ...block, state: "cleared" },
        { tellAt: DateTime.formatIso(yield* DateTime.now) },
      );
    }
    return fresh.length > 0;
  });
  const tell = Effect.fn("ForkTaskPlanner.tell")(function* (saved: Saved) {
    const { block, asked } = saved;
    const row = yield* weekRow;
    if (!row) return true;
    const messageId = `fork-task-block:${block.id}:${block.version}`;
    if (block.state !== "booking")
      return yield* tellThread(row.threadId, messageId, forkTaskClearMessage(block));
    const clash = inTheWay(row.week, block);
    // It came up after the user chose, so the choice is theirs again. An event the scheduler may
    // have made for this block without saying so looks the same, and that one it sorts out itself.
    if (
      clash &&
      saved.over === false &&
      Date.parse(row.week.readAt) >= Date.parse(block.updatedAt) &&
      (!asked || block.eventId)
    ) {
      yield* save(saved, { ...block, state: "failed", problem: FORK_TASK_TAKEN });
      yield* changed;
      return true;
    }
    const open = new Map((yield* tasks.open).map((task) => [task.id, task]));
    const listed = block.taskIds.flatMap((id) => open.get(id) ?? []);
    return yield* tellThread(
      row.threadId,
      messageId,
      forkTaskBookMessage(
        block,
        listed,
        saved.over ?? clash,
        asked && asked.version !== block.version ? asked : undefined,
      ),
    );
  });
  /** How long the scheduler still has for what it was told at `askedMs`, or null once it is over. */
  const reportsWithin = Effect.fn("ForkTaskPlanner.reportsWithin")(function* (
    askedMs: number,
    nowMs: number,
  ) {
    const waited = nowMs - askedMs;
    if (waited < REPORTS_WITHIN) return REPORTS_WITHIN - waited;
    if (waited >= REPORTS_AT_LAST) return null;
    const row = yield* weekRow;
    const thread = row ? yield* threads.getThreadShell(row.threadId) : null;
    if (thread?.handoff?.state === "departed")
      return waited < REPORTS_WITHIN_AWAY ? REPORTS_WITHIN_AWAY - waited : null;
    return thread?.activeRunId ? Math.min(LOOK_AGAIN_AFTER, REPORTS_AT_LAST - waited) : null;
  });
  /** Tells the user of what the scheduler was asked and never answered. */
  const checkReports = Effect.fn("ForkTaskPlanner.checkReports")(function* () {
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    // A time picked before T3 kept what it asked has no more than its last change to go by.
    const rows = yield* sql<Row>`
      SELECT ${columns} FROM fork_task_blocks WHERE tell_at IS NULL
        AND (state = 'booking' OR (state = 'cleared' AND asked_json IS NOT NULL))`;
    let next: number | null = null;
    let found = false;
    for (const saved of rows.flatMap(read)) {
      const { block } = saved;
      // A day gone by is a record, and the page says that its time passed.
      if (endsAt(block) <= nowMs) continue;
      const left = yield* reportsWithin(Date.parse(saved.askedAt ?? block.updatedAt), nowMs);
      if (left !== null) {
        next = Math.min(next ?? left, left);
        continue;
      }
      found = true;
      const asked = saved.asked ?? block;
      const open = new Set((yield* tasks.open).map(({ id }) => id));
      const elsewhere = (yield* holding).some(
        (other) =>
          other.block.id !== block.id &&
          isCurrent(other.block, nowMs) &&
          other.block.taskIds.some((id) => block.taskIds.includes(id)),
      );
      // Nothing on the page is left to say it with.
      if (block.state === "cleared" && (elsewhere || !block.taskIds.some((id) => open.has(id)))) {
        yield* Effect.logWarning("tasks: the scheduler never confirmed a freed time", {
          blockId: block.id,
        });
        yield* sql`UPDATE fork_task_blocks SET asked_json = NULL WHERE block_id = ${block.id}`;
        continue;
      }
      if (!saved.asked)
        yield* sql`
          UPDATE fork_task_blocks SET asked_json = ${yield* encodeBlock(asked)}
          WHERE block_id = ${block.id} AND version = ${block.version}`;
      yield* save(
        saved,
        { ...block, state: "failed", problem: forkTaskUnconfirmed(asked) },
        { unconfirmed: true },
      );
    }
    if (found) yield* changed;
    return next;
  });
  const tellDue = Effect.gen(function* () {
    const waiting = yield* freeEmpty();
    const now = yield* DateTime.now;
    const rows = yield* sql<Row>`
      SELECT ${columns} FROM fork_task_blocks WHERE tell_at IS NOT NULL ORDER BY tell_at`;
    const waits = waiting ? [Duration.toMillis(ForkTasks.TELL_AFTER)] : [];
    for (const saved of rows.flatMap(read)) {
      if (saved.tellAt! > DateTime.formatIso(now)) {
        waits.push(Date.parse(saved.tellAt!) - DateTime.toEpochMillis(now));
        break;
      }
      const told = yield* tell(saved).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("tasks: the scheduler could not be told", {
            blockId: saved.block.id,
            cause,
          }).pipe(Effect.as(false)),
        ),
      );
      const at = yield* DateTime.now;
      if (!told) waits.push(Duration.toMillis(ForkTasks.TELL_AGAIN_AFTER));
      const retry = told
        ? null
        : DateTime.formatIso(DateTime.addDuration(at, ForkTasks.TELL_AGAIN_AFTER));
      yield* sql`
        UPDATE fork_task_blocks SET tell_at = ${retry}, before_json = NULL, told = 1
        WHERE block_id = ${saved.block.id} AND version = ${saved.block.version}`;
      if (told)
        yield* sql`
          UPDATE fork_task_blocks
          SET asked_json = ${yield* encodeBlock(saved.block)}, asked_at = ${DateTime.formatIso(at)}
          WHERE block_id = ${saved.block.id} AND version = ${saved.block.version}`;
    }
    const report = yield* checkReports();
    if (report !== null) waits.push(report);
    return waits.length ? Duration.millis(Math.min(...waits)) : null;
  }).pipe(
    Effect.uninterruptible,
    Effect.catchCause((cause) =>
      Effect.logWarning("tasks: telling the scheduler failed", { cause }).pipe(
        Effect.as(ForkTasks.TELL_AGAIN_AFTER),
      ),
    ),
  );
  const start: ForkTaskPlanner["Service"]["start"] = () =>
    forkParked(
      Stream.merge(ownChanges, tasks.changes).pipe(
        Stream.switchMap(() =>
          Stream.fromEffect(
            Effect.gen(function* () {
              while (true) {
                const wait = yield* tellDue;
                if (!wait) return;
                yield* Effect.sleep(wait);
              }
            }),
          ),
        ),
        Stream.runDrain,
      ),
    );

  return ForkTaskPlanner.of({ schedule, plan, plans, weeks, tellDue, start });
});

/** The same report again, after the one that was taken. Of a late one, two versions later. */
const sameBooking = (
  block: ForkTaskBlock,
  given: { readonly eventId: string; readonly version: number },
) =>
  block.state === "scheduled" &&
  block.eventId === given.eventId &&
  (block.version === given.version + 1 || block.version === given.version + 2);

export const layer = Layer.effect(ForkTaskPlanner, make);

/** Tasks and their times, with the links that reach a bot on another machine. */
export const layerWithTasks = layer.pipe(
  Layer.provide(ForkCalendarReader.layer),
  Layer.provideMerge(ForkTasks.layer),
  Layer.provide(PeerMcpClient.layer.pipe(Layer.provideMerge(PeerLinks.layer))),
);
