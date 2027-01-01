import type { ForkInboxGroupBy } from "./forkInboxFilter.ts";
import type { ForkInboxView } from "./forkInboxAtoms.ts";
import { type ForkInboxBriefingEntry, forkInboxBriefingId } from "./forkInboxBriefings.ts";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxGroup,
  forkInboxLines,
  type ForkInboxUpdateEntry,
} from "./forkInboxList.ts";
import { type ForkInboxPhoneLine, forkInboxUnreachedLine } from "./forkInboxPhone.ts";
import { forkInboxStream, type ForkInboxStreamLine } from "./forkInboxStream.ts";
import {
  type ForkInboxPlaced,
  forkInboxUpdateItem,
  forkInboxUpdateTalkId,
} from "./forkInboxUpdates.ts";

/** Fork: the phone's Inbox as one list of requests and updates, and the order its pages turn in. */

/** What folds away at the end of the list. Reports, snoozed and others are under More. */
export type ForkInboxFoot =
  | "quiet"
  | "allQuiet"
  | "deprioritized"
  | "agents"
  | "more"
  | "reports"
  | "snoozed"
  | "others"
  | "history";

export type ForkInboxPhoneRow =
  | ForkInboxStreamLine<ForkInboxEntry>
  | Extract<ForkInboxPhoneLine, { readonly type: "machine" | "more" }>
  | { readonly type: "report"; readonly id: string; readonly briefing: ForkInboxBriefingEntry }
  | {
      readonly type: "foot";
      readonly id: ForkInboxFoot;
      readonly count?: number | undefined;
      readonly open: boolean;
      /** The list ends above it. */
      readonly first?: true | undefined;
      /** It is under More. */
      readonly nested?: true | undefined;
    };

/** Bots can send more than anyone scrolls through at once. */
const QUIET_SHOWN = 40;

const updateRow = (update: ForkInboxUpdateEntry): ForkInboxPhoneRow => ({
  type: "update",
  id: forkInboxUpdateTalkId(update),
  update,
});
const entryRow = (entry: ForkInboxEntry): ForkInboxPhoneRow => ({
  type: "entry",
  id: forkInboxEntryId(entry),
  entry,
});
const reportRow = (briefing: ForkInboxBriefingEntry): ForkInboxPhoneRow => ({
  type: "report",
  id: forkInboxBriefingId(briefing),
  briefing,
});

/** The open requests under their headings, as the user arranged them. */
export interface ForkInboxArrangement {
  readonly groups: readonly ForkInboxGroup<ForkInboxEntry>[];
  /** What the headings are, which also says where updates go. */
  readonly group: ForkInboxGroupBy;
  /** One bot's many requests fold. Not where the user narrowed or ordered the list. */
  readonly fold: boolean;
}

/**
 * Every row of the list. `placed` is made of what the search leaves, and a search opens what it
 * finds, since a count says nothing of a match.
 */
export function forkInboxPhoneRows(
  inbox: ForkInboxView,
  options: {
    readonly arranged: ForkInboxArrangement;
    readonly reports: readonly ForkInboxBriefingEntry[];
    readonly placed: ForkInboxPlaced;
    readonly searching: boolean;
    readonly unfolded: ReadonlySet<string>;
    readonly open: ReadonlySet<ForkInboxFoot>;
  },
): readonly ForkInboxPhoneRow[] {
  const { arranged, placed, searching, reports } = options;
  const requests = forkInboxLines(arranged.groups, {
    nowMs: inbox.nowMs,
    unfolded: options.unfolded,
    fold: arranged.fold,
  });
  const foot = (
    id: ForkInboxFoot,
    count: number | undefined,
    rows: () => readonly ForkInboxPhoneRow[],
    nested?: true,
  ): readonly ForkInboxPhoneRow[] => {
    if (count === 0) return [];
    const open = options.open.has(id);
    return [{ type: "foot", id, count, open, nested }, ...(open ? rows() : [])];
  };
  const quiet = placed.quiet.map(updateRow);
  const deprioritizedEntries = [
    ...inbox.deprioritized.open,
    ...inbox.deprioritized.bots,
    ...inbox.deprioritized.waiting,
  ];
  const deprioritizedCount =
    deprioritizedEntries.length +
    inbox.deprioritized.updates.length +
    inbox.deprioritized.briefings.length;
  const end: readonly ForkInboxPhoneRow[] = searching
    ? [...quiet, ...reports.map(reportRow)]
    : [
        ...foot("quiet", quiet.length, () => {
          const rest = quiet.length - QUIET_SHOWN;
          return [
            ...quiet.slice(0, options.open.has("allQuiet") ? undefined : QUIET_SHOWN),
            ...foot("allQuiet", Math.max(0, rest), () => []),
          ];
        }),
        ...foot("deprioritized", deprioritizedCount, () => [
          ...deprioritizedEntries.map(entryRow),
          ...inbox.deprioritized.updates.map(updateRow),
          ...inbox.deprioritized.briefings.map(reportRow),
        ]),
        ...foot("agents", placed.waiting.length + inbox.bots.length, () => [
          ...placed.waiting.map(updateRow),
          ...inbox.bots.map(entryRow),
        ]),
        ...foot("more", undefined, () => [
          ...foot("reports", reports.length, () => reports.map(reportRow), true),
          ...foot("snoozed", inbox.snoozed.length, () => inbox.snoozed.map(entryRow), true),
          ...foot("others", inbox.waiting.length, () => inbox.waiting.map(entryRow), true),
          ...foot("history", undefined, () => [], true),
        ]),
      ];
  return [
    ...forkInboxUnreachedLine(inbox.reach.unreached),
    ...forkInboxStream(requests, placed, { group: arranged.group }),
    ...(inbox.more > 0 ? [{ type: "more" as const, id: "more", count: inbox.more }] : []),
    ...end.map((row, index) =>
      index === 0 && row.type === "foot" ? { ...row, first: true as const } : row,
    ),
  ];
}

/** A page the phone can turn to. */
export interface ForkInboxPage {
  readonly id: string;
  readonly report?: true | undefined;
  /** What to read before it is on screen. A report loads its own page. */
  readonly item?: ForkInboxEntry | ReturnType<typeof forkInboxUpdateItem> | undefined;
}
/** Where a page last was, for once it has left the list. */
export interface ForkInboxPagePlace {
  readonly order: number;
  readonly at: number;
}

/**
 * The pages before and after one, for arrows, swipes and what opens once it is dealt with: the list
 * as it reads, with the reports after it. A quiet update leads to the next quiet one.
 */
export function forkInboxPagesAround(
  inbox: Pick<ForkInboxView, "briefings" | "nowMs">,
  placed: ForkInboxPlaced,
  arranged: ForkInboxArrangement,
  id: string,
  was: ForkInboxPagePlace = { order: 0, at: 0 },
): {
  readonly place: ForkInboxPagePlace;
  readonly previous: ForkInboxPage | undefined;
  readonly next: ForkInboxPage | undefined;
} {
  const page = (update: ForkInboxUpdateEntry): ForkInboxPage => ({
    id: forkInboxUpdateTalkId(update),
    item: forkInboxUpdateItem(update),
  });
  const requests = forkInboxLines(arranged.groups, {
    nowMs: inbox.nowMs,
    unfolded: new Set(),
    fold: false,
  });
  const orders: readonly (readonly ForkInboxPage[])[] = [
    [
      ...forkInboxStream(requests, placed, { group: arranged.group }).flatMap(
        (line): readonly ForkInboxPage[] =>
          line.type === "entry"
            ? [{ id: line.id, item: line.entry }]
            : line.type === "update"
              ? [page(line.update)]
              : [],
      ),
      ...inbox.briefings.map((briefing) => ({
        id: forkInboxBriefingId(briefing),
        report: true as const,
      })),
    ],
    placed.quiet.map(page),
  ];
  const found = orders
    .map((pages, order) => ({ order, at: pages.findIndex((other) => other.id === id) }))
    .find(({ at }) => at >= 0);
  const { order, at } = found ?? was;
  const pages = orders[order]!;
  // Once it has left, the one below it has its place.
  return { place: { order, at }, previous: pages[at - 1], next: pages[found ? at + 1 : at] };
}
