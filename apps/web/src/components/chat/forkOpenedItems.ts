import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { create } from "zustand";
import type { PendingUserInput } from "../../session-logic";
import { inboxThreadRef, readForkInboxItem } from "../../state/forkInbox";

/** Fork: a bot's reported items that were read for its thread, which has never shown them. */
export interface ForkReadItem {
  readonly item: Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
  readonly request: PendingUserInput;
  /** When the user opened it here, which puts it in the chat. Null while it is only read ahead. */
  readonly openedAt: string | null;
}

export const NO_READ_ITEMS: readonly ForkReadItem[] = [];

export const useForkReadItems = create<Readonly<Record<string, readonly ForkReadItem[]>>>(
  () => ({}),
);

/** Still only in its bot's report, where the thread has no request for it. */
export const isReportedQuestion = (entry: ForkInboxEntry) =>
  entry.reported === true && entry.type === "question";

const changeItems = (
  entry: ForkInboxEntry,
  change: (items: readonly ForkReadItem[]) => readonly ForkReadItem[],
) => {
  const thread = scopedThreadKey(inboxThreadRef(entry));
  useForkReadItems.setState((all) => ({ [thread]: change(all[thread] ?? NO_READ_ITEMS) }));
};

/** Reads one, unless it was read before. False when it could not be. */
export async function readReportedItem(entry: ForkInboxEntry): Promise<boolean> {
  const thread = scopedThreadKey(inboxThreadRef(entry));
  const isRead = () =>
    useForkReadItems.getState()[thread]?.some(({ item }) => item.requestId === entry.key) === true;
  if (isRead()) return true;
  const item = (await readForkInboxItem(entry))?.item;
  if (isRead()) return true;
  if (item?.type !== "user_input_request" || item.requestId !== entry.key) return false;
  const request: PendingUserInput = {
    requestId: item.requestId,
    createdAt: entry.createdAt,
    questions: item.questions.map((question) => ({
      ...question,
      multiSelect: question.multiSelect ?? false,
    })),
    responseMode: "message",
    responseCapability: "message",
    dismissible: true,
  };
  changeItems(entry, (items) => [...items, { item, request, openedAt: null }]);
  return true;
}

/** Puts one that was read in the chat, at the bottom. */
export const drawReportedItem = (entry: ForkInboxEntry) =>
  changeItems(entry, (items) =>
    items.some(({ item, openedAt }) => item.requestId === entry.key && openedAt === null)
      ? items.map((one) =>
          one.item.requestId === entry.key ? { ...one, openedAt: new Date().toISOString() } : one,
        )
      : items,
  );
