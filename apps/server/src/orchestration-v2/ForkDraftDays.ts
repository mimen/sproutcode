import type { ForkDraftDays } from "@t3tools/contracts/forkDraftDays";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";

/** Fork: the days of that request with what the user answered on them, or undefined without either. */
export function draftDays(request: OrchestrationV2TurnItem | undefined): ForkDraftDays | undefined {
  // Taken back, and asked again on a request of its own.
  if (request?.type !== "user_input_request" || request.forkReopenedAs) return undefined;
  const [question] = request.questions;
  const isClosed = request.status === "completed";
  // A picked answer leaves a clash open until the bot is done, and the message is part of that.
  const said = request.forkTalk?.messages.at(-1);
  const picked = isClosed || said?.revision === question?.forkRevision ? said?.pick : undefined;
  if (question?.forkClash && picked !== undefined)
    return { clash: { clash: question.forkClash, pick: picked } };
  if (!isClosed) return undefined;
  const { forkOffered: offered } = request;
  if (question?.forkCalendar && offered)
    return { times: { calendar: question.forkCalendar, offered } };
  // Settled by the bot from what was typed, which is kept as the answer but picked nothing.
  if (!question?.forkClash || request.forkSettledAs) return undefined;
  // Words can follow the answer, after an empty line.
  const [pick] = [request.questionAnswer?.answers[question.id]]
    .flat()
    .flatMap((answer) => (typeof answer === "string" ? [answer.split("\n\n")[0]!] : []));
  return pick !== undefined && question.options.some(({ label }) => label === pick)
    ? { clash: { clash: question.forkClash, pick } }
    : undefined;
}
