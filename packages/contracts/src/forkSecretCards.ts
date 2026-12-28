import * as Schema from "effect/Schema";

import {
  CommandId,
  IsoDateTime,
  PositiveInt,
  RuntimeRequestId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "./baseSchemas.ts";

/** What a secure card that stays open adds to the turn item. */
export const ForkSecretCardFields = {
  /**
   * Marks a card that outlives its run and counts its versions. One without it belongs to a server
   * whose agent waits inside the tool call, and closes with that run.
   */
  forkRevision: Schema.optional(PositiveInt),
  forkSnoozedUntil: Schema.optional(IsoDateTime),
};

/** What an answer to a secure card adds. An older client leaves it out and answers what is open. */
export const ForkSecretAnswerFields = { forkRevision: Schema.optional(PositiveInt) };

const SECRET_CARD = "turn-item:secret-request:";
export const isForkSecretCardId = (requestId: string) => requestId.startsWith(SECRET_CARD);
export const forkSecretCardId = (digest: string) => TurnItemId.make(`${SECRET_CARD}${digest}`);

/** The message that brings a card's answer to its agent. The card stands for it in the thread. */
const ANSWER = "async-answer:fork:inbox:secret:";
export const forkSecretAnswerMessageId = (turnItemId: string) => `${ANSWER}${turnItemId}`;
export const isForkSecretAnswer = (messageId: string) => messageId.startsWith(ANSWER);

/** That message's id and the run that asked, for timelines that hide it behind an answered card. */
export const forkSecretAnswerOrigin = (item: {
  readonly id: string;
  readonly forkRevision?: number | undefined;
  readonly secretStatus: string;
}) =>
  item.forkRevision !== undefined &&
  (item.secretStatus === "saved" || item.secretStatus === "declined")
    ? forkSecretAnswerMessageId(item.id)
    : undefined;

/** Two asks are for the same thing when their titles match, however they are spaced or cased. */
export const forkSecretCardTopic = (label: string) =>
  label.trim().replace(/\s+/g, " ").toLowerCase();

const Ask = Schema.Struct({
  label: TrimmedNonEmptyString,
  reason: Schema.String,
  url: Schema.optional(Schema.String),
  placeholder: Schema.optional(Schema.String),
  delivery: Schema.optional(Schema.Literal("file")),
  fields: Schema.optional(
    Schema.Array(
      Schema.Struct({
        name: TrimmedNonEmptyString,
        label: TrimmedNonEmptyString,
        placeholder: Schema.optional(Schema.String),
        secret: Schema.optional(Schema.Boolean),
        optional: Schema.optional(Schema.Boolean),
      }),
    ),
  ),
});
export type ForkSecretCardAsk = typeof Ask.Type;

/** Internal, so no client can close a card as saved without its value being stored. */
export const ForkSecretCardCommand = Schema.Struct({
  type: Schema.Literal("fork.secret-card.record"),
  commandId: CommandId,
  threadId: ThreadId,
  turnItemId: TurnItemId,
  change: Schema.Union([
    Schema.Struct({ type: Schema.Literal("ask"), session: TrimmedNonEmptyString, card: Ask }),
    Schema.Struct({
      type: Schema.Literal("withdraw"),
      session: TrimmedNonEmptyString,
      revision: PositiveInt,
    }),
    Schema.Struct({
      type: Schema.Literal("answer"),
      revision: PositiveInt,
      secretStatus: Schema.Literals(["saved", "declined"]),
      /** What the agent reads: a one-use ref or a file path, never a value. */
      wake: TrimmedNonEmptyString,
    }),
  ]),
});
export type ForkSecretCardCommand = typeof ForkSecretCardCommand.Type;

/** What `request_secret` returns for a card. The answer itself comes later, as a message. */
export const ForkSecretCardAsked = Schema.Struct({
  status: Schema.Literals(["pending", "answered"]),
  requestId: RuntimeRequestId,
  note: Schema.String,
});

export const FORK_SECRET_CARD_PENDING_NOTE =
  "The card is open and stays open. Do other work, then end your turn. The answer arrives as a message that starts with [Secret saved or [Secret declined. Never poll or ask in chat.";

interface NotedCard {
  readonly id: string;
  readonly label: string;
  readonly delivery?: "file" | undefined;
}
const head = (outcome: string, card: NotedCard) =>
  `[Secret ${outcome} · ${card.label.trim().replace(/\s+/g, " ")} · ${card.id}]`;

/** What the agent reads once its card is filled. `handed` names each ref or file by its field. */
export function forkSecretSavedNote(
  card: NotedCard,
  handed: ReadonlyArray<readonly [string | undefined, string]>,
) {
  if (card.delivery !== "file")
    return `${head("saved", card)}\nsecretRef: ${handed[0]?.[1]}\nOne use, within 24 hours. Pass it to the T3 tool that needs it. You never see the value.`;
  const files = handed.map(([name, file]) => `${name ?? "file"}: ${file}`);
  return `${head("saved", card)}\n${files.join("\n")}\nRead it only inside commands and never print it. Deleted after 24 hours.`;
}

export const forkSecretDeclinedNote = (card: NotedCard) =>
  `${head("declined", card)}\nThe user declined. Don't ask for it in chat or another way; say what's blocked and go on without it.`;
