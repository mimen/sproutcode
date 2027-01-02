import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ForkDraftDays } from "./forkDraftDays.ts";
import { ForkSnoozeNews } from "./forkSnoozeNews.ts";
import { ForkBotItemId } from "./forkBots.ts";
import { ForkGivenFeedback } from "./forkFeedback.ts";
import { ForkTodayRow } from "./forkToday.ts";
import { ForkBriefing } from "./forkBriefings.ts";
import { ForkBotItemDue, ForkInboxFactFields } from "./forkInboxFacts.ts";
import { ForkInboxTalkRun } from "./forkInboxTalk.ts";
import { ForkOpenedUpdate, ForkUpdateRowFields, ForkUpdateVerdict } from "./forkUpdates.ts";
import { OrchestrationV2TurnItem } from "./orchestrationV2.ts";

/** Starts the `botId` of a thread that is no bot. Installed apps drop a list with a row without one. */
export const FORK_INBOX_THREAD_SOURCE = "thread:";
export const forkInboxThreadSource = (threadId: string) => `${FORK_INBOX_THREAD_SOURCE}${threadId}`;
export const isForkInboxThreadSource = (botId: string) =>
  botId.startsWith(FORK_INBOX_THREAD_SOURCE);

const RowFields = {
  /** The request, or the turn item of a draft or secret. Each version of a reported item has its own. */
  key: TrimmedNonEmptyString,
  threadId: ThreadId,
  /** The bot that asks, or `forkInboxThreadSource` of an ordinary thread. */
  botId: TrimmedNonEmptyString,
  /** `question`, `draft` or `secret`. Open, so an older client can skip a type it cannot show. */
  type: TrimmedNonEmptyString,
  /** Changes with what the entry says, so a client that closed one version still shows the next. */
  version: Schema.optional(Schema.String),
  title: TrimmedNonEmptyString,
  category: TrimmedNonEmptyString,
  /** The app a draft goes out through. */
  via: Schema.optional(TrimmedNonEmptyString),
  /** What the user thought of it. It answers nothing. */
  feedback: Schema.optional(ForkGivenFeedback),
  /**
   * Where a message goes out that is not a draft to edit yet, as `via` names it, or `mass` for one to
   * many people at once. Absent when its words don't tell.
   */
  sendsBy: Schema.optional(TrimmedNonEmptyString),
};

/** One line of the Inbox: what a list needs to order, fold and draw it, and nothing to answer it. */
export const ForkInboxRow = Schema.Struct({
  ...RowFields,
  /** The bot's own id for it, the same across versions and once a reported item is asked. */
  itemId: Schema.optional(ForkBotItemId),
  /** Still only in the bot's report, where it is snoozed by `itemId`. */
  reported: Schema.optional(Schema.Literal(true)),
  due: Schema.optional(ForkBotItemDue),
  waiting: ForkInboxFactFields.waiting,
  /** What they want and what a draft says, in a line, and the matter it belongs to. From its bot. */
  gist: Schema.optional(TrimmedNonEmptyString),
  topic: Schema.optional(TrimmedNonEmptyString),
  /** Who a draft goes to. */
  person: Schema.optional(TrimmedNonEmptyString),
  /** Who wrote last in its conversation: `me`, `them`, or `nobody` yet. Absent when T3 can't know. */
  lastMessage: Schema.optional(
    Schema.Struct({ by: TrimmedNonEmptyString, at: Schema.optional(Schema.Number) }),
  ),
  quick: Schema.optional(Schema.Literal(true)),
  createdAt: IsoDateTime,
  snoozedUntil: Schema.optional(IsoDateTime),
  /** Its bot rewrote it while it was put off without an end, and the user has not opened it since. */
  snoozeNews: ForkSnoozeNews,
  /** Something on it is running out, so it can't be put off before then. */
  runsOutAt: Schema.optional(IsoDateTime),
  /** The thread the user took it into, while that thread is open. */
  startedThreadId: Schema.optional(ThreadId),
  /** Its back and forth: the id that stays when a draft is replaced, and where it stands. */
  talk: Schema.optional(
    Schema.Struct({
      id: TrimmedNonEmptyString,
      waitingSince: Schema.optional(IsoDateTime),
      news: Schema.optional(TrimmedNonEmptyString),
    }),
  ),
});
export type ForkInboxRow = typeof ForkInboxRow.Type;

export const ForkInboxUpdateRow = Schema.Struct({
  ...ForkUpdateRowFields,
  threadId: ThreadId,
  botId: TrimmedNonEmptyString,
});
export type ForkInboxUpdateRow = typeof ForkInboxUpdateRow.Type;

export const ForkInboxBriefingRow = Schema.Struct({
  ...ForkBriefing.fields,
  threadId: ThreadId,
  botId: TrimmedNonEmptyString,
});
export type ForkInboxBriefingRow = typeof ForkInboxBriefingRow.Type;

export const ForkInboxListResult = Schema.Struct({
  today: Schema.optional(ForkTodayRow),
  rows: Schema.Array(ForkInboxRow),
  updates: Schema.Array(ForkInboxUpdateRow),
  /** What the user wants more or less of, newest first. */
  verdicts: Schema.optional(Schema.Array(ForkUpdateVerdict)),
  /** Unread only. Absent from a server without them. */
  briefings: Schema.optional(Schema.Array(ForkInboxBriefingRow)),
  /** Its server keeps feedback on requests too, and not only on updates. */
  rates: Schema.optional(Schema.Literal(true)),
  /** Open entries past the size limit, which the list has to admit to. */
  more: NonNegativeInt,
});
export type ForkInboxListResult = typeof ForkInboxListResult.Type;

/** How a closed entry ended. Open, for the same reason as `type`. */
export const ForkInboxHistoryRow = Schema.Struct({
  ...RowFields,
  outcome: TrimmedNonEmptyString,
  answer: Schema.optional(Schema.String),
  closedAt: IsoDateTime,
});
export type ForkInboxHistoryRow = typeof ForkInboxHistoryRow.Type;

export const ForkInboxHistoryResult = Schema.Struct({
  rows: Schema.Array(ForkInboxHistoryRow),
  rates: Schema.optional(Schema.Literal(true)),
  /** The latest issue of each series the user is done with, the way back to its past issues. */
  briefings: Schema.optional(Schema.Array(ForkInboxBriefingRow)),
});
export type ForkInboxHistoryResult = typeof ForkInboxHistoryResult.Type;

export const ForkInboxBriefingsInput = Schema.Struct({ threadId: ThreadId });

/** One bot's past briefings, newest first. */
export const ForkInboxBriefingsResult = Schema.Struct({
  briefings: Schema.Array(ForkInboxBriefingRow),
});
export type ForkInboxBriefingsResult = typeof ForkInboxBriefingsResult.Type;

/** `key` is a row's key, or an id a briefing names, which reads the latest version of it. */
export const ForkInboxItemInput = Schema.Struct({ threadId: ThreadId, key: TrimmedNonEmptyString });

/** Everything one entry shows once opened, or null when no such version exists any more. */
export const ForkInboxItemResult = Schema.Struct({
  item: Schema.NullOr(OrchestrationV2TurnItem),
  /** In place of `item`, for a key made by `forkUpdateKey`. */
  update: Schema.optional(ForkOpenedUpdate),
  /** `live`, `message` or `not_resumable`; absent on a draft or secret. */
  responseCapability: Schema.optional(Schema.Literals(["live", "message", "not_resumable"])),
  /** What the bot said before a question that carries no context of its own. */
  context: Schema.optional(Schema.Array(Schema.String)),
  /** The run a waiting item is with. */
  talkRun: Schema.optional(ForkInboxTalkRun),
  /** Typing goes to the bot and leaves it open. Without this, typing answers the question, as it always did. */
  talks: Schema.optional(Schema.Literal(true)),
  /** A question's title as the list words it, for one that is no longer in the list. */
  title: Schema.optional(TrimmedNonEmptyString),
  /** The newest briefing that names a question, unread or past. */
  briefing: Schema.optional(ForkInboxBriefingRow),
  /** The days an open draft is about, where the request it carries out had some. */
  days: Schema.optional(ForkDraftDays),
});
export type ForkInboxItemResult = typeof ForkInboxItemResult.Type;

export class ForkInboxReadError extends Schema.TaggedError<ForkInboxReadError>()(
  "ForkInboxReadError",
  { message: Schema.String },
) {}
