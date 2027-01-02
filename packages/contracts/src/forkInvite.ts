import * as Schema from "effect/Schema";

import { IsoDateTime } from "./baseSchemas.ts";
import { ForkCalendarEvent, forkWallDay } from "./forkCalendar.ts";

/**
 * Fork: an invite someone sent the user, to answer on their own day. T3 writes to no calendar. The
 * scheduler bot answers it there, for a press or for words as clear as one. Like the calendar, it
 * travels only with the opened item.
 */
export const ForkInvite = Schema.Struct({
  /** The scheduler's own name for the event, which it gets back with the answer. */
  id: Schema.String,
  /** Its name for the whole series, where `id` is one date of it. Each can be answered by its own. */
  series: Schema.optional(Schema.String),
  /** Who sent it. */
  by: Schema.String,
  place: Schema.optional(Schema.String),
  people: Schema.optional(Schema.Array(Schema.String)),
  /** How a series repeats, in words. */
  repeats: Schema.optional(Schema.String),
  timeZone: Schema.String,
  readAt: IsoDateTime,
  event: ForkCalendarEvent,
  /** What else is on those days. */
  from: Schema.String,
  to: Schema.String,
  others: Schema.Array(ForkCalendarEvent),
});
export type ForkInvite = typeof ForkInvite.Type;

/** Says no with words for the person who invited them. Words beside any other answer are the bot's. */
export const FORK_DECLINE_WITH_NOTE = "Decline with a note";

/** Between what the user pressed and what that allows, which only the bot needs to read. */
export const FORK_PRESSED_HEADING = "\n\n[T3 Code: what this press allows]\n";

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/**
 * The options that accept, as every app and the bot know them. The second is for the date on the
 * calendar alone, and is there only if the bot can tell that date from its series.
 */
export function forkAcceptLabels({
  repeats,
  series,
  event,
}: Pick<ForkInvite, "repeats" | "series" | "event">): readonly string[] {
  if (!repeats) return ["Accept"];
  const [, month, day] = forkWallDay(event.start).split("-");
  return ["Accept all", ...(series ? [`Accept ${MONTHS[Number(month) - 1]} ${Number(day)}`] : [])];
}
