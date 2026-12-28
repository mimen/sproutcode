import { isShortContext } from "@t3tools/client-runtime/state/fork-answering";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";

type Question = Pick<
  OrchestrationV2UserInputQuestion,
  "forkTask" | "forkSignInInstanceId" | "forkCalendar" | "forkFacts" | "forkContext"
>;

/** Its content and its buttons are on a card in the chat. */
export const isAnsweredOnCard = (question: Question) =>
  question.forkTask === true ||
  question.forkSignInInstanceId !== undefined ||
  question.forkCalendar !== undefined;

/** Its context sits beside the question, so the chat has nothing to print while it is open. */
export const skipsChat = (question: Question) =>
  !isAnsweredOnCard(question) &&
  question.forkFacts?.pullRequest === undefined &&
  isShortContext(question.forkContext);
