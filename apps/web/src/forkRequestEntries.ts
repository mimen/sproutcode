import {
  createForkRequestPlaces,
  type ForkReportedRow,
} from "@t3tools/client-runtime/state/fork-request-places";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { ForkReadItem } from "./components/chat/forkOpenedItems";
import type { TimelineEntry } from "./session-logic";

type WorkEntry = Extract<TimelineEntry, { kind: "work" }>;

/** Fork: the web's rows, for the rules every app places its requests by. Only work is ever moved. */
const placeEntries = createForkRequestPlaces<TimelineEntry>({
  itemOf: (entry) => (entry.kind === "work" ? entry.entry.projectedItem?.item : undefined),
  runOf: (entry) =>
    entry.kind === "work"
      ? entry.entry.runId
      : entry.kind === "message"
        ? entry.message.runId
        : undefined,
  moved: (row, createdAt, runId) => {
    // A draft of another thread is a card where it was shown, and stays there.
    if (row.kind !== "work") return row;
    const { attempt: _attempt, ...rest } = row;
    return { ...rest, createdAt, entry: { ...rest.entry, createdAt, runId: runId as RunId } };
  },
  marker: (row, createdAt) => {
    const entry = row as WorkEntry;
    return {
      ...entry,
      id: `${entry.id}:asked`,
      createdAt,
      entry: { ...entry.entry, forkAsked: true },
    };
  },
});

const localByRead = new WeakMap<ForkReadItem, ForkReportedRow<TimelineEntry>>();

/** One that only this device draws: what a bot reported, or a request of another thread. */
function reportedRow(read: ForkReadItem, createdAt: string): ForkReportedRow<TimelineEntry> {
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
  const row: TimelineEntry =
    item.type === "comma_draft"
      ? { id: item.id, kind: "event", createdAt, projectedItem }
      : {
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
  const reported = { requestId: read.request.requestId, row };
  localByRead.set(read, reported);
  return reported;
}

/** The chat in the order things happened, with the bots' items the user opened in it. */
export const placeForkRequests = (
  entries: readonly TimelineEntry[],
  reported: readonly ForkReadItem[] = [],
  pressed = "",
): readonly TimelineEntry[] =>
  placeEntries(
    entries,
    reported.flatMap((read) => (read.openedAt === null ? [] : [reportedRow(read, read.openedAt)])),
    pressed,
  );
