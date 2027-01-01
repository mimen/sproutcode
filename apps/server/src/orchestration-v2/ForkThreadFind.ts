import {
  forkInboxDecisions,
  forkInboxHistory,
  forkReplacedId,
  isAnsweredOnCard,
} from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

type Parse<E, R> = (
  item: OrchestrationV2TurnItem,
  context: string,
) => Effect.Effect<ReadonlyArray<string>, E, R>;

interface Row {
  readonly item: OrchestrationV2TurnItem;
  readonly payload: string;
}

/** What a row shows, in its order, since a match is named by its number there. Then the rest of it. */
const passage = (
  question: OrchestrationV2UserInputQuestion,
  title: string,
  shown: readonly string[],
  isOpen = false,
) => [
  title,
  ...(isOpen ? shown : []),
  question.question === title ? "" : question.question,
  ...(isOpen ? [] : shown),
  question.header === title ? "" : question.header,
  ...question.options.map(({ label, description }) => label + " · " + description),
];

const isPassage = (item: OrchestrationV2TurnItem) =>
  item.type === "user_input_request" && (item.status === "waiting" || Boolean(item.questionAnswer));

/**
 * Fork: a decision as thread find reads it, or undefined for an ordinary question. An open one that
 * the composer shows is not in the chat, so there is nothing to find.
 */
export const forkInboxDocument = Effect.fnUntraced(function* <Document, E, R>(
  { item, payload }: Row,
  document: Document,
  parse: Parse<E, R>,
) {
  const inbox = forkInboxHistory(item);
  if (inbox === undefined || item.type !== "user_input_request") return undefined;
  const question = item.questions[0]!;
  const isOpen = item.status === "waiting";
  if (isOpen && !isAnsweredOnCard(question))
    return { ...document, segments: [], sourceLength: payload.length };
  const context = yield* parse(item, inbox.context);
  return {
    ...document,
    segments: isPassage(item)
      ? passage(
          question,
          question.forkFacts?.title ?? inbox.topic ?? inbox.question,
          [...context, inbox.answer, inbox.work?.summary ?? ""],
          isOpen,
        )
      : [
          inbox.question,
          inbox.answer,
          inbox.reason ?? "",
          inbox.work?.summary ?? "",
          ...inbox.revisions.flatMap((revision) => revision.lines),
          inbox.topic ?? inbox.detailTitle ?? "",
          ...context,
          ...inbox.options,
        ],
    sourceLength: payload.length,
  };
});

/** Fork: the decisions a later one replaced, each on the row of its own that the chat gives it. */
export const forkReplacedDocuments = Effect.fnUntraced(function* <
  Payload extends { readonly type: string },
  Document extends { readonly position: number },
  E,
  R,
>(
  payloads: readonly Payload[],
  decode: (row: Payload) => Effect.Effect<Payload & Row, E, R>,
  documentFor: (row: Payload & Row, count: number) => Document,
  parse: Parse<E, R>,
) {
  const documents = [];
  for (const payload of payloads) {
    if (payload.type !== "user_input_request") continue;
    const row = yield* decode(payload);
    if (row.item.type !== "user_input_request" || !isPassage(row.item)) continue;
    const replaced = forkInboxDecisions(row.item).slice(0, -1);
    const document = documentFor(row, 0);
    for (const [index, { question }] of replaced.entries()) {
      const context = question.forkContext ?? "";
      documents.push({
        ...document,
        // Between the row before and the request itself.
        position: document.position - 1 + (index + 1) / (replaced.length + 1),
        entryId: forkReplacedId(row.item.id, question),
        segments: passage(
          question,
          question.forkFacts?.title ?? question.question,
          yield* parse(row.item, context),
        ),
        sourceLength: context.length,
      });
    }
  }
  return documents;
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
