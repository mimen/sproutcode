import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import type { ForkInboxView } from "./forkInboxAtoms.ts";
import {
  type ForkInboxEntry,
  forkInboxSection,
  type ForkInboxUpdateEntry,
} from "./forkInboxList.ts";

/**
 * Fork: the Inbox by kind of work. A folder or a part of one is the whole Inbox narrowed to what
 * belongs there, and every item belongs to one folder. Links name them by these ids.
 */
export const FORK_INBOX_FOLDERS = [
  { id: "inbox", parts: ["decisions", "money", "access", "scheduling", "updates"] },
  { id: "drafts", parts: ["imessage", "gmail", "slack", "instagram", "mass"] },
  { id: "reviews", parts: ["pull-requests", "content"] },
] as const;
type Folder = (typeof FORK_INBOX_FOLDERS)[number];
export type ForkInboxFolderId = Folder["id"];
export type ForkInboxPlace = ForkInboxFolderId | Folder["parts"][number];

const PLACES: ReadonlySet<string> = new Set(
  FORK_INBOX_FOLDERS.flatMap(({ id, parts }) => [id, ...parts]),
);
/** The place a link names. One this app doesn't know opens the whole Inbox. */
export const forkInboxPlace = (named: string | undefined): ForkInboxPlace =>
  named !== undefined && PLACES.has(named) ? (named as ForkInboxPlace) : "inbox";

export const forkInboxFolderOf = (place: ForkInboxPlace): ForkInboxFolderId =>
  FORK_INBOX_FOLDERS.find(
    ({ id, parts }) => id === place || (parts as readonly string[]).includes(place),
  )!.id;

/** What of an item tells where it is filed. Its category alone does for all but messages. */
export type ForkInboxFiled = Pick<ForkInboxEntry, "category"> &
  Partial<Pick<ForkInboxEntry, "type" | "via" | "sendsBy">>;

const BY_KIND: Readonly<Record<string, ForkInboxPlace>> = {
  message: "drafts",
  code: "pull-requests",
  review: "content",
  money: "money",
  security: "access",
  access: "access",
  command: "access",
  date: "scheduling",
  // What closed lists finished reports beside the requests.
  report: "updates",
};

/** The one place an item is filed in. A message whose app is not known is in Drafts itself. */
export function forkInboxFiledIn(row: ForkInboxFiled): ForkInboxPlace {
  // Also while its bot has to know something first.
  const kind = row.type === "draft" ? "drafts" : (BY_KIND[row.category] ?? "decisions");
  if (kind !== "drafts") return kind;
  const app = row.sendsBy ?? row.via;
  return (FORK_INBOX_FOLDERS[1].parts as readonly string[]).includes(app ?? "")
    ? (app as ForkInboxPlace)
    : kind;
}

/** A category that stands for each folder, so a group of several gets one name and one icon. */
const GROUP_KIND: Partial<Record<ForkInboxPlace, string>> = {
  access: "access",
  drafts: "message",
  scheduling: "date",
  money: "money",
  "pull-requests": "code",
  content: "review",
};
/** What a list grouped by kind puts an item under: its folder, with the messages of all apps as one. */
export function forkInboxGroupKind(row: ForkInboxFiled): string {
  if (row.category === "task") return "task";
  const filed = forkInboxFiledIn(row);
  return GROUP_KIND[forkInboxFolderOf(filed) === "drafts" ? "drafts" : filed] ?? "decision";
}

/** Whether a place shows it. The Inbox shows everything, any other folder what its parts do. */
export function isInForkInboxPlace(row: ForkInboxFiled, place: ForkInboxPlace): boolean {
  if (place === "inbox") return true;
  const filed = forkInboxFiledIn(row);
  return filed === place || forkInboxFolderOf(filed) === place;
}

/** The whole Inbox with only the requests and the news that are kept, wherever they stand in it. */
export function narrowForkInbox<T extends ForkInboxView>(
  inbox: T,
  keepRequest: (entry: ForkInboxEntry) => boolean,
  keepNews: (news: Pick<ForkInboxUpdateEntry, "environmentId" | "threadId" | "botId">) => boolean,
): T {
  const narrow = <
    Part extends Pick<
      ForkInboxView,
      "open" | "bots" | "snoozed" | "waiting" | "updates" | "briefings"
    >,
  >(
    part: Part,
  ) => ({
    ...part,
    open: part.open.filter(keepRequest),
    bots: part.bots.filter(keepRequest),
    snoozed: part.snoozed.filter(keepRequest),
    waiting: part.waiting.filter(keepRequest),
    updates: part.updates.filter(keepNews),
    briefings: part.briefings.filter(keepNews),
  });
  return { ...narrow(inbox), deprioritized: narrow(inbox.deprioritized) };
}

/** The Inbox as a place shows it. Updates and reports ask nothing, so they are in none but their own. */
export const forkInboxAt = <T extends ForkInboxView>(inbox: T, place: ForkInboxPlace): T =>
  place === "inbox"
    ? inbox
    : narrowForkInbox(
        inbox,
        (entry) => isInForkInboxPlace(entry, place),
        () => place === "updates",
      );

export interface ForkInboxPlaceCount {
  readonly total: number;
  /** What its page lists under Today. */
  readonly today: number;
}

export const forkInboxPlaceCount = (
  inbox: ForkInboxView,
  place: ForkInboxPlace,
): ForkInboxPlaceCount => {
  const { open, updates, briefings, nowMs } = forkInboxAt(inbox, place);
  return {
    total: open.length + (place === "updates" ? updates.length + briefings.length : 0),
    today: open.filter((entry) => forkInboxSection(entry, nowMs) === "today").length,
  };
};

/** Nothing open, put off, with a bot or to read. */
export const isForkInboxEmpty = (inbox: ForkInboxView) =>
  [inbox, inbox.deprioritized].every(
    ({ open, bots, snoozed, waiting, updates }) =>
      open.length + bots.length + snoozed.length + waiting.length + updates.length === 0,
  );

/** The folders with what is in them. A part with nothing in it is left out, unless it is open. */
export const forkInboxFolders = (inbox: ForkInboxView, open: ForkInboxPlace | null) =>
  FORK_INBOX_FOLDERS.map(({ id, parts }) => ({
    id,
    ...forkInboxPlaceCount(inbox, id),
    parts: parts
      .map((part) => ({ id: part, ...forkInboxPlaceCount(inbox, part) }))
      .filter((part) => part.total > 0 || part.id === open),
  }));

export function forkInboxPlaceLabels(m: M): Readonly<Record<ForkInboxPlace, string>> {
  return {
    inbox: m(msg({ context: "sidebar bots section" })`Inbox`),
    decisions: m(msg("Decisions")),
    money: m(msg("Money")),
    access: m(msg("Access")),
    scheduling: m(msg("Scheduling")),
    updates: m(msg("Updates")),
    drafts: m(msg("Drafts")),
    imessage: "iMessage",
    gmail: "Gmail",
    slack: "Slack",
    instagram: "Instagram",
    mass: m(msg({ context: "messages to many people at once" })`Mass sends`),
    reviews: m(msg("Reviews")),
    "pull-requests": m(msg("Pull requests")),
    content: m(msg({ context: "pictures, videos and pages to look over" })`Content`),
  };
}
