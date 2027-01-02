import * as Schema from "effect/Schema";

/**
 * Fork: set when a bot rewrites an item the user put off without an end, until they open it. Nothing
 * else would ever show them what it says now.
 */
export const ForkSnoozeNews = Schema.optional(Schema.Literal(true));

/** `INDEFINITE_SNOOZE_UNTIL`, whose file reads the bots' settings and so this one. */
const FOREVER_MS = Date.parse("9999-12-31T23:59:59.000Z");
export const isForkSnoozedForever = (until: string | null | undefined): until is string =>
  until != null && Date.parse(until) >= FOREVER_MS;
