import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { forkInboxThreadSource } from "@t3tools/contracts/forkInboxList";

import { type ForkInboxEntry, forkInboxEntryId, forkInboxVersionId } from "./forkInboxList.ts";
import type { ForkInboxSessionState } from "./forkInboxSession.ts";
import type { ForkInboxQuestionItem } from "./forkInboxText.ts";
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

/** What this client did with a thread's questions, as far as its server does not show it yet. */
export function forkThreadAnswers(
  state: Pick<ForkInboxSessionState, "closed" | "errors" | "pending" | "returned">,
  ref: ScopedThreadRef,
  /** The question as the list last read has it. */
  listedOf: (requestId: RuntimeRequestId) => Partial<ForkInboxEntry> | null | undefined,
) {
  const idOf = (requestId: string) => `${forkInboxEntryId({ ...ref, key: requestId })}\n`;
  const versionOf = (request: ThreadPendingUserInput) =>
    forkInboxVersionId(forkThreadEntry(ref, request, listedOf(request.requestId)));
  return {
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
