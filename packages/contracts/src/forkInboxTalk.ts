import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  MessageId,
  NonNegativeInt,
  PositiveInt,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ChatAttachment } from "./chatAttachment.ts";
import { ForkTimeWindow } from "./forkCalendar.ts";
import { ForkCommaDraftFields } from "./forkCommaDrafts.ts";
import { ForkBotItemId } from "./forkInboxFacts.ts";

/**
 * Fork: where an Inbox item stands with its bot once the user typed about it. Typing never settles an
 * item. The bot settles or rewrites it, and until then the item is with the bot.
 */

/** A message draft exactly as it was on the user's screen, with edits only that device had. */
export const ForkInboxShownDraft = Schema.Struct({
  draftId: ForkCommaDraftFields.draftId,
  draftUpdatedAt: ForkCommaDraftFields.draftUpdatedAt,
  text: Schema.String,
  subject: Schema.optional(Schema.String),
});
export type ForkInboxShownDraft = typeof ForkInboxShownDraft.Type;

export const ForkInboxTalkMessage = Schema.Struct({
  id: TrimmedNonEmptyString,
  /** `user`. Items from before also hold what `bot` and `t3` said. */
  from: TrimmedNonEmptyString,
  text: Schema.String,
  at: IsoDateTime,
  /** The version of the item this was written about. */
  revision: PositiveInt,
  attachments: Schema.optional(Schema.Array(ChatAttachment)),
  /** The answer that was pressed on an invite, by label. Typed words never have one. */
  pick: Schema.optional(Schema.String),
  /** The draft these words were typed under, if it was still the current one when they arrived. */
  draft: Schema.optional(ForkInboxShownDraft),
});
export type ForkInboxTalkMessage = typeof ForkInboxTalkMessage.Type;

/** A message draft as it read before its bot replaced it. */
export const ForkInboxDraftVersion = Schema.Struct({
  draftId: TrimmedNonEmptyString,
  text: Schema.String,
  subject: Schema.optional(Schema.String),
  context: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  at: IsoDateTime,
});
export type ForkInboxDraftVersion = typeof ForkInboxDraftVersion.Type;

export const ForkInboxTalk = Schema.Struct({
  /** The same for the life of the item. A replaced draft is a new card with the same talk. */
  id: TrimmedNonEmptyString,
  /** Only the user's last one, which says what a go-ahead may send. A list, as older apps read it. */
  messages: Schema.Array(ForkInboxTalkMessage),
  /** The user's message the bot has said nothing about yet. */
  awaiting: Schema.optional(MessageId),
  /** The item is with the bot since then, out of the list. */
  waitingSince: Schema.optional(IsoDateTime),
  /** Until the user opens it: `changed`, or `unfinished` when the bot did nothing with it. */
  news: Schema.optional(TrimmedNonEmptyString),
  /** It came back without the bot having dealt with it, and a retry of the run still can. */
  unfinished: Schema.optional(Schema.Literal(true)),
  drafts: Schema.optional(Schema.Array(ForkInboxDraftVersion)),
});
export type ForkInboxTalk = typeof ForkInboxTalk.Type;

/** Once the bot did something with the item. `awaiting` stays until its run is over. */
export function forkInboxHandled(talk: ForkInboxTalk, news: "changed" | null): ForkInboxTalk {
  const { waitingSince: _since, unfinished: _unfinished, news: before, ...rest } = talk;
  // Only what the user asked for comes back as news. A bot tidying its own item stays quiet.
  const fresh = talk.awaiting ? news : before;
  return { ...rest, ...(fresh ? { news: fresh } : {}) };
}

/** What any item that can be talked about carries. */
export const ForkInboxTalkFields = {
  forkTalk: Schema.optional(ForkInboxTalk),
  /** How its bot understood the words that settled it, in one sentence. */
  forkSettledAs: Schema.optional(Schema.String),
  /** The thread the user last dealt with it in, where that is not its own. It has no say in it. */
  forkAnsweredIn: Schema.optional(ThreadId),
};

/** Sent with the message it describes, so the item and the message change in one commit. */
export const ForkInboxTalkSend = Schema.Struct({
  requestId: RuntimeRequestId,
  /** The bot's own id for a reported item, which finds it after its wording changed. */
  itemId: Schema.optional(ForkBotItemId),
  /** The version on screen. */
  revision: Schema.optional(PositiveInt),
  /** What the user typed. The message's own text also says what it is about, for older servers. */
  text: Schema.String,
  /** How long ago they typed it, by their own device: words can wait for an undo or a connection. */
  typedMsAgo: Schema.optional(NonNegativeInt),
  /** The draft as the user has edited it, where Comma does not have the edit yet. */
  draftText: Schema.optional(Schema.String),
  /** The draft on screen. Without it, no typed go-ahead can send the draft. */
  draft: Schema.optional(ForkInboxShownDraft),
  /** The times as the user has changed them on the calendar, which its bot has not seen. */
  times: Schema.optional(Schema.Array(ForkTimeWindow)),
  forkAnsweredIn: ForkInboxTalkFields.forkAnsweredIn,
  /** The answer pressed on an invite, by label, on exactly the version above. */
  pick: Schema.optional(Schema.String),
  /** Takes back a settlement the bot read out of the user's words. */
  undo: Schema.optional(Schema.Literal(true)),
});
export type ForkInboxTalkSend = typeof ForkInboxTalkSend.Type;

/** The run a waiting item is with, read when the item is. */
export const ForkInboxTalkRun = Schema.Struct({
  runId: RunId,
  /** False while the message waits behind other work of the bot. */
  started: Schema.Boolean,
  /** The bot's own words for the step it is on, when it gave any. */
  step: Schema.optional(Schema.String),
});
export type ForkInboxTalkRun = typeof ForkInboxTalkRun.Type;
