// oxlint-disable effecttsgo/global-date -- Labels follow the device's own calendar and language.

import type { ForkInboxTalk } from "@t3tools/contracts/forkInboxTalk";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import type { ForkInboxOutgoing } from "./forkInboxSession.ts";
import type { ForkInboxDraftItem, ForkInboxQuestionItem } from "./forkInboxText.ts";

/** Fork: where an Inbox item stands with its bot once the user wrote about it, on every client. */

export type ForkInboxTalkItem = ForkInboxQuestionItem | ForkInboxDraftItem;
/** Anything the user can write about. */
export type ForkInboxTalked =
  | ForkInboxTalkItem
  | { readonly type: "update"; readonly forkTalk?: ForkInboxTalk | undefined };

export interface ForkInboxExchange {
  /** Words that did not go out, which only this device has. */
  readonly unsent: readonly ForkInboxOutgoing[];
  /** The bot has the item since then. */
  readonly workingSince: string | null;
  /** The server has the words. */
  readonly arrived: boolean;
}

export function forkInboxExchange(
  item: ForkInboxTalked | null,
  outgoing: readonly ForkInboxOutgoing[],
): ForkInboxExchange {
  const talk = item?.forkTalk;
  const known = new Set(talk?.messages.map(({ id }) => id));
  const local = outgoing.filter(({ messageId }) => !known.has(messageId));
  const sending = local.find(({ phase }) => phase === "sending" || phase === "sent");
  return {
    unsent: local.filter(({ phase }) => phase === "failed" || phase === "held"),
    workingSince: talk?.waitingSince ?? sending?.at ?? null,
    arrived: talk?.waitingSince !== undefined,
  };
}

/** The mark on an item its bot sent back, until it is opened. */
export function forkInboxNewsLabel(news: string | undefined, m: M): string | null {
  switch (news) {
    case undefined:
      return null;
    case "unfinished":
      return m(msg({ context: "the bot stopped before it was done" })`Not finished`);
    case "rewritten":
      return m(msg({ context: "the bot rewrote it while it was put away" })`Changed`);
    default:
      return m(msg({ context: "the bot answered the user" })`Replied`);
  }
}

/** `14s`, `3m`, `1h 5m`: how long a bot has had an item. */
export function forkInboxElapsed(sinceIso: string, nowMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - Date.parse(sinceIso)) / 1_000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** "Just now", "2m ago", "Yesterday": when something was said, beside who said it. */
export function forkInboxAgo(
  iso: string,
  options: { readonly nowMs: number; readonly locale: string | undefined; readonly m: M },
): string {
  const { nowMs, m } = options;
  const at = new Date(iso);
  const minutes = Math.floor((nowMs - at.getTime()) / 60_000);
  if (minutes < 1) return m(msg("Just now"));
  if (minutes < 60) return m(msg`${{ count: minutes }}m ago`);
  const today = new Date(nowMs);
  if (at.toDateString() === today.toDateString())
    return m(msg`${{ count: Math.floor(minutes / 60) }}h ago`);
  today.setDate(today.getDate() - 1);
  if (at.toDateString() === today.toDateString()) return m(msg("Yesterday"));
  return at.toLocaleDateString(options.locale, { month: "short", day: "numeric" });
}
