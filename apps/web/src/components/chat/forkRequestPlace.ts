import { isShortContext } from "@t3tools/client-runtime/state/fork-answering";
import { normalizeForkEscapedNewlines } from "@t3tools/contracts/forkInboxFacts";
import type {
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";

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
  isShortContext(
    question.forkContext ? normalizeForkEscapedNewlines(question.forkContext) : undefined,
  );

/** An open request whose short context sits beside its question on the composer. */
export const isOnComposerOnly = (item: OrchestrationV2TurnItem) =>
  item.type === "user_input_request" &&
  item.status === "waiting" &&
  item.responseMode === "message" &&
  item.questions.length === 1 &&
  !item.forkTalk?.messages.length &&
  skipsChat(item.questions[0]!);
