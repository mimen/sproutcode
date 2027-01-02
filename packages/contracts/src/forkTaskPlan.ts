// fork: tasks. When the user does their tasks. One bot, the scheduler, reads the calendar, suggests
// times and books the one the user picks. T3 itself reads the calendar where it can, and never writes.
import * as Schema from "effect/Schema";

import { IsoDateTime, PositiveInt, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ForkBotId } from "./forkBots.ts";
import { ForkCalendarEvent, ForkTimeWindow } from "./forkCalendar.ts";
import { ForkTaskId } from "./forkTasks.ts";

/** The bot that plans the user's time, by its file's name. */
export const FORK_TASK_SCHEDULER: ForkBotId = "scheduler";

export const ForkTaskBlockId = TrimmedNonEmptyString.pipe(Schema.brand("ForkTaskBlockId"));
export type ForkTaskBlockId = typeof ForkTaskBlockId.Type;

/**
 * `suggested`: the scheduler's idea, on no calendar. `booking`: the user picked it and the scheduler
 * is putting it on their calendar. `scheduled`: it is there. `failed`: the scheduler could not book
 * it or never said that it did, and the user picks again. The last two are over.
 */
export const ForkTaskBlockState = Schema.Literals([
  "suggested",
  "booking",
  "scheduled",
  "failed",
  "ignored",
  "cleared",
]);
export type ForkTaskBlockState = typeof ForkTaskBlockState.Type;

const FORK_TASK_BLOCK_TASKS = 12;
const TaskIds = Schema.Array(ForkTaskId).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(FORK_TASK_BLOCK_TASKS),
);

/** One stretch of time for one or more tasks, in the order to do them. */
export const ForkTaskBlock = Schema.Struct({
  id: ForkTaskBlockId,
  state: ForkTaskBlockState,
  /** Moves with every change. An action against an older one is refused. */
  version: PositiveInt,
  taskIds: Schema.Array(ForkTaskId),
  /** Wall times in `timeZone`, inside one day. */
  ...ForkTimeWindow.fields,
  timeZone: Schema.String,
  /** Minutes on the way, on top of the tasks' own. */
  travel: Schema.optional(Schema.Int),
  /** Why these go together, or why then. */
  reason: Schema.optional(Schema.String),
  /** What kept the last pick off the calendar. */
  problem: Schema.optional(Schema.String),
  /** `failed` only because the scheduler never said how it went, so nobody knows. */
  unconfirmed: Schema.optional(Schema.Boolean),
  /** The event it is on the calendar as. */
  eventId: Schema.optional(Schema.String),
  eventUrl: Schema.optional(Schema.String),
  updatedAt: IsoDateTime,
});
export type ForkTaskBlock = typeof ForkTaskBlock.Type;

/** What a client shows of the plan. Absent until the scheduler has read the calendar once. */
export const ForkTaskPlan = Schema.Struct({
  threadId: ThreadId,
  readAt: IsoDateTime,
  blocks: Schema.Array(ForkTaskBlock),
});
export type ForkTaskPlan = typeof ForkTaskPlan.Type;

export const ForkTaskWeekEvent = Schema.Struct({
  ...ForkCalendarEvent.fields,
  /** The calendar's own id, which tells a task's event from the others. */
  id: Schema.optional(Schema.String),
});
export type ForkTaskWeekEvent = typeof ForkTaskWeekEvent.Type;

/**
 * The user's calendar as the scheduler or T3 last read it. Titles are private, so this travels only to a
 * page that draws it, never with the list of tasks.
 */
export const ForkTaskWeek = Schema.Struct({
  timeZone: Schema.String,
  readAt: IsoDateTime,
  from: Schema.String,
  to: Schema.String,
  events: Schema.Array(ForkTaskWeekEvent),
});
export type ForkTaskWeek = typeof ForkTaskWeek.Type;

const BlockRef = { blockId: ForkTaskBlockId, version: PositiveInt } as const;
export const ForkTaskPlanInput = Schema.Union([
  /** Picks a time. With `block`, it confirms, moves or regroups that one. */
  Schema.Struct({
    type: Schema.Literal("schedule"),
    taskIds: TaskIds,
    ...ForkTimeWindow.fields,
    block: Schema.optional(Schema.Struct(BlockRef)),
  }),
  /** Takes the time away. The tasks stay. */
  Schema.Struct({ type: Schema.Literal("clear"), ...BlockRef }),
  /** Closes a suggestion. The same one does not come back. */
  Schema.Struct({ type: Schema.Literal("ignore"), ...BlockRef }),
  Schema.Struct({ type: Schema.Literal("undo"), ...BlockRef }),
  /** Asks the scheduler to read the calendar again. */
  Schema.Struct({ type: Schema.Literal("refresh") }),
]);
export type ForkTaskPlanInput = typeof ForkTaskPlanInput.Type;

/** The block as it is now, or null when nothing but a reading was asked for. */
export const ForkTaskPlanResult = Schema.Struct({ block: Schema.NullOr(ForkTaskBlock) });
export type ForkTaskPlanResult = typeof ForkTaskPlanResult.Type;

const MESSAGES = {
  gone: "This time no longer exists.",
  changed: "This changed. Look at it again first.",
  closed: "One of these tasks is already finished.",
  passed: "That time has already started.",
  invalid: "That time does not fit in the days that were read.",
  told: "The scheduler already has this. Change the time instead.",
  none: "No bot plans your time here.",
  failed: "The time could not be saved.",
} as const;
export class ForkTaskPlanError extends Schema.TaggedError<ForkTaskPlanError>()(
  "ForkTaskPlanError",
  { reason: Schema.Literals(Object.keys(MESSAGES) as Array<keyof typeof MESSAGES>) },
) {
  override get message(): string {
    return MESSAGES[this.reason];
  }
}

const words = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));
/** What the scheduler says in one call. Every part is optional, and each can be repeated safely. */
export const ForkTaskScheduleFields = {
  calendar: Schema.optional(
    Schema.Struct({
      timeZone: Schema.String,
      readAt: Schema.String,
      from: Schema.String,
      to: Schema.String,
      events: Schema.Array(
        Schema.Struct({
          id: Schema.optional(Schema.String),
          title: Schema.String,
          start: Schema.String,
          end: Schema.String,
          color: Schema.optional(Schema.String),
          answered: Schema.optional(Schema.Boolean),
          busy: Schema.optional(Schema.Boolean),
        }),
      ).check(Schema.isMaxLength(300)),
    }),
  ).annotate({
    description:
      "The user's calendars, read just now (readAt), every event from `from` to `to` (dates, up to 35 days, two weeks is enough), as Google gives them: id, date-times or dates if all day, and the hex color. Set answered:false on an invite not answered yet, busy:false if shown as free.",
  }),
  suggest: Schema.optional(
    Schema.Array(
      Schema.Struct({
        taskIds: TaskIds,
        start: Schema.String,
        end: Schema.String,
        travel: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 480 }))),
        reason: Schema.optional(words(200)),
      }),
    ).check(Schema.isMaxLength(20)),
  ).annotate({
    description:
      "All your suggestions at once, replacing the ones before. taskIds in the order to do them. start and end on a quarter hour, inside one day, long enough for every task plus travel (minutes on the way), over nothing busy.",
  }),
  booked: Schema.optional(
    Schema.Array(
      Schema.Struct({
        ...BlockRef,
        eventId: words(1100),
        eventUrl: Schema.optional(words(2000).check(Schema.isPattern(/^https:\/\//i))),
        start: Schema.optional(Schema.String),
        end: Schema.optional(Schema.String),
      }),
    ).check(Schema.isMaxLength(20)),
  ).annotate({
    description:
      "Blocks whose event is on the calendar now. Pass start and end only when the user moved the event there themselves.",
  }),
  failed: Schema.optional(
    Schema.Array(Schema.Struct({ ...BlockRef, reason: words(200) })).check(Schema.isMaxLength(20)),
  ).annotate({
    description:
      "Blocks you could not book, and why, such as what is there now. Then suggest another time.",
  }),
  removed: Schema.optional(Schema.Array(ForkTaskBlockId).check(Schema.isMaxLength(20))).annotate({
    description:
      "Blocks whose event is off the calendar: deleted by you when asked, or by the user.",
  }),
} as const;
export const ForkTaskScheduleInput = Schema.Struct(ForkTaskScheduleFields);
export type ForkTaskScheduleInput = typeof ForkTaskScheduleInput.Type;
