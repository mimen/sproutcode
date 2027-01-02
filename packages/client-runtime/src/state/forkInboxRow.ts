// oxlint-disable effecttsgo/global-date -- Days follow the device's own calendar and language.

import { forkAmountParts } from "@t3tools/contracts/forkInboxPayment";
import type { ForkInboxRowFacts } from "@t3tools/contracts/forkInboxRowFacts";
import { type M, msg, part, plural } from "gt-i18n";

import { type AccessIcon, accessProduct } from "../forkAccessCard.ts";
import { formatCompactRelativeTime } from "../relativeTime.ts";
import { type ForkInboxPlace, forkInboxFiledIn, forkInboxFolderOf } from "./forkInboxFolders.ts";
import type { ForkInboxEntry } from "./forkInboxList.ts";
import { forkTaskAmountLabel, forkTaskMinutesLabel, forkTaskPaymentLine } from "./forkTaskText.ts";

/** Fork: what a line of the Inbox says of its own kind, the same on every client. */

export type ForkInboxRowIcon = "passed" | "failed" | "running" | "pictures" | "video";
interface Note {
  readonly text: string;
  readonly icon?: ForkInboxRowIcon | undefined;
}
export interface ForkInboxRowView {
  readonly title: string;
  /** The second line. Without it the line says whose the request is. */
  readonly detail?: string | undefined;
  /** The detail is a warning. */
  readonly careful?: boolean | undefined;
  /** Before or after whose it is, on the second line. */
  readonly lead?: string | undefined;
  readonly tail?: Note | undefined;
  /** At the right of the title, and strong where it is money. */
  readonly fact?: (Note & { readonly strong?: boolean }) | undefined;
  /** At the right of both lines, where its kind has a place of its own. */
  readonly tile?: { readonly day: string; readonly time?: string | undefined } | undefined;
  readonly preview?: NonNullable<ForkInboxRowFacts["media"]>["preview"] | undefined;
  /** How it is paid, for the mark beside the day it is due. */
  readonly method?: string | undefined;
  /** In front of the title where the queue has a column for it: a logo, or null for its empty room. */
  readonly logo?: AccessIcon | null | undefined;
}

const logoOf = ({ service }: Pick<ForkInboxEntry, "service">) =>
  service ? accessProduct(service) : undefined;
/**
 * Whether a queue's rows have a column for logos. Most requests for access name no service, and a
 * column that is mostly empty only pushes the text in.
 */
export const forkInboxShowsLogos = (
  place: ForkInboxPlace,
  entries: readonly Pick<ForkInboxEntry, "service">[],
) =>
  place === "access" &&
  entries.length > 0 &&
  entries.filter((entry) => logoOf(entry)).length * 2 >= entries.length;

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function mediaNote(media: ForkInboxRowFacts["media"], m: M): Note | undefined {
  if (!media) return undefined;
  const { count, kind, seconds } = media;
  if (kind === "picture")
    return {
      icon: "pictures",
      text: m(
        msg`${plural({ count }, { one: part`${{ count }} picture`, other: part`${{ count }} pictures` })}`,
      ),
    };
  if (kind === "video")
    return {
      icon: "video",
      text:
        count === 1 && seconds !== undefined
          ? clock(seconds)
          : m(
              msg`${plural({ count }, { one: part`${{ count }} video`, other: part`${{ count }} videos` })}`,
            ),
    };
  return {
    text: m(
      msg`${plural({ count }, { one: part`${{ count }} file`, other: part`${{ count }} files` })}`,
    ),
  };
}

function checksNote(checks: ForkInboxEntry["checks"], m: M): Note | undefined {
  switch (checks) {
    case "passing":
      return {
        icon: "passed",
        text: m(msg({ context: "the checks of a pull request" })`Passed`),
      };
    case "failing":
      return {
        icon: "failed",
        text: m(msg({ context: "the checks of a pull request" })`Failed`),
      };
    case "pending":
      return {
        icon: "running",
        text: m(msg({ context: "the checks of a pull request" })`Running`),
      };
    default:
      return undefined;
  }
}

/** "+$200.00", or "6 hours" in its bot's own words. */
function forkInboxAmountLabel(amount: string, locale: string | undefined) {
  const parts = forkAmountParts(amount);
  if (!parts) return amount;
  const { sign, value, unit, isMoney } = parts;
  return isMoney
    ? `${sign === "-" ? "−" : sign}${forkTaskAmountLabel({ amount: value, currency: unit }, locale)}`
    : `${sign}${value} ${unit}`;
}

const DAY_MS = 86_400_000;
/** A weekday and its date name one day for about three weeks. Past that it takes the month. */
const WEEKDAY_DAYS = 20;
function eventTimes(
  start: string,
  options: {
    readonly nowMs: number;
    readonly locale: string | undefined;
    readonly formatTime: (iso: string) => string;
  },
) {
  const { nowMs, locale } = options;
  const [year, month, date] = start.slice(0, 10).split("-").map(Number);
  const hasTime = start.length > 10;
  // The server put it on the clock of the user's calendar, so its digits are read as they are.
  const at = new Date(
    year!,
    month! - 1,
    date!,
    hasTime ? Number(start.slice(11, 13)) : 0,
    hasTime ? Number(start.slice(14, 16)) : 0,
  );
  if (Number.isNaN(at.getTime())) return undefined;
  const isNear = Math.abs(at.getTime() - nowMs) < WEEKDAY_DAYS * DAY_MS;
  const say = (format: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, format).format(at);
  return {
    day: isNear ? `${say({ weekday: "short" })} ${date}` : say({ month: "short", day: "numeric" }),
    date: say({ month: "short", day: "numeric" }),
    time: hasTime ? options.formatTime(at.toISOString()) : undefined,
  };
}

/**
 * `own` is the queue the line stands in when that holds one kind alone. There it has room for a
 * picture, a day or a mark. Among other kinds it keeps to one fact at the right.
 */
export function forkInboxRowView(
  entry: ForkInboxEntry,
  options: {
    readonly own: boolean;
    /** As `forkInboxShowsLogos` says of the whole queue, so its text has one edge. */
    readonly logos: boolean;
    readonly nowMs: number;
    readonly locale: string | undefined;
    readonly formatTime: (iso: string) => string;
    readonly m: M;
  },
): ForkInboxRowView {
  const { own, logos, locale, m } = options;
  const { title } = entry;
  const place: ForkInboxPlace = forkInboxFiledIn(entry);
  const aged = {
    title,
    fact: { text: formatCompactRelativeTime(entry.createdAt, m, options.nowMs) },
  };
  if (forkInboxFolderOf(place) === "drafts")
    return entry.person
      ? { ...aged, title: entry.person, detail: entry.gist ?? entry.title }
      : { ...aged, ...(entry.gist ? { detail: entry.gist } : {}) };
  switch (place) {
    case "payments": {
      const { payment } = entry;
      if (!payment) return aged;
      const { text, careful } = forkTaskPaymentLine(
        { for: payment.for, payeeDetails: detailsOf(payment.details) },
        m,
      );
      return {
        title: payment.payee,
        detail: text,
        careful,
        fact: { text: forkTaskAmountLabel(payment, locale), strong: true },
        ...(own ? { method: payment.method } : {}),
      };
    }
    case "money":
      return entry.amount
        ? { title, fact: { text: forkInboxAmountLabel(entry.amount, locale), strong: true } }
        : own
          ? { title }
          : aged;
    case "pull-requests": {
      const { pullRequest } = entry;
      if (!pullRequest) return aged;
      const checks = checksNote(entry.checks, m);
      const repository = pullRequest.repository.split("/").at(-1)!;
      const detail = `${repository} · #${pullRequest.number}`;
      return own
        ? { title, detail, tail: checks, preview: entry.media?.preview }
        : { title, detail, fact: checks };
    }
    case "content": {
      const media = mediaNote(entry.media, m);
      return own
        ? { title, tail: media, preview: entry.media?.preview }
        : media
          ? { title, fact: { text: media.text } }
          : aged;
    }
    case "scheduling": {
      const { event } = entry;
      const times = event?.start ? eventTimes(event.start, options) : undefined;
      if (event?.offers)
        return {
          ...(own ? { title } : aged),
          detail: m(msg`${{ count: event.offers }} times to offer`),
        };
      if (!times) return own ? { title } : aged;
      const tail = event?.minutes ? { text: forkTaskMinutesLabel(event.minutes, m) } : undefined;
      return own
        ? { title, tail, tile: { day: times.day, time: times.time } }
        : { title, tail, fact: { text: [times.date, times.time].filter(Boolean).join(" · ") } };
    }
    case "access": {
      const product = logoOf(entry);
      return {
        ...aged,
        // A card is often named after its service, which is enough to say once.
        ...(product && !title.toLowerCase().includes(product.name.toLowerCase())
          ? { lead: product.name }
          : {}),
        ...(logos ? { logo: product?.icon ?? null } : {}),
      };
    }
    default:
      return aged;
  }
}

/** A word this app does not know counts as the careful one, as on the card. */
const detailsOf = (details: string | undefined) =>
  details === undefined ? "known" : details === "new" ? "new" : "changed";
