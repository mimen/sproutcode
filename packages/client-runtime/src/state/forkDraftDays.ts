import { forkWallDay } from "@t3tools/contracts/forkCalendar";
import type { ForkDraftDays } from "@t3tools/contracts/forkDraftDays";

import { type ForkCalendarWords, forkShortRange, forkWeekdayLabel } from "./forkCalendarText.ts";
import { forkClashSays } from "./forkClash.ts";

/** Fork: the days a message is about, in words, the same on every client. */

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Words that only say that the user picked something, which the heading does. */
const PICK_WORDS = wordsOf(
  "you your the this that these times time picked chose answer pick is are",
);

/** In one line: "Tue 10 to 11:30, Wed 2 to 3:30", or what moves where. */
export function forkDraftDaysLine({ clash, times }: ForkDraftDays, words: ForkCalendarWords) {
  if (clash) return forkClashSays(clash.clash, clash.pick, words, true).lines.join(", ");
  return (times?.offered.windows ?? [])
    .map(
      (window) =>
        `${forkWeekdayLabel(forkWallDay(window.start), words.locale)} ${forkShortRange(window, words)}`,
    )
    .join(", ");
}

/**
 * Whether the bot's own line says no more than the heading over the days. One word more, such as a
 * name or "asked", and it stays. So does any other language.
 */
export function forkRepeatsDays(
  { clash }: ForkDraftDays,
  line: string,
  /** The heading over picked times. */
  picked: string,
  words: ForkCalendarWords,
) {
  const heading = clash ? forkClashSays(clash.clash, clash.pick, words).lines.join(" ") : picked;
  const known = new Set([...wordsOf(heading), ...PICK_WORDS]);
  return wordsOf(line).every((word) => known.has(word));
}
