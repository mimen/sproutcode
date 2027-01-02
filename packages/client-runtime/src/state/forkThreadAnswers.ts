import { secretCardTitle } from "@t3tools/contracts/forkAccessCard";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { forkInboxThreadSource } from "@t3tools/contracts/forkInboxList";

import { type ForkInboxEntry, forkInboxEntryId, forkInboxVersionId } from "./forkInboxList.ts";
import type { ForkInboxSessionState } from "./forkInboxSession.ts";
import type {
  ForkInboxDraftItem,
  ForkInboxQuestionItem,
  ForkInboxSecretItem,
} from "./forkInboxText.ts";
import { forkInboxLabel, type ThreadPendingUserInput } from "./threadRequests.ts";

/** Fork: a thread's own questions as the Inbox's session knows them, the same on every client. */

/** What the server's list calls it, for a request the list does not have yet. */
const categoryOf = (question: ThreadPendingUserInput["questions"][number] | undefined) =>
  question?.forkSignInInstanceId
    ? "access"
    : question?.forkTask
      ? "task"
      : question?.forkFacts?.pullRequest
        ? "code"
        : question?.forkCalendar
          ? "date"
          : "decision";

/** A thread's question as its Inbox entry, whether or not the list has been read yet. */
export function forkThreadEntry(
  { environmentId, threadId }: ScopedThreadRef,
  request: ThreadPendingUserInput,
  listed: Partial<ForkInboxEntry> | null | undefined,
): ForkInboxEntry {
  const [question] = request.questions;
  return {
    type: "question",
    title: question?.forkFacts?.title ?? forkInboxLabel(request) ?? "",
    category: categoryOf(question),
    botId: forkInboxThreadSource(threadId),
    createdAt: request.createdAt,
    ...listed,
    environmentId,
    threadId,
    key: request.requestId,
    // The list can be a version behind. A bot's reported item has none there, only another key.
    version: listed?.reported ? listed.version : String(question?.forkRevision ?? ""),
  };
}

/** A thread's own draft as its Inbox entry, by the version the thread has. */
export const forkThreadDraftEntry = (
  { environmentId, threadId }: ScopedThreadRef,
  item: ForkInboxDraftItem,
  createdAt: string,
  listed: Partial<ForkInboxEntry> | null | undefined,
): ForkInboxEntry => ({
  type: "draft",
  title: item.forkTitle ?? item.subject ?? item.recipientName,
  category: "message",
  via: item.platform,
  botId: forkInboxThreadSource(threadId),
  createdAt,
  ...listed,
  environmentId,
  threadId,
  key: item.id,
  version: String(item.draftUpdatedAt),
});

/** What a thread asks, a question or a draft, as its Inbox entry. */
export const forkThreadRequestEntry = (
  ref: ScopedThreadRef,
  request: ThreadPendingUserInput,
  draft: ForkInboxDraftItem | undefined,
  listed: Partial<ForkInboxEntry> | null | undefined,
) =>
  draft
    ? forkThreadDraftEntry(ref, draft, request.createdAt, listed)
    : forkThreadEntry(ref, request, listed);

/** A secure card as its Inbox entry, whether or not the list has been read yet. */
export const forkThreadSecretEntry = (
  { environmentId, threadId }: ScopedThreadRef,
  item: ForkInboxSecretItem,
  createdAt: string,
  listed: Partial<ForkInboxEntry> | null | undefined,
): ForkInboxEntry => ({
  type: "secret",
  title: secretCardTitle({ ...item.forkAccess, label: item.label, fields: item.fields }),
  category: "access",
  botId: forkInboxThreadSource(threadId),
  createdAt,
  ...listed,
  environmentId,
  threadId,
  key: item.id,
});

/** The question as a turn item. An old one can be open while its page of history is not loaded. */
export const forkThreadQuestionItem = (
  { threadId }: ScopedThreadRef,
  request: ThreadPendingUserInput,
) =>
  ({
    type: "user_input_request",
    threadId,
    requestId: request.requestId,
    responseMode: "message",
    status: "waiting",
    questions: request.questions,
  }) as unknown as ForkInboxQuestionItem;

/**
 * Whether a request is still the version on screen, which is asked right before an answer leaves. A
 * draft's question is on the draft alone, and no request of the thread knows it.
 */
export function isForkRequestCurrent(
  request: ThreadPendingUserInput,
  pending: readonly ThreadPendingUserInput[] | undefined,
  drafts: readonly ForkInboxDraftItem[],
): boolean {
  const question = request.questions[0];
  const draft = drafts.find(({ id }) => String(id) === request.requestId);
  if (draft)
    return (
      draft.draftStatus === "open" &&
      draft.forkSettledAs === undefined &&
      draft.forkQuestion?.forkRevision === question?.forkRevision
    );
  if (!question?.forkRevision) return true;
  const current = pending?.find(({ requestId }) => requestId === request.requestId)?.questions[0];
  return (
    current?.forkRevision === question.forkRevision &&
    current.forkSnoozedUntil === question.forkSnoozedUntil
  );
}

/** From the press until the agent is done. The thread can show it arrived before the list does. */
export function isForkQuestionWithAgent(
  item: Pick<ForkInboxQuestionItem, "forkTalk"> | undefined,
  about: string | null,
  outgoing: ForkInboxSessionState["outgoing"],
): boolean {
  const talk = item?.forkTalk;
  return (
    talk?.waitingSince !== undefined ||
    outgoing.some(
      (message) =>
        message.about === about &&
        (message.phase === "sending" || message.phase === "held") &&
        !talk?.messages.some(({ id }) => id === message.messageId),
    )
  );
}

/** When the user answered or dismissed each request of a thread on this device: its id, a tab, the time. */
export const forkPressedRequests = (
  submitted: ForkInboxSessionState["submitted"],
  ref: ScopedThreadRef,
  open: readonly ThreadPendingUserInput[],
  versionOf: (request: ThreadPendingUserInput) => string,
): string =>
  [...submitted.values()]
    .filter(({ about }) => {
      const request = open.find(({ requestId }) => requestId === about.key);
      return (
        (about.threadId === ref.threadId || about.answeredIn === ref.threadId) &&
        about.environmentId === ref.environmentId &&
        // One that is open again, or in another version, is not over.
        (!request || submitted.has(versionOf(request)))
      );
    })
    .map(({ about, at }) => `${about.key}\t${at}`)
    .join("\n");

/** What this client did with a thread's questions, as far as its server does not show it yet. */
export function forkThreadAnswers(
  state: Pick<ForkInboxSessionState, "closed" | "errors" | "pending" | "returned">,
  ref: ScopedThreadRef,
  /** The question as the list last read has it. */
  listedOf: (requestId: RuntimeRequestId) => Partial<ForkInboxEntry> | null | undefined,
  /** The message draft a request stands for, which has versions of its own. */
  draftOf: (requestId: RuntimeRequestId) => ForkInboxDraftItem | undefined = () => undefined,
) {
  const idOf = (requestId: string) => `${forkInboxEntryId({ ...ref, key: requestId })}\n`;
  const versionOf = (request: ThreadPendingUserInput) =>
    forkInboxVersionId(
      forkThreadRequestEntry(ref, request, draftOf(request.requestId), listedOf(request.requestId)),
    );
  return {
    versionOf,
    /** Answered or dismissed, whichever version it was. */
    isDone: (requestId: string) =>
      [...state.closed].some((closed) => closed.startsWith(idOf(requestId))),
    /** Its machine is out of reach, and the answer leaves when it is back. */
    isHeld: (requestId: string) =>
      state.pending.some(
        ({ closes, held }) => held && closes.some((id) => id.startsWith(idOf(requestId))),
      ),
    /** Why the answer came back. */
    errorOf: (request: ThreadPendingUserInput) => state.errors.get(versionOf(request)) ?? null,
    /** The question an undo brought back, for the composer to answer again. */
    returnedOf: (requests: readonly ThreadPendingUserInput[]): RuntimeRequestId | null =>
      requests.find((request) => versionOf(request) === state.returned)?.requestId ?? null,
  };
}
