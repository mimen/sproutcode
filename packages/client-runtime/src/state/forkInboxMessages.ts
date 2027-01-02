import { type M, msg } from "gt-i18n";

import { type ForkInboxPlace, forkInboxFolderOf } from "./forkInboxFolders.ts";
import { type ForkInboxEntry, type ForkInboxGroup, forkInboxSection } from "./forkInboxList.ts";

/** Fork: messages to send, by whose turn it is or by what they are about, the same on every client. */

export type ForkInboxMessageGrouping = "turn" | "topic";
/** Only messages can be grouped so. */
export const isForkInboxMessagePlace = (place: ForkInboxPlace) =>
  forkInboxFolderOf(place) === "drafts";

/** `waiting`: they wrote last. `new`: nobody wrote, or nobody has for a month. `follow-up`: the user did. */
const TURNS = ["waiting", "new", "follow-up", "mass", "other"] as const;
export type ForkInboxTurn = (typeof TURNS)[number];
type Message = Pick<ForkInboxEntry, "sendsBy" | "lastMessage" | "topic">;

const DAY_MS = 24 * 60 * 60_000;
const QUIET_DAYS = 30;
const daysSince = (at: number, nowMs: number) => Math.max(0, Math.floor((nowMs - at) / DAY_MS));

function forkInboxTurn(entry: Message, nowMs: number): ForkInboxTurn {
  if (entry.sendsBy === "mass") return "mass";
  const last = entry.lastMessage;
  if (!last) return "other";
  if (last.at === undefined) return last.by === "nobody" ? "new" : "other";
  if (daysSince(last.at, nowMs) >= QUIET_DAYS) return "new";
  return last.by === "them" ? "waiting" : last.by === "me" ? "follow-up" : "other";
}

const sameTopic = (topic: string) => topic.toLowerCase().replace(/\s+/g, " ").trim();

/** Due today first. Then who waits longest, or for a new message the one written last. */
function byNeed<T extends ForkInboxEntry>(entries: readonly T[], nowMs: number): T[] {
  return entries
    .map((entry) => {
      const turn = forkInboxTurn(entry, nowMs);
      const made = -Date.parse(entry.createdAt);
      return {
        entry,
        today: forkInboxSection(entry, nowMs) === "today" ? 0 : 1,
        turn: TURNS.indexOf(turn),
        at: turn === "waiting" || turn === "follow-up" ? (entry.lastMessage?.at ?? made) : made,
      };
    })
    .sort((a, b) => a.today - b.today || a.turn - b.turn || a.at - b.at)
    .map(({ entry }) => entry);
}

/** The groups in a fixed order, or the topics by how much each holds. What fits in none comes last. */
export function groupForkInboxMessages<T extends ForkInboxEntry>(
  entries: readonly T[],
  by: ForkInboxMessageGrouping,
  options: {
    readonly nowMs: number;
    /** The user picked an order, and `entries` are in it. */
    readonly sorted: boolean;
  },
): ForkInboxGroup<T>[] {
  const { nowMs } = options;
  const groups = new Map<string, { readonly key: string; readonly entries: T[] }>();
  for (const entry of options.sorted ? entries : byNeed(entries, nowMs)) {
    const key = by === "turn" ? forkInboxTurn(entry, nowMs) : (entry.topic ?? "other");
    // Bots on two machines can write one topic in two ways.
    const id = by === "turn" || !entry.topic ? key : `topic:${sameTopic(entry.topic)}`;
    const group = groups.get(id);
    if (group) group.entries.push(entry);
    else groups.set(id, { key, entries: [entry] });
  }
  if (by === "turn") return TURNS.flatMap((turn) => groups.get(turn) ?? []);
  const other = groups.get("other");
  groups.delete("other");
  return [
    ...[...groups.values()].sort(
      (a, b) => b.entries.length - a.entries.length || a.key.localeCompare(b.key),
    ),
    ...(other ? [other] : []),
  ];
}

/** The groups side by side. By turn the small last ones share a column, so three fit on a page. */
export function forkInboxMessageColumns<T>(
  groups: readonly ForkInboxGroup<T>[],
  by: ForkInboxMessageGrouping,
): readonly (readonly ForkInboxGroup<T>[])[] {
  if (by === "topic") return groups.map((group) => [group]);
  const ends = (key: string) => key !== "waiting" && key !== "new";
  const last = groups.filter(({ key }) => ends(key));
  return [
    ...groups.filter(({ key }) => !ends(key)).map((group) => [group]),
    ...(last.length ? [last] : []),
  ];
}

export function forkInboxMessageGroupLabel(
  key: string,
  by: ForkInboxMessageGrouping,
  m: M,
): string {
  if (key === "other") return m(msg({ context: "messages that fit no other group" })`Other`);
  if (by === "topic") return key;
  const labels: Record<string, string> = {
    waiting: m(msg({ context: "messages the other person wrote last" })`Waiting for you`),
    new: m(msg("New messages")),
    "follow-up": m(msg({ context: "messages the user wrote last" })`To follow up`),
    mass: m(msg({ context: "messages to many people at once" })`Mass sends`),
  };
  return labels[key] ?? key;
}

/** Who wrote last and how long ago, as Comma has it. Null when T3 doesn't know. */
export function forkInboxLastWrote(
  entry: Message,
  options: { readonly nowMs: number; readonly locale: string | undefined; readonly m: M },
): { readonly by: "me" | "them" | "nobody"; readonly text: string } | null {
  const { nowMs, locale, m } = options;
  const last = entry.lastMessage;
  if (!last) return null;
  if (last.by === "nobody") return { by: "nobody", text: m(msg("New message")) };
  if (last.at === undefined || (last.by !== "me" && last.by !== "them")) return null;
  const days = daysSince(last.at, nowMs);
  const [count, unit] = days < 60 ? [days, "day"] : [Math.round(days / 30), "month"];
  const ago = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
    -count,
    unit as "day" | "month",
  );
  if (last.by === "me") return { by: "me", text: m(msg`You wrote ${{ ago }}`) };
  if (days < 1 || days >= QUIET_DAYS) return { by: "them", text: m(msg`They wrote ${{ ago }}`) };
  const long = new Intl.NumberFormat(locale, { style: "unit", unit: "day", unitDisplay: "long" });
  return { by: "them", text: m(msg`Waiting ${{ duration: long.format(days) }}`) };
}
