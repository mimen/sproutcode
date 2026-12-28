import { forkInboxDecisions, forkReplacedId } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { isOnComposerOnly } from "./components/chat/forkRequestPlace";
import type { ForkReadItem } from "./components/chat/forkOpenedItems";
import type { TimelineEntry } from "./session-logic";

type WorkEntry = Extract<TimelineEntry, { kind: "work" }>;
type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

interface Placed {
  /** What stands where the request was first asked. */
  readonly here: readonly WorkEntry[];
  /** What was asked later, by when. */
  readonly later: readonly WorkEntry[];
}

const placedByEntry = new WeakMap<TimelineEntry, Placed | null>();
const localByRead = new WeakMap<ForkReadItem, WorkEntry>();

function placeOf(entry: TimelineEntry): Placed | null {
  if (entry.kind !== "work") return null;
  const item = entry.entry.projectedItem?.item;
  if (item?.type !== "user_input_request" || !item.forkPriorQuestions?.length) return null;
  const known = placedByEntry.get(entry);
  if (known !== undefined) return known;
  const placed = place(entry, item);
  placedByEntry.set(entry, placed);
  return placed;
}

function place(entry: WorkEntry, item: QuestionItem): Placed | null {
  const decisions = forkInboxDecisions(item);
  // One that was withdrawn or dismissed lists its versions itself.
  if (decisions.length < 2 || (item.status !== "waiting" && !item.questionAnswer)) return null;
  const here: WorkEntry[] = [];
  const later: WorkEntry[] = [];
  for (const [index, { question, at }] of decisions.entries()) {
    const isCurrent = index === decisions.length - 1;
    if (isCurrent && isOnComposerOnly(item)) continue;
    const isLater = index > 0 && at !== undefined && at > entry.createdAt;
    const createdAt = isLater ? at : entry.createdAt;
    const id = isCurrent ? entry.id : forkReplacedId(entry.id, question);
    (isLater ? later : here).push(
      isCurrent
        ? { ...entry, createdAt }
        : {
            id,
            kind: "work",
            createdAt,
            entry: {
              id,
              createdAt,
              runId: entry.entry.runId ?? null,
              tone: "info",
              label: question.question,
              forkReplaced: question,
            },
          },
    );
  }
  return { here, later };
}

/** A bot's reported item, which only this device draws until it is answered. */
function localEntry(read: ForkReadItem, createdAt: string): WorkEntry {
  const known = localByRead.get(read);
  if (known) return known;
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

/**
 * The chat with each decision where it was made: a version that another one replaced stays at its old
 * place, and what replaced it is where the agent asked it. The same array when there is none.
 */
export function placeForkRequests(
  entries: readonly TimelineEntry[],
  reported: readonly ForkReadItem[] = [],
): readonly TimelineEntry[] {
  const moving: WorkEntry[] = [];
  let next: TimelineEntry[] | null = null;
  for (const [index, entry] of entries.entries()) {
    const placed = placeOf(entry);
    if (placed) {
      next ??= entries.slice(0, index);
      next.push(...placed.here);
      moving.push(...placed.later);
    } else next?.push(entry);
  }
  for (const read of reported)
    if (
      read.openedAt !== null &&
      !isOnComposerOnly(read.item) &&
      !entries.some(({ id }) => id === read.item.id)
    )
      moving.push(localEntry(read, read.openedAt));
  if (moving.length === 0) return next ?? entries;
  next ??= [...entries];
  for (const entry of moving.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const after = next.findLastIndex(({ createdAt }) => createdAt <= entry.createdAt);
    next.splice(after + 1, 0, joinTurn(entry, next[after]));
  }
  return next;
}
