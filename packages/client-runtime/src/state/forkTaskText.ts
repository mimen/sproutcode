// oxlint-disable effecttsgo/global-date -- Labels follow the device's own calendar and language.

import type { ForkTaskPayment } from "@t3tools/contracts/forkTaskPayment";
import type { ForkTask, ForkTaskError } from "@t3tools/contracts/forkTasks";
import { type M, msg } from "gt-i18n";

import { type ForkTaskLength, ofForkTaskKind } from "./forkTasks.ts";

/** Fork: what the Tasks page says, the same on every client. */

/** A kind this app does not know goes by its own name. */
export const forkTaskKindLabel = (kind: string, m: M) =>
  ofForkTaskKind(
    {
      conversation: m(msg("Conversations")),
      computer: m(msg("Computer")),
      errand: m(msg("Errands")),
      hands: m(msg("Hands-on")),
      payment: m(msg("Payments")),
    },
    kind,
    kind.charAt(0).toUpperCase() + kind.slice(1),
  );

export const forkTaskLengthLabel = (length: ForkTaskLength, m: M) =>
  ({
    any: m(msg("Any length")),
    "15": m(msg("Up to 15 min")),
    "30": m(msg("Up to 30 min")),
    "60": m(msg("Up to 1 hour")),
    long: m(msg("Over 1 hour")),
  })[length];

export function forkTaskMinutesLabel(minutes: number, m: M) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return m(msg`${{ minutes }} min`);
  return rest === 0 ? m(msg`${{ hours }} h`) : m(msg`${{ hours }} h ${{ minutes: rest }} min`);
}

/** What the one outcome of a task without any is called. */
const forkTaskDoneLabel = (kind: string, m: M) =>
  kind === "payment" ? m(msg("Paid")) : m(msg("Done"));

/** "$750.00" in a list, where they line up. `short` leaves out empty cents, as on a button: "$750". */
export function forkTaskAmountLabel(
  { amount, currency }: Pick<ForkTaskPayment, "amount" | "currency">,
  locale: string | undefined,
  short = false,
) {
  const value = Number(amount);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    ...(short && Number.isInteger(value) ? { maximumFractionDigits: 0 } : {}),
  }).format(value);
}

/** What a payment is for, unless where the money goes is not what it was. That comes first. */
export const forkTaskPaymentLine = (
  { for: reason, payeeDetails }: Pick<ForkTaskPayment, "for" | "payeeDetails">,
  m: M,
) =>
  payeeDetails === "changed"
    ? { text: m(msg("Changed details")), careful: true }
    : payeeDetails === "new"
      ? { text: m(msg("New details")), careful: true }
      : { text: reason, careful: false };

/** What the user did with a task: how it turned out, or what became of one still open. */
export function forkTaskEndedLabel(task: ForkTask, m: M) {
  const { kind, state, result, snoozedUntil } = task;
  const unheard = task.untold ? ` · ${m(msg("Its bot hasn’t heard yet"))}` : "";
  if (state === "done") return (result?.outcome ?? forkTaskDoneLabel(kind, m)) + unheard;
  if (state === "handed-back") return m(msg("Handed back")) + unheard;
  if (state === "dropped") return m(msg("Dropped")) + unheard;
  return snoozedUntil ? m(msg("Snoozed")) : m(msg("Sent to its bot"));
}

/** Whose turn an open task is, once the user wrote to its bot. */
export const forkTaskWaitingLabel = ({ waitingSince, untold }: ForkTask, m: M) =>
  waitingSince === undefined
    ? null
    : untold
      ? m(msg("Its bot hasn’t heard yet"))
      : m(msg("Waiting on its bot"));

const localDay = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year!, month! - 1, date!);
};
const HALF_YEAR_MS = 183 * 86_400_000;
/** A calendar day in the reader's own words, with the year once it is no longer plain which one. */
export function forkTaskDayLabel(day: string, nowMs: number, locale: string | undefined) {
  const date = localDay(day);
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(Math.abs(date.getTime() - nowMs) < HALF_YEAR_MS ? {} : { year: "numeric" }),
  }).format(date);
}
/** Whether the whole day has gone by where the reader is. */
export function isForkTaskDayOver(day: string, nowMs: number) {
  const date = localDay(day);
  date.setDate(date.getDate() + 1);
  return date.getTime() <= nowMs;
}

/** A task's last day as it is shown and as it is read out: "Jan 22", "Today", then "Was due Jan 22". */
export function forkTaskDue(day: string, nowMs: number, locale: string | undefined, m: M) {
  const date = forkTaskDayLabel(day, nowMs, locale);
  if (isForkTaskDayOver(day, nowMs)) {
    const label = m(msg`Was due ${{ date }}`);
    return { late: true, label, spoken: label };
  }
  return localDay(day).getTime() <= nowMs
    ? { late: true, label: m(msg("Today")), spoken: m(msg("Due today")) }
    : { late: false, label: date, spoken: m(msg`Due ${{ date }}`) };
}

export const forkTaskErrorLabel = (reason: ForkTaskError["reason"] | undefined, m: M) => {
  switch (reason) {
    case "gone":
      return m(msg("This task no longer exists."));
    case "changed":
      return m(msg("This task just changed. Look at it again first."));
    case "closed":
      return m(msg("This task is already closed."));
    case "open":
      return m(msg("This task is already open."));
    case "withdrawn":
      return m(msg("Its bot took this task back."));
    case "empty":
      return m(msg("Write something or add a file first."));
    case "told":
      return m(msg("It’s too late to undo. Its bot already has this."));
    default:
      return m(msg("That didn’t go through. Try again."));
  }
};
