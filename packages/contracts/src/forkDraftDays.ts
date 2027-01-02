import * as Schema from "effect/Schema";

import { ForkCalendar, ForkOffered } from "./forkCalendar.ts";
import { ForkClash } from "./forkClash.ts";

/**
 * Fork: the days a message is about, to show beside it. They come from the answered request the
 * draft carries out, as the user saw them then. Like any calendar they travel only with the opened
 * item. Every field is optional, so an app can skip one it does not know.
 */
export const ForkDraftDays = Schema.Struct({
  /** The times the user picked, on the calendar they picked them on. */
  times: Schema.optional(Schema.Struct({ calendar: ForkCalendar, offered: ForkOffered })),
  /** What the user's answer moves, by the label of the answer. */
  clash: Schema.optional(Schema.Struct({ clash: ForkClash, pick: Schema.String })),
});
export type ForkDraftDays = typeof ForkDraftDays.Type;
