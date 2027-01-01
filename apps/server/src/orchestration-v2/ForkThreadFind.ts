import { forkInboxHistory, isAnsweredOnCard } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

/**
 * Fork: a decision as thread find reads it, or undefined for an ordinary question. It has what the row
 * shows, in its order, since a match is named by its number there. Then the rest of it. An open one
 * that the composer shows is not in the chat, so there is nothing to find.
 */
export const forkInboxDocument = Effect.fnUntraced(function* <Document, E, R>(
  { item, payload }: { readonly item: OrchestrationV2TurnItem; readonly payload: string },
  document: Document,
  parse: (
    item: OrchestrationV2TurnItem,
    context: string,
  ) => Effect.Effect<ReadonlyArray<string>, E, R>,
) {
  const inbox = forkInboxHistory(item);
  if (inbox === undefined || item.type !== "user_input_request") return undefined;
  const question = item.questions[0]!;
  const isOpen = item.status === "waiting";
  if (isOpen && !isAnsweredOnCard(question))
    return { ...document, segments: [], sourceLength: payload.length };
  const context = yield* parse(item, inbox.context);
  const title = question.forkFacts?.title ?? inbox.topic ?? question.question;
  const asked = question.question === title ? "" : question.question;
  return {
    ...document,
    segments: [
      title,
      ...(isOpen ? [...context, asked] : [asked, ...context]),
      inbox.reason ?? "",
      inbox.answer,
      question.header === title ? "" : question.header,
      ...inbox.options,
    ],
    sourceLength: payload.length,
  };
});

/**
 * Fork: an answered decision is a line where its answer arrived, so it takes the place of the answer's
 * own message, which the chat does not show. Without that message it stays where it was asked.
 */
export function forkPlaceAnswered<
  Found extends { readonly entryId: string; readonly position: number },
>(found: Found[], payloads: readonly { readonly entryId: string; readonly position: number }[]) {
  const shown = new Set(found.map(({ entryId }) => entryId));
  const arrived = new Map(
    payloads.flatMap(({ entryId, position }) =>
      entryId.startsWith("async-answer:fork:inbox:") && !shown.has(entryId)
        ? [["item:" + entryId.slice("async-answer:".length), position] as const]
        : [],
    ),
  );
  for (const [index, row] of found.entries()) {
    const position = arrived.get(row.entryId);
    if (position !== undefined) found[index] = { ...row, position };
  }
}
