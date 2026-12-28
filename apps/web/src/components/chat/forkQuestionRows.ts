import { isForkQuestionItem } from "@t3tools/client-runtime/work-log/thread-feed";
import type { UserInputAttachmentAnswerPayload } from "@t3tools/contracts/providerPolicy";
import type { WorkLogEntry } from "../../session-logic";

/** An async question keeps its own row, open or closed. A provider form stays in the composer. */
export function isForkQuestionEntry(entry: WorkLogEntry) {
  if (entry.forkReplaced) return true;
  const item = entry.projectedItem?.item;
  return item !== undefined && isForkQuestionItem(item);
}

/** An answer whose words its card already shows, leaving the files sent with it. */
export function answerFilesOnly(
  answer: UserInputAttachmentAnswerPayload,
): UserInputAttachmentAnswerPayload {
  const ids = [answer.questionTextById ?? {}, answer.answers, answer.attachmentsByQuestionId];
  return {
    ...answer,
    answers: {},
    questionTextById: Object.fromEntries(ids.flatMap(Object.keys).map((id) => [id, ""])),
  };
}

/** A question, the link its answer leaves where it was delivered, and work linked to it. */
export const isForkInboxEntry = (entry: WorkLogEntry) =>
  entry.forkLinkedWork === true ||
  entry.id.startsWith("item:fork:inbox:") ||
  isForkQuestionEntry(entry);
