import * as Schema from "effect/Schema";

import {
  ACCESS_SAVE_IN,
  ACCESS_USE_ONCE,
  ForkAccessCard,
  type ForkAccessAct,
  ForkAccessAsk,
  ForkAccessChoices,
} from "./forkAccessCard.ts";
import {
  CommandId,
  IsoDateTime,
  PositiveInt,
  RuntimeRequestId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "./baseSchemas.ts";
import { ForkSnoozeNews } from "./forkSnoozeNews.ts";

/** What a secure card that stays open adds to the turn item. */
export const ForkSecretCardFields = {
  /**
   * Marks a card that outlives its run and counts its versions. One without it belongs to a server
   * whose agent waits inside the tool call, and closes with that run.
   */
  forkRevision: Schema.optional(PositiveInt),
  forkSnoozedUntil: Schema.optional(IsoDateTime),
  forkSnoozeNews: ForkSnoozeNews,
  /** How the card looks and where it stands. It stays open until its agent closes it. */
  forkAccess: Schema.optional(ForkAccessCard),
};

/** What an answer to a secure card adds. An older client leaves it out and answers what is open. */
export const ForkSecretAnswerFields = {
  forkRevision: Schema.optional(PositiveInt),
  forkChoices: Schema.optional(ForkAccessChoices),
};

const SECRET_CARD = "turn-item:secret-request:";
export const isForkSecretCardId = (requestId: string) => requestId.startsWith(SECRET_CARD);
export const forkSecretCardId = (digest: string) => TurnItemId.make(`${SECRET_CARD}${digest}`);

/** The message that brings a card's answer to its agent. The card stands for it in the thread. */
const ANSWER = "async-answer:fork:inbox:secret:";
/** A card that stays open can be answered once per version. */
export const forkSecretAnswerMessageId = (turnItemId: string, revision?: number) =>
  `${ANSWER}${turnItemId}${revision === undefined ? "" : `:${revision}`}`;
export const isForkSecretAnswer = (messageId: string) => messageId.startsWith(ANSWER);

/** That message's id, for timelines to hide it. Its card may be on a page that is not loaded. */
export const forkSecretAnswerIn = (item: { readonly type: string; readonly messageId?: unknown }) =>
  item.type === "user_message" &&
  typeof item.messageId === "string" &&
  isForkSecretAnswer(item.messageId)
    ? item.messageId
    : undefined;

const ACCOUNT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i;

/**
 * Two asks are for the same thing when their titles match, however they are spaced or cased. The
 * line under a title gets reworded, but an account or site in it can be another sign-in.
 */
export const forkSecretCardTopic = (label: string, line = "") =>
  `${label}\n${ACCOUNT.exec(line)?.[0] ?? ""}`.trim().replace(/\s+/g, " ").toLowerCase();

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
  /** Absent in asks recorded before cards could stay open past an answer. */
  access: Schema.optional(ForkAccessAsk),
});
export type ForkSecretCardAsk = typeof Ask.Type;

/** Internal, so no client can close a card as saved without its value being stored. */
export const ForkSecretCardCommand = Schema.Struct({
  type: Schema.Literal("fork.secret-card.record"),
  commandId: CommandId,
  threadId: ThreadId,
  turnItemId: TurnItemId,
  change: Schema.Union([
    Schema.Struct({
      type: Schema.Literal("ask"),
      session: TrimmedNonEmptyString,
      card: Ask,
      /** Changes the open card `turnItemId` and never opens another. */
      change: Schema.optional(Schema.Boolean),
    }),
    Schema.Struct({
      type: Schema.Literal("withdraw"),
      session: TrimmedNonEmptyString,
      revision: PositiveInt,
      /** The agent got what it asked for, in its words. */
      done: Schema.optional(TrimmedNonEmptyString),
    }),
    /** The agent's turn ended, so a card that still waits for it can be used again. */
    Schema.Struct({ type: Schema.Literal("release") }),
    /** The user wants to give a value again that was never confirmed. */
    Schema.Struct({ type: Schema.Literal("reopen"), revision: PositiveInt }),
    Schema.Struct({
      type: Schema.Literal("answer"),
      revision: PositiveInt,
      secretStatus: Schema.Literals(["saved", "declined"]),
      /** What the agent reads: a one-use ref or a file path, never a value. */
      wake: TrimmedNonEmptyString,
      choices: Schema.optional(Schema.Array(Schema.Tuple([Schema.String, Schema.String]))),
      vault: Schema.optional(Schema.Boolean),
      /** The answer carried a value, not only a press. */
      handed: Schema.optional(Schema.Boolean),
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
  "The card is open and stays open. Do other work, then end your turn. The answer arrives as a message that starts with [Secret saved, [Access pressed or [Secret declined. Never poll or ask in chat.";

interface NotedCard {
  readonly id: string;
  readonly label: string;
  readonly delivery?: "file" | undefined;
  readonly forkRevision?: number | undefined;
  readonly forkAccess?: ForkAccessCard | undefined;
}
type Choices = ReadonlyArray<readonly [string, string]>;
const head = (outcome: string, card: NotedCard) =>
  `[${outcome} · ${card.label.trim().replace(/\s+/g, " ")} · ${card.id}]`;

const picked = (choices: Choices) =>
  choices.map(([label, choice]) =>
    label !== ACCESS_SAVE_IN
      ? `${label}: ${choice}`
      : choice === ACCESS_USE_ONCE
        ? "Save in: nowhere, use it once"
        : `Save in: ${choice}. Save it there yourself. If that fails, say so and save it nowhere else.`,
  );

/** The card shows that the agent is at work, so the agent has to say how it went. */
const next = (card: NotedCard, handed: boolean) =>
  `The card is still open and shows you are working on it. Act now. When it worked, close it: t3_update_request with this requestId, revision ${(card.forkRevision ?? 1) + 1} and settledAs, in a few words. Otherwise request_secret with this requestId and card.error, or the next step. ${handed ? 'If you end your turn first, the user reads "Sent, not confirmed". You can still close or change it later.' : "If you end your turn first, the user can press again."}`;

/** What the agent reads once its card is filled. `handed` names each ref or file by its field. */
export function forkSecretSavedNote(
  card: NotedCard,
  handed: ReadonlyArray<readonly [string | undefined, string]>,
  choices: Choices = [],
) {
  const files = handed.map(([name, file]) => `${name ?? "file"}: ${file}`);
  return [
    head("Secret saved", card),
    ...(card.delivery === "file"
      ? [...files, "Read it only inside commands and never print it. Deleted after 24 hours."]
      : [
          `secretRef: ${handed[0]?.[1]}`,
          "One use, within 24 hours. Pass it to the T3 tool that needs it. You never see the value.",
        ]),
    ...picked(choices),
    ...(card.forkAccess ? [next(card, true)] : []),
  ].join("\n");
}

type Press = Exclude<ForkAccessAct["act"], "reopen">;
const PRESSED: Record<Press, (button: string) => string> = {
  press: (button) => `The user pressed ${button}. Nothing has started yet: start it now.`,
  vault: () =>
    "The user says it is in 1Password. Look for it. If several items match, offer them as a row with options.",
  again: () => "The last prompt ran out or stopped. The user is ready: ask again now.",
};

/** What the agent reads when the user pressed a button that carries no value. */
export const forkAccessPressedNote = (card: NotedCard, act: Press, choices: Choices) =>
  [
    head("Access pressed", card),
    PRESSED[act](card.forkAccess?.button ?? "Open"),
    ...picked(choices),
    next(card, false),
  ].join("\n");

export const forkSecretDeclinedNote = (card: NotedCard) =>
  `${head("Secret declined", card)}\nThe user declined. Don't ask for it in chat or another way; say what's blocked and go on without it.`;
