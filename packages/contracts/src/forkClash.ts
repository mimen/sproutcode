import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt } from "./baseSchemas.ts";
import { ForkCalendarEvent, ForkTimeWindow } from "./forkCalendar.ts";

/**
 * Fork: events that get in each other's way, on the days they are on, with what each answer would
 * move. The answers are plain options. Picking one only shows it: the scheduler bot takes it from
 * there. Like the calendar, it travels only with the opened item.
 */
export const ForkClash = Schema.Struct({
  timeZone: Schema.String,
  readAt: IsoDateTime,
  /** The days it is about, in order. They need not follow each other. */
  days: Schema.Array(Schema.String).check(Schema.isMinLength(1)),
  /** Everything on those days. */
  events: Schema.Array(ForkCalendarEvent),
  moves: Schema.Array(
    Schema.Struct({
      /** The label of the answer that does it. */
      option: Schema.String,
      /** The scheduler's own name for the event, which it gets back with the answer. */
      id: Schema.String,
      /** Its place in `events`. */
      event: NonNegativeInt,
      /** Where it goes. Without it, the event comes off the calendar. */
      to: Schema.optional(ForkTimeWindow),
    }),
  ).check(Schema.isMinLength(1)),
});
export type ForkClash = typeof ForkClash.Type;
