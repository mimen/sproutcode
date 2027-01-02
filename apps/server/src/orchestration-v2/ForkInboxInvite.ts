import type { ForkCalendarEvent, ForkCalendarInput } from "@t3tools/contracts/forkCalendar";
import { forkWallDay, isForkAllDay, type ForkTimeWindow } from "@t3tools/contracts/forkCalendar";
import { FORK_TASK_SCHEDULER } from "@t3tools/contracts/forkTaskPlan";
import { type ForkInvite, forkAcceptLabel } from "@t3tools/contracts/forkInvite";
import type {
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { endOf, instantOf, isoOf, offerLabel, readCalendarDays } from "./ForkInboxCalendar.ts";

/**
 * Fork: an invite the user answers on their own day. A press goes to the scheduler bot the way typed
 * words do, so the item stays open and with the bot until it says what came of it, and comes back if
 * it says nothing. The message itself tells the bot what the press allows.
 */

type Option = OrchestrationV2UserInputQuestion["options"][number];

const FIELDS = ["id", "from", "place", "people", "repeats"];
const MAX = 300;
const SHAPE =
  "calendar.invite takes texts: id of one of calendar.events, from (who sent it), and where there is one place, people (separated by commas) and repeats (such as: Every Thursday).";

/** An all-day event names the day after its last, and midnight belongs to the day before. */
function lastDayOf(event: ForkCalendarEvent) {
  const end = forkWallDay(event.end);
  const before = isForkAllDay(event) || event.end.endsWith("T00:00");
  return before && end > forkWallDay(event.start)
    ? DateTime.formatIsoDateUtc(DateTime.add(DateTime.makeUnsafe(end), { days: -1 }))
    : end;
}

/** When it is over. An all-day event names the day after its last one. */
const endsAt = ({ event, timeZone: name }: Pick<ForkInvite, "event" | "timeZone">) => {
  const timeZone = DateTime.zoneMakeNamedUnsafe(name);
  const end = isForkAllDay(event) ? `${event.end}T00:00` : event.end;
  return DateTime.toEpochMillis(instantOf(end, timeZone));
};

/** Refuses an invite or a clash from a bot that could do nothing about it. */
export const onlyFromScheduler = (
  botId: string | null | undefined,
  calendars: readonly (ForkCalendarInput | undefined)[],
) =>
  botId !== FORK_TASK_SCHEDULER &&
  calendars.some((calendar) => calendar?.invite || calendar?.moves?.length)
    ? Effect.fail(
        "Only the scheduler bot asks about an invite or a clash, since it is the one that writes to the calendar. Send it what you found with t3_thread_send instead.",
      )
    : Effect.void;

export const readInvite = Effect.fn("ForkInboxInvite.read")(function* (
  input: ForkCalendarInput,
  given: Readonly<Record<string, string>>,
  nowMs: number,
) {
  if (input.offers?.length)
    return yield* Effect.fail("An invite takes no offers. Ask for other times on its own request.");
  const unknown = Object.keys(given).find((key) => !FIELDS.includes(key));
  const { id, from: by, place, people, repeats } = given;
  if (unknown || !id?.trim() || !by?.trim()) return yield* Effect.fail(SHAPE);
  const { events, ...days } = yield* readCalendarDays(input);
  const asked = events.find((event) => event.id === id.trim());
  if (!asked) return yield* Effect.fail(`No event in calendar.events has that id. ${SHAPE}`);
  const event = withoutId({ ...asked, answered: false });
  if (endsAt({ event, timeZone: days.timeZone }) <= nowMs)
    return yield* Effect.fail("That invite is already over. There is nothing left to answer.");
  const short = (text: string | undefined) => text?.replace(/\s+/g, " ").trim().slice(0, MAX);
  const names = (people ?? "").split(",").flatMap((name) => short(name) || []);
  const first = forkWallDay(event.start);
  const last = lastDayOf(event);
  return {
    id: id.trim(),
    by: short(by)!,
    ...(short(place) ? { place: short(place)! } : {}),
    ...(names.length ? { people: names.slice(0, 20) } : {}),
    ...(short(repeats) ? { repeats: short(repeats)! } : {}),
    timeZone: days.timeZone,
    readAt: days.readAt,
    event,
    from: first,
    to: last,
    others: events
      .filter(
        (other) => other !== asked && forkWallDay(other.start) <= last && lastDayOf(other) >= first,
      )
      .map(withoutId),
  } satisfies ForkInvite;
});

const withoutId = ({ id: _id, ...event }: ForkCalendarEvent & { readonly id?: string }) => event;

const firstName = (by: string) => by.split(" ")[0]!;

/** Accept is T3's own. What else can be said is the bot's, or what anyone can say to an invite. */
export function inviteOptions(invite: ForkInvite, others: readonly Option[]): readonly Option[] {
  const accept = forkAcceptLabel(invite);
  const who = firstName(invite.by);
  const rest = others.filter(({ label }) => !/^accept( all)?$/i.test(label.trim()));
  return [
    { label: accept, description: `${who} sees your yes.` },
    ...(rest.length
      ? rest
      : [
          {
            label: "Ask for another time",
            description: `You pick times next, and I write to ${who}.`,
          },
          { label: "Decline", description: `${who} sees your no.` },
        ]),
  ];
}

/** "Tue, Jan 5, 2 to 3 PM", and the exact times beside it. Never what the event is called. */
function when({ event, timeZone: name }: ForkInvite) {
  if (isForkAllDay(event)) return `all day, ${event.start} to before ${event.end}`;
  const timeZone = DateTime.zoneMakeNamedUnsafe(name);
  const window: ForkTimeWindow = { start: event.start, end: endOf(event.start, event.end) };
  const exact = `${isoOf(event.start, timeZone)} to ${isoOf(event.end, timeZone)}`;
  return forkWallDay(window.end) === forkWallDay(window.start)
    ? `${offerLabel(window)} (${exact})`
    : exact;
}

/** What the scheduler reads for a press. `open`: the item waits for what it says next. */
export function inviteOrder(
  invite: ForkInvite,
  pick: string,
  input: { readonly words?: string | undefined; readonly open: boolean },
) {
  const isAccept = pick === forkAcceptLabel(invite);
  const scope = invite.repeats
    ? `every date of this series (${invite.repeats})`
    : "this one invite, this once";
  return [
    `They pressed "${pick}" on the invite ${invite.id} from ${invite.by}, ${when(invite)}.`,
    isAccept
      ? `That approves accepting ${scope}, and nothing else. Nothing was answered yet.`
      : `That is their answer to ${scope}. Nothing was answered yet.`,
    ...(input.words ? [`With these words:\n${input.words}`] : []),
    "Read the event again first. If it moved, was called off or is answered already, change nothing. Write to nobody.",
    input.open
      ? "Then use t3_update_request on this request: settledAs says in one sentence what stands now, once you read it back. If it did not work or the event changed, a replacement with the calendar as it is now, whose context opens with what happened. Until you do, they see it as waiting on you."
      : "If it did not work or the event changed, ask again with a new request that opens with what happened.",
  ].join("\n");
}

/** The invite an answer is for, with what was pressed, or undefined for any other. */
export const pressedOnInvite = Effect.fn("ForkInboxInvite.pressed")(function* (
  item: OrchestrationV2TurnItem | null | undefined,
  pick: string | undefined,
  nowMs: number,
) {
  const question = item?.type === "user_input_request" ? item.questions[0] : undefined;
  const invite = question?.forkInvite;
  if (!question || !invite || pick === undefined) return undefined;
  if (!question.options.some(({ label }) => label === pick))
    return yield* Effect.fail("This invite does not take that answer. Look at it again.");
  if (pick === forkAcceptLabel(invite) && endsAt(invite) <= nowMs)
    return yield* Effect.fail("This invite is already over, so it was not accepted.");
  return invite;
});
