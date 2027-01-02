import * as Schema from "effect/Schema";

import { IsoDateTime } from "./baseSchemas.ts";
import { ForkCalendarEvent } from "./forkCalendar.ts";

/**
 * Fork: an invite someone sent the user, to answer on their own day. T3 writes to no calendar. The
 * scheduler bot answers it there once the user pressed, and only a press counts, never typed words,
 * since other people can hear of it. Like the calendar, it travels only with the opened item.
 */
export const ForkInvite = Schema.Struct({
  /** The scheduler's own name for the event, which it gets back with the answer. */
  id: Schema.String,
  /** Who sent it. */
  by: Schema.String,
  place: Schema.optional(Schema.String),
  people: Schema.optional(Schema.Array(Schema.String)),
  /** How a series repeats, in words. Answering it answers every date. */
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

/** Between what the user pressed and what that allows, which only the bot needs to read. */
export const FORK_PRESSED_HEADING = "\n\n[T3 Code: what this press allows]\n";

/** The option that accepts, as every app and the bot know it. */
export const forkAcceptLabel = (invite: Pick<ForkInvite, "repeats">) =>
  invite.repeats ? "Accept all" : "Accept";
