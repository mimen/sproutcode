import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ForkShownRequest } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";

import type { ForkInboxTalkItem } from "./forkInboxExchange.ts";
import type { ForkInboxEntry } from "./forkInboxList.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

/**
 * Fork: requests of other threads that a thread shows as well. Nothing of them is stored in that
 * thread: what they say is read from the Inbox, and everything done to them names their own thread.
 */

/** An entry as the thread that shows it has it. Its own ids still name the thread that asked. */
export type ForkShownEntry = ForkInboxEntry & { readonly answeredIn: ThreadId };

export interface ForkShown {
  readonly ref: ForkShownRequest;
  /** Its line in the Inbox. Null once it is over. */
  readonly entry: ForkShownEntry | null;
  /** Null until it is read. */
  readonly item: ForkInboxTalkItem | null;
  /** What the composer answers, open or not. */
  readonly request: ThreadPendingUserInput | null;
}

/** Whether another thread can show it. A password or a sign-in stays in the thread that asked. */
export const canShowForkInboxEntry = (entry: ForkInboxEntry) =>
  (entry.type === "question" || entry.type === "draft") && entry.category !== "access";

const isNamed = (entry: ForkInboxEntry, ref: ForkShownRequest) =>
  entry.threadId === ref.threadId &&
  (entry.key === ref.requestId ||
    entry.talk?.id === ref.requestId ||
    (ref.itemId !== undefined && entry.itemId === ref.itemId));

/** The line each one has now, also when its agent wrote it anew under another key. */
export const forkShownEntries = (
  here: ScopedThreadRef,
  refs: readonly ForkShownRequest[],
  entries: readonly ForkInboxEntry[],
) =>
  refs.map((ref): ForkShownEntry | null => {
    const entry = entries.find(
      (one) => one.environmentId === here.environmentId && isNamed(one, ref),
    );
    return entry ? { ...entry, answeredIn: here.threadId } : null;
  });

/** A turn item as a request, the same object for the same item. */
const requests = new WeakMap<ForkInboxTalkItem, ThreadPendingUserInput>();
export function forkItemRequest(item: ForkInboxTalkItem, askedAt: string): ThreadPendingUserInput {
  const known = requests.get(item);
  if (known) return known;
  const request = {
    requestId: item.type === "comma_draft" ? (item.id as never) : item.requestId,
    createdAt: askedAt,
    questions:
      item.type === "comma_draft"
        ? [
            // Its agent has to know something before the message can go out.
            item.forkQuestion
              ? {
                  ...item.forkQuestion,
                  forkSignInInstanceId: undefined,
                  multiSelect: item.forkQuestion.multiSelect ?? false,
                }
              : {
                  id: item.id,
                  header: item.recipientName,
                  question: item.forkTitle ?? item.subject ?? item.text,
                  options: [],
                  multiSelect: false,
                },
          ]
        : item.questions.map((question) => ({
            ...question,
            multiSelect: question.multiSelect ?? false,
          })),
    responseMode: "message",
    responseCapability: "message",
    // A draft is discarded with the button beside Send, where it has one.
    dismissible: item.type !== "comma_draft" || item.forkQuestion !== undefined,
  } satisfies ThreadPendingUserInput;
  requests.set(item, request);
  return request;
}

export const forkShown = (
  refs: readonly ForkShownRequest[],
  entries: readonly (ForkShownEntry | null)[],
  items: readonly (OrchestrationV2TurnItem | null)[],
  /** The line of a draft that took the place of the one shown, by its own id. */
  entryOf: (ref: ForkShownRequest, key: string) => ForkShownEntry | null,
): readonly ForkShown[] => {
  const shown = refs.map((ref, index): ForkShown => {
    const found = items[index];
    const item =
      found?.type === "user_input_request" || found?.type === "comma_draft" ? found : null;
    const entry = entries[index] ?? (item?.type === "comma_draft" ? entryOf(ref, item.id) : null);
    return {
      ref,
      entry,
      item,
      request: item && forkItemRequest(item, entry?.createdAt ?? ref.at),
    };
  });
  // A draft and the one that took its place can both have been shown.
  return shown.filter(
    ({ item }, index) =>
      !item || !shown.slice(index + 1).some((later) => later.item?.id === item.id),
  );
};

export const isForkShownOpen = ({ item }: Pick<ForkShown, "item">) =>
  item?.type === "comma_draft"
    ? item.draftStatus === "open" && item.forkSettledAs === undefined
    : item?.status === "waiting";

/** Whether the user dealt with it in this thread, which leaves a line there. */
export const isForkAnsweredHere = (
  { item }: Pick<ForkShown, "item">,
  here: Pick<ScopedThreadRef, "threadId">,
) =>
  item?.forkAnsweredIn === here.threadId &&
  (item.type === "comma_draft"
    ? item.draftStatus === "sent" || item.forkSettledAs !== undefined
    : item.status === "completed");

/** Changes when what was read of them can be out of date, and whether one is still on its way. */
export const forkShownStage = (shown: readonly ForkShown[]) => ({
  key: JSON.stringify(
    shown.map(({ ref, entry }) => [
      ref.requestId,
      entry && [entry.key, entry.version, entry.talk, entry.snoozedUntil],
    ]),
  ),
  waits: shown.some(
    ({ entry, item }) =>
      entry?.talk?.waitingSince !== undefined ||
      (item?.type === "comma_draft" &&
        item.draftStatus === "sent" &&
        item.draftDelivery?.state === "sending"),
  ),
});
