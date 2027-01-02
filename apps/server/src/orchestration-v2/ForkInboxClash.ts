import type { ForkCalendarInput, ForkTimeWindow } from "@t3tools/contracts/forkCalendar";
import { forkWallDay, isForkAllDay } from "@t3tools/contracts/forkCalendar";
import type { ForkClash } from "@t3tools/contracts/forkClash";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import {
  endOf,
  instantOf,
  isoOf,
  offerLabel,
  overlaps,
  readCalendarDays,
  wallOf,
} from "./ForkInboxCalendar.ts";
import { REPORT_BACK } from "./ForkInboxInvite.ts";

/** Fork: two events in each other's way, with what each answer would do to them. */

type Option = OrchestrationV2UserInputQuestion["options"][number];
type Move = ForkClash["moves"][number];

const FIELDS = ["option", "id", "start", "end"];
const SHAPE =
  "Each of calendar.moves takes texts: option (the label of one of options), id of one of calendar.events, and its new start and end, or neither if it comes off the calendar.";

const plain = (label: string) => label.replace(/\s*\(recommended\)[.!]?$/i, "").trim();

export const readClash = Effect.fn("ForkInboxClash.read")(function* (
  input: ForkCalendarInput,
  options: readonly Option[],
  nowMs: number,
) {
  if (input.offers?.length || input.invite)
    return yield* Effect.fail("A clash takes no offers and no invite. Ask about those apart.");
  const read = yield* readCalendarDays(input);
  const timeZone = DateTime.zoneMakeNamedUnsafe(read.timeZone);
  const moves: (Omit<Move, "event"> & { readonly of: (typeof read.events)[number] })[] = [];
  for (const [index, given] of (input.moves ?? []).entries()) {
    const name = `calendar.moves[${index}]`;
    const { option, id, start, end } = given;
    if (
      Object.keys(given).some((key) => !FIELDS.includes(key)) ||
      !option ||
      !id ||
      !start !== !end
    )
      return yield* Effect.fail(`${name} does not read. ${SHAPE}`);
    const label = options.find((one) => plain(one.label) === plain(option))?.label;
    if (!label) return yield* Effect.fail(`${name} names no answer in options. ${SHAPE}`);
    const of = read.events.find((event) => event.id === id.trim());
    if (!of) return yield* Effect.fail(`${name} names no event in calendar.events. ${SHAPE}`);
    if (isForkAllDay(of))
      return yield* Effect.fail(`${name} moves an all-day event. Say it in the option instead.`);
    if (DateTime.toEpochMillis(instantOf(of.end, timeZone)) <= nowMs)
      return yield* Effect.fail(`${name} moves an event that is already over.`);
    if (moves.some((move) => move.option === label && move.of === of))
      return yield* Effect.fail(`${name} moves the same event twice in one answer.`);
    if (!start || !end) {
      moves.push({ option: label, id: id.trim(), of });
      continue;
    }
    const from = wallOf(start, timeZone);
    const wallEnd = wallOf(end, timeZone);
    if (!from || !wallEnd) return yield* Effect.fail(`${name} needs date-times. ${SHAPE}`);
    const to = { start: from, end: endOf(from, wallEnd) };
    if (to.end <= to.start || forkWallDay(to.start) !== forkWallDay(to.end))
      return yield* Effect.fail(`${name} has to start and end on one day.`);
    if (forkWallDay(from) < read.from || forkWallDay(from) > read.to)
      return yield* Effect.fail(
        `${name} goes to a day you did not read. Cover it with calendar.from, to and events.`,
      );
    if (DateTime.toEpochMillis(instantOf(from, timeZone)) <= nowMs)
      return yield* Effect.fail(`${name} goes to a time that has passed.`);
    moves.push({ option: label, id: id.trim(), of, to });
  }
  const days = [
    ...new Set(
      moves.flatMap(({ of, to }) => [
        forkWallDay(of.start),
        ...(to ? [forkWallDay(to.start)] : []),
      ]),
    ),
  ].toSorted();
  const onDays = read.events.filter((event) =>
    days.some((day) =>
      isForkAllDay(event)
        ? event.start <= day && event.end > day
        : overlaps(event, { start: `${day}T00:00`, end: `${day}T24:00` }),
    ),
  );
  return {
    timeZone: read.timeZone,
    readAt: read.readAt,
    days,
    events: onDays.map(({ id: _id, ...event }) => event),
    moves: moves.map(({ of, ...move }) => ({ ...move, event: onDays.indexOf(of) })),
  } satisfies ForkClash;
});

/** What the calendar showed for an answer. It names no title. */
function shownFor({ moves, timeZone: name }: ForkClash, pick: string) {
  const timeZone = DateTime.zoneMakeNamedUnsafe(name);
  const exact = (to: ForkTimeWindow) =>
    `${offerLabel(to)} (${isoOf(to.start, timeZone)} to ${isoOf(to.end, timeZone)})`;
  return moves
    .filter(({ option }) => option === pick)
    .map(({ id, to }) => (to ? `${id} moves to ${exact(to)}` : `${id} comes off the calendar`));
}

const LIMITS =
  "Read the events again first. Where anyone else is on one, this approves no message and no change yet: draft the message and let them send it.";

/**
 * Goes with words typed about a clash. Words that clearly name an answer count like picking it, so
 * they come with what each one showed. `isOld`: they wrote about a version that changed since.
 */
export const wordsOnClash = (clash: ForkClash, options: readonly Option[], isOld: boolean) =>
  `\n\n[T3 Code: ${
    isOld
      ? "this clash changed since they wrote, so their words pick no answer. Ask on the item."
      : `words that clearly name one answer count as picking it. Their calendar showed: ${options
          .map(({ label }) => `"${label}": ${shownFor(clash, label).join(", ") || "nothing moves"}`)
          .join(
            "; ",
          )}. ${LIMITS} If they want something else, move nothing and send a replacement with the calendar as they want it.`
  }]`;

/** What goes with a picked answer, so the bot does what the user saw. */
export function clashNote(clash: ForkClash, pick: string) {
  const shown = shownFor(clash, pick);
  return [
    shown.length
      ? `With that answer their calendar showed: ${shown.join("; ")}. Nothing has moved yet.`
      : "With that answer nothing moves on their calendar. That settles it, so do not ask again.",
    ...(shown.length ? [LIMITS] : []),
  ].join("\n");
}

/** What the scheduler reads for a picked answer. The clash stays open until it says what came of it. */
export const clashOrder = (clash: ForkClash, pick: string, words: string | undefined) =>
  [
    `They picked "${pick}". ${clashNote(clash, pick)}`,
    ...(words ? [`With these words, a note to you:\n${words}`] : []),
    `${REPORT_BACK} Where you drafted a message, settledAs says so.`,
  ].join("\n");
