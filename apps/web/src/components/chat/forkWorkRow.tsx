import type { userInputRequestQuestions } from "@t3tools/client-runtime/work-log/user-input";
import type { UserInputAttachmentAnswerPayload } from "@t3tools/contracts/providerPolicy";
import type { ComponentType } from "react";

import type { WorkLogEntry } from "../../session-logic";
import { ForkInboxJump } from "./ForkInboxJump";
import { ForkReplacedRow } from "./ForkReplacedRow";
import { ForkRequestRow } from "./ForkRequestRow";
import { answerFilesOnly, isForkQuestionEntry } from "./forkQuestionRows";
import { findRevealRef } from "./markdownFindContext";

/** The row of a question, or of the link its answer leaves. Null for any other work. */
export function forkWorkRow(
  entry: WorkLogEntry,
  AnswerHistory: ComponentType<{
    answer: UserInputAttachmentAnswerPayload;
    questions: ReturnType<typeof userInputRequestQuestions>;
    hidden: boolean;
    revealRef: ReturnType<typeof findRevealRef>;
  }>,
) {
  if (entry.id.startsWith("item:fork:inbox:") && entry.id.endsWith(":delivery"))
    return <ForkInboxJump id={entry.id} topic={entry.label} />;
  if (entry.forkReplaced) return <ForkReplacedRow id={entry.id} question={entry.forkReplaced} />;
  const item = entry.projectedItem?.item;
  if (item?.type !== "user_input_request" || !isForkQuestionEntry(entry)) return null;
  return (
    <ForkRequestRow item={item}>
      {item.questionAnswer && (
        <AnswerHistory
          answer={answerFilesOnly(item.questionAnswer)}
          questions={item.questions}
          hidden={false}
          revealRef={findRevealRef(() => {})}
        />
      )}
    </ForkRequestRow>
  );
}
