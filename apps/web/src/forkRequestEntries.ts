import { forkInboxDecisions, forkReplacedId } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import type { ForkReadItem } from "./components/chat/forkOpenedItems";
import type { TimelineEntry } from "./session-logic";

type WorkEntry = Extract<TimelineEntry, { kind: "work" }>;
type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

interface Placed {
  /** What stands where the request was first asked. */
  readonly here: readonly WorkEntry[];
  /** What was asked later, by when. It is part of the turn it was asked in. */
  readonly later: readonly WorkEntry[];
  /** What is over, by when that was. */
  readonly over: readonly WorkEntry[];
}

const placedByEntry = new WeakMap<
  TimelineEntry,
  { readonly pressedAt: string | undefined; readonly placed: Placed | null }
>();
const localByRead = new WeakMap<ForkReadItem, WorkEntry>();

function placeOf(entry: TimelineEntry, pressed: ReadonlyMap<string, string>): Placed | null {
  if (entry.kind !== "work") return null;
  const item = entry.entry.projectedItem?.item;
  if (item?.type !== "user_input_request" || !item.questions[0]?.forkRevision) return null;
  const pressedAt = pressed.get(item.requestId);
  const known = placedByEntry.get(entry);
  if (known && known.pressedAt === pressedAt) return known.placed;
  const placed = place(entry, item, pressedAt);
  placedByEntry.set(entry, { pressedAt, placed });
  return placed;
}

/** An answer held for a connection is over when it arrived, not when it was pressed. */
const SAME_MOMENT_MS = 60_000;

/** When the user or the agent was done with it. Null while it is open. */
function overAt(item: QuestionItem, pressedAt: string | undefined): string | null {
  const closedAt =
    item.status !== "waiting" && item.completedAt ? DateTime.formatIso(item.completedAt) : null;
  if (!closedAt || !pressedAt) return closedAt ?? pressedAt ?? null;
  // The server has it a moment after the press, and the line must not move for that.
  const wait = Date.parse(closedAt) - Date.parse(pressedAt);
  return wait >= 0 && wait < SAME_MOMENT_MS ? pressedAt : closedAt;
}

/**
 * A line of what is over. It is in no turn: a turn would count the time until the user answered as
 * its own, and could fold it away.
 */
const lineAt = (entry: WorkEntry, createdAt: string): WorkEntry => {
  const { attempt: _attempt, ...rest } = entry;
  return { ...rest, createdAt, entry: { ...entry.entry, createdAt, runId: null } };
};

const latest = (a: string, b: string | null | undefined) => (b && b > a ? b : a);

function place(entry: WorkEntry, item: QuestionItem, pressedAt: string | undefined): Placed | null {
  const endedAt = overAt(item, pressedAt);
  // One that was withdrawn or dismissed lists its versions itself.
  const listsItself = item.status !== "waiting" && !item.questionAnswer;
  const decisions = forkInboxDecisions(item).slice(listsItself ? -1 : 0);
  if (!endedAt && decisions.length < 2) return null;
  const here: WorkEntry[] = [];
  const later: WorkEntry[] = [];
  const over: WorkEntry[] = [];
  for (const [index, { question, at }] of decisions.entries()) {
    const next = decisions[index + 1];
    if (next) {
      const id = forkReplacedId(entry.id, question);
      const createdAt = latest(entry.createdAt, next.at);
      over.push({
        id,
        kind: "work",
        createdAt,
        entry: {
          id,
          createdAt,
          runId: null,
          tone: "info",
          label: question.question,
          forkReplaced: question,
        },
      });
      continue;
    }
    const isLater = index > 0 && at !== undefined && at > entry.createdAt;
    const asked = isLater ? { ...entry, createdAt: at } : entry;
    (isLater ? later : here).push(
      endedAt
        ? { ...asked, id: entry.id + ASKED, entry: { ...entry.entry, forkAsked: true } }
        : asked,
    );
    if (endedAt) over.push(lineAt(entry, latest(asked.createdAt, endedAt)));
  }
  return { here, later, over };
}

/** A bot's reported item, which only this device draws until it is answered. */
function localEntry(read: ForkReadItem, createdAt: string): WorkEntry {
  const known = localByRead.get(read);
  if (known?.createdAt === createdAt) return known;
  const { item } = read;
  const projectedItem: OrchestrationV2ProjectedTurnItem = {
    position: 0,
    visibility: "local",
    sourceThreadId: item.threadId,
    sourceItemId: item.id,
    item,
  };
  const entry: WorkEntry = {
    id: item.id,
    kind: "work",
    createdAt,
    entry: {
      id: item.id,
      createdAt,
      tone: "info",
      label: item.questions[0]?.question ?? "",
      projectedItem,
    },
  };
  localByRead.set(read, entry);
  return entry;
}

const runOf = (entry: TimelineEntry | undefined) =>
  entry?.kind === "work"
    ? entry.entry.runId
    : entry?.kind === "message"
      ? entry.message.runId
      : undefined;

const settledIn = new WeakMap<WorkEntry, WorkEntry>();
/** A turn is one stretch of rows with the same run, so what moves into one takes its run. */
function joinTurn(entry: WorkEntry, before: TimelineEntry | undefined): WorkEntry {
  const runId = runOf(before) ?? null;
  const known = settledIn.get(entry);
  if (known && known.entry.runId === runId) return known;
  const { attempt: _attempt, ...rest } = entry;
  const joined: WorkEntry = { ...rest, entry: { ...entry.entry, runId } };
  settledIn.set(entry, joined);
  return joined;
}

const ASKED = ":asked";

/** What replaced a decision was asked at the same moment, and comes under it. */
const isAfter = (line: WorkEntry, entry: TimelineEntry) =>
  line.createdAt > entry.createdAt ||
  (line.createdAt === entry.createdAt &&
    !(line.entry.forkReplaced && line.id.startsWith(`${entry.id.replace(ASKED, "")}:v`)));

const NOTHING_READ: readonly ForkReadItem[] = [];
const placedChats = new WeakMap<
  readonly TimelineEntry[],
  {
    readonly reported: readonly ForkReadItem[];
    readonly pressed: string;
    readonly chat: readonly TimelineEntry[];
  }
>();

/**
 * The chat in the order things happened: a question that is over is a line at the moment it was over,
 * and an open one is where its agent asked it. The same array when nothing moves, and the same one
 * again for the same input, since every row is made anew for another.
 *
 * `pressed` has a line for each request the user dealt with on this device: its id, a tab, and when.
 */
export function placeForkRequests(
  entries: readonly TimelineEntry[],
  reported: readonly ForkReadItem[] = NOTHING_READ,
  pressed = "",
): readonly TimelineEntry[] {
  const known = placedChats.get(entries);
  if (
    known?.pressed === pressed &&
    known.reported.length === reported.length &&
    known.reported.every((read, index) => read === reported[index])
  )
    return known.chat;
  const chat = placeAll(entries, reported, pressed);
  placedChats.set(entries, { reported, pressed, chat });
  return chat;
}

function placeAll(
  entries: readonly TimelineEntry[],
  reported: readonly ForkReadItem[],
  pressed: string,
): readonly TimelineEntry[] {
  const pressedAt = new Map(
    pressed ? pressed.split("\n").map((line) => line.split("\t") as [string, string]) : [],
  );
  const later: WorkEntry[] = [];
  const over: WorkEntry[] = [];
  let next: TimelineEntry[] | null = null;
  for (const [index, entry] of entries.entries()) {
    const placed = placeOf(entry, pressedAt);
    if (placed) {
      next ??= entries.slice(0, index);
      next.push(...placed.here);
      later.push(...placed.later);
      over.push(...placed.over);
    } else next?.push(entry);
  }
  for (const read of reported)
    if (read.openedAt !== null && !entries.some(({ id }) => id === read.item.id)) {
      const at = pressedAt.get(read.item.requestId);
      (at ? over : later).push(localEntry(read, at ?? read.openedAt));
    }
  if (later.length + over.length === 0) return next ?? entries;
  next ??= [...entries];
  const byTime = (a: WorkEntry, b: WorkEntry) => a.createdAt.localeCompare(b.createdAt);
  for (const entry of later.sort(byTime)) {
    const after = next.findLastIndex(({ createdAt }) => createdAt <= entry.createdAt);
    next.splice(after + 1, 0, joinTurn(entry, next[after]));
  }
  // From the end, in one pass, since a long chat can have many of them.
  over.sort(byTime);
  const chat: TimelineEntry[] = [];
  for (const entry of next.toReversed()) {
    while (over.length > 0 && isAfter(over.at(-1)!, entry)) chat.push(over.pop()!);
    chat.push(entry);
  }
  return [...over, ...chat.reverse()];
}
