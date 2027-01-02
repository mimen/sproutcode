import { ForkPreparedAction } from "./forkPreparedAction.ts";
export * from "./forkPreparedAction.ts";
import {
  type ForkBotItem,
  ForkBotItemId,
  ForkBotReportedDue,
  forkBotItemPictures,
  forkBotResolution,
  ForkOptionPreview,
  ForkTaskCommitment,
} from "./forkBots.ts";
import { ForkCalendarField, ForkCalendarInput } from "./forkCalendar.ts";
import { canonicalJsonDigest } from "./canonicalDigest.ts";
import {
  ForkInboxLanding,
  ForkInboxPullRequestField,
  ForkInboxRequestFactFields,
  ForkInboxTaskFactFields,
} from "./forkInboxFacts.ts";
import {
  ForkInboxAmountField,
  ForkInboxPaymentInputField,
  ForkInboxPaymentRevisionField,
} from "./forkInboxPayment.ts";
import { ForkMedia } from "./forkMedia.ts";
import type { OrchestrationV2TurnItem } from "./orchestrationV2.ts";
import { FORK_FEEDBACK_WORDS_MAX } from "./forkFeedback.ts";
import { ForkUpdateRating } from "./forkUpdates.ts";
import { ProviderDriverKind, ProviderInstanceId } from "./providerInstance.ts";
import * as Schema from "effect/Schema";
import {
  CommandId,
  IsoDateTime,
  PositiveInt,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

export const ForkInboxSnooze = Schema.Struct({
  type: Schema.Literal("thread.user-input.snooze"),
  threadId: ThreadId,
  requestId: RuntimeRequestId,
  commandId: CommandId,
  revision: PositiveInt,
  snoozedUntil: Schema.NullOr(IsoDateTime),
});
export type ForkInboxSnooze = typeof ForkInboxSnooze.Type;

/** A request of another thread: its request, or the turn item of its draft. */
const ForkShownRef = Schema.Struct({ threadId: ThreadId, requestId: RuntimeRequestId });

/**
 * A request another thread asked that this one shows as well. Only where to find it: what it says is
 * always read from its owner, and what is done to it goes there.
 */
export const ForkShownRequest = Schema.Struct({
  ...ForkShownRef.fields,
  /** Finds a bot's item after its wording changed. */
  itemId: Schema.optional(ForkBotItemId),
  at: IsoDateTime,
});
export type ForkShownRequest = typeof ForkShownRequest.Type;

/** A thread that asked about the pull request a request already asks about, and waits for its answer. */
export const ForkInboxFollower = Schema.Struct({
  threadId: ThreadId,
  /** Its title when it began to wait. */
  name: TrimmedNonEmptyString,
  /** The pull request it asked about, as `host/repository#number`. */
  about: TrimmedNonEmptyString,
  /** It heard how the request ended. The user can still take that answer back. */
  told: Schema.optional(Schema.Literal(true)),
});
export type ForkInboxFollower = typeof ForkInboxFollower.Type;

/** What else happens to an Inbox entry besides an answer. The server checks each against its state. */
export const ForkInboxAct = Schema.Struct({
  type: Schema.Literal("fork.inbox.act"),
  threadId: ThreadId,
  commandId: CommandId,
  change: Schema.Union([
    /** The user read these updates, or is done with these briefings. */
    Schema.Struct({
      type: Schema.Literal("acknowledge"),
      updateIds: Schema.Array(TrimmedNonEmptyString).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(100),
      ),
    }),
    /**
     * The user wants more or less like this, or takes that back with null. On an update it also
     * clears it. A request stays exactly where it is.
     */
    Schema.Struct({
      type: Schema.Literal("rate"),
      /** An update's id, as installed apps send it, or the key of a request or draft. */
      updateId: TrimmedNonEmptyString,
      rating: Schema.NullOr(ForkUpdateRating),
      /** What they want less of. */
      reason: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(200))),
      /** They want less of everything this bot sends, not only of this kind. */
      scope: Schema.optional(Schema.Literal("bot")),
      /** Their own words, for the bots alone. */
      words: Schema.optional(
        TrimmedNonEmptyString.check(Schema.isMaxLength(FORK_FEEDBACK_WORDS_MAX)),
      ),
    }),
    /** The user takes back having read these updates. */
    Schema.Struct({
      type: Schema.Literal("restore"),
      updateIds: Schema.Array(TrimmedNonEmptyString).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(100),
      ),
    }),
    /** The user gave this update lower priority, or takes that back. It stays unread. */
    Schema.Struct({
      type: Schema.Literal("lower"),
      updateId: TrimmedNonEmptyString,
      undo: Schema.optional(Schema.Literal(true)),
    }),
    /** The user took the request into a thread of their own, or back out of it with null. */
    Schema.Struct({
      type: Schema.Literal("hand_off"),
      requestId: RuntimeRequestId,
      startedThreadId: Schema.NullOr(ThreadId),
    }),
    /** Turns a reported item into the request that `forkInboxItemRequestId` names. */
    Schema.Struct({
      type: Schema.Literal("promote"),
      requestId: RuntimeRequestId,
      /** Finds it after its wording changed. Only a message may go to another version. */
      itemId: Schema.optional(ForkBotItemId),
    }),
    /** The user takes back what they answered or dismissed. The same question is asked anew. */
    Schema.Struct({ type: Schema.Literal("reopen"), requestId: RuntimeRequestId }),
    /** Closes a request whose hard date has passed. */
    Schema.Struct({ type: Schema.Literal("expire"), requestId: RuntimeRequestId }),
    /** The user opened an item its bot sent back. */
    Schema.Struct({ type: Schema.Literal("seen"), requestId: RuntimeRequestId }),
    /** The pull request an approval was for has ended, for the history to say so. */
    Schema.Struct({
      type: Schema.Literal("landed"),
      requestId: RuntimeRequestId,
      endedAs: Schema.Literals(["merged", "closed"]),
      /** What merged against what was approved. Left out where T3 could not compare them. */
      landedSha: ForkInboxLanding.fields.landedSha,
      changedFiles: ForkInboxLanding.fields.changedFiles,
    }),
    /** Shows requests of other threads here as well, in this order. This thread may not act on them. */
    Schema.Struct({
      type: Schema.Literal("show"),
      requests: Schema.Array(ForkShownRef).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
    }),
    Schema.Struct({ type: Schema.Literal("unshow"), requestId: RuntimeRequestId }),
    /** Another thread waits for the answer. It gets no say, and the answer approves nothing there. */
    Schema.Struct({
      type: Schema.Literal("follow"),
      requestId: RuntimeRequestId,
      follower: ForkInboxFollower,
    }),
    /** Where a follower stands: it heard the end, it waits again, or it follows no more. */
    Schema.Struct({
      type: Schema.Literal("followed"),
      requestId: RuntimeRequestId,
      followerId: ThreadId,
      now: Schema.Literals(["told", "waiting", "gone"]),
    }),
    /** Brings an item back from its bot once the run that had it is over. */
    Schema.Struct({ type: Schema.Literal("return"), requestId: RuntimeRequestId }),
  ]),
});
export type ForkInboxAct = typeof ForkInboxAct.Type;

const label = TrimmedNonEmptyString.check(Schema.isMaxLength(240));
export const ForkInboxQuestion = Schema.Struct({
  task: Schema.optional(Schema.Boolean),
  commitment: Schema.optional(ForkTaskCommitment),
  preparedAction: Schema.optional(ForkPreparedAction),
  manualAuth: Schema.optional(Schema.Boolean),
  reportItemId: Schema.optional(ForkBotItemId),
  signInInstanceId: Schema.optional(ProviderInstanceId),
  header: label,
  question: TrimmedNonEmptyString.check(Schema.isMaxLength(2000)),
  context: TrimmedNonEmptyString.check(Schema.isMaxLength(8000)),
  options: Schema.Array(
    Schema.Struct({
      label,
      description: TrimmedNonEmptyString.check(Schema.isMaxLength(1000)),
      preview: ForkOptionPreview,
      words: Schema.optional(Schema.Boolean).annotate({
        description: "It needs their words, as Something's off does.",
      }),
    }),
  ).check(Schema.isMaxLength(12)),
  multiSelect: Schema.optional(Schema.Boolean),
  due: Schema.optional(ForkBotReportedDue),
  ...ForkInboxRequestFactFields,
  ...ForkInboxTaskFactFields,
  ...ForkInboxPullRequestField,
  /** As T3 keeps it. An agent passes `ForkMediaInput`. */
  media: Schema.optional(ForkMedia),
  calendar: ForkCalendarField,
  payment: ForkInboxPaymentInputField,
  amount: ForkInboxAmountField,
});

export const ForkInboxEvidence = Schema.Struct({
  itemId: TurnItemId,
  kind: Schema.Literals(["command_execution", "file_change"]),
  at: IsoDateTime,
});
export const ForkInboxWork = Schema.Struct({
  ...ForkInboxEvidence.fields,
  runId: Schema.optional(RunId),
  summary: label,
  driver: ProviderDriverKind,
});

export const ForkInboxReplacement = Schema.Struct({
  ...ForkInboxQuestion.fields,
  due: Schema.optional(Schema.NullOr(ForkBotReportedDue)),
  calendar: Schema.optional(ForkCalendarInput),
  payment: ForkInboxPaymentRevisionField,
  amount: Schema.optional(Schema.String),
});

export const ForkInboxUpdate = Schema.Struct({
  requestId: RuntimeRequestId,
  revision: PositiveInt,
  work: Schema.optional(Schema.Struct({ itemId: TurnItemId, summary: label })),
  replacement: Schema.optional(ForkInboxReplacement),
  withdrawReason: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(1000))),
  settledAs: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(200))),
});

export const ForkInboxCommand = Schema.Struct({
  type: Schema.Literal("fork.inbox.record"),
  commandId: CommandId,
  threadId: ThreadId,
  session: TrimmedNonEmptyString,
  change: Schema.Union([
    Schema.Struct({
      type: Schema.Literal("ask"),
      clientRequestId: Schema.optional(
        Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
      ),
      questions: Schema.Array(ForkInboxQuestion).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(8),
      ),
    }),
    Schema.Struct({ type: Schema.Literal("update"), ...ForkInboxUpdate.fields }),
  ]),
});
export type ForkInboxCommand = typeof ForkInboxCommand.Type;

export const forkInboxRequestId = (commandId: CommandId, index: number) =>
  RuntimeRequestId.make(`fork:inbox:${commandId}:${index}`);

const ITEM_REQUEST = "fork:inbox:item:";

/**
 * The request a reported item becomes when the user acts on it. It names the exact version, so an
 * answer to one the bot has since changed finds nothing, and a second answer finds it closed.
 */
export const forkInboxItemRequestId = (threadId: string, item: ForkBotItem) => {
  const pictures = forkBotItemPictures(item);
  return RuntimeRequestId.make(
    `${ITEM_REQUEST}${canonicalJsonDigest([
      threadId,
      item.id,
      forkBotResolution(item).revision,
      // The revision leaves pictures out, as older phones do, but a new one is a new version here.
      ...(pictures.length ? [pictures] : []),
    ])}`,
  );
};

export const isForkInboxItemRequest = (requestId: string) => requestId.startsWith(ITEM_REQUEST);

/** An answer given in the Inbox, which shows no queue, so nobody reviews one held in its thread. */
export const isForkInboxAnswer = (message: { readonly id: string }) =>
  message.id.startsWith("async-answer:fork:inbox:");

type Asked = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>["questions"][number];

/** Its content and its buttons are on a card in the chat. Any other question is on the composer. */
export const isAnsweredOnCard = (
  question: Pick<Asked, "forkTask" | "forkSignInInstanceId" | "forkCalendar" | "forkFacts">,
) =>
  question.forkTask === true ||
  question.forkSignInInstanceId !== undefined ||
  question.forkCalendar !== undefined ||
  question.forkFacts?.accepts !== undefined;

/** A picked answer goes out as a press, and the item stays open until its bot says what came of it. */
export const staysWithBot = ({ forkFacts }: Pick<Asked, "forkFacts">) =>
  forkFacts?.accepts !== undefined || forkFacts?.reports === true;

/**
 * What a request asked over time, oldest first. Other words in the question or on its options make
 * another decision. Any other change belongs to the one it was made to.
 */
export function forkInboxDecisions(
  item: Pick<
    Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>,
    "questions" | "forkPriorQuestions"
  >,
): ReadonlyArray<{
  /** As it last read. */
  readonly question: Asked;
  /** When it was first asked, where its server kept that. */
  readonly at: string | undefined;
}> {
  const decisions: { question: Asked; at: string | undefined }[] = [];
  for (const question of [...(item.forkPriorQuestions ?? []), ...item.questions.slice(0, 1)]) {
    const last = decisions.at(-1);
    if (last && isSameDecision(last.question, question)) last.question = question;
    else decisions.push({ question, at: question.forkAuthor?.at });
  }
  return decisions;
}

const isSameDecision = (a: Asked, b: Asked) =>
  a.question === b.question &&
  a.options.length === b.options.length &&
  a.options.every(({ label }, at) => label === b.options[at]!.label);

export function forkInboxHistory(item: OrchestrationV2TurnItem) {
  if (item.type !== "user_input_request") return undefined;
  const q = item.questions[0];
  if (!q?.forkRevision) return undefined;
  const answer = item.questionAnswer?.answers[q.id];
  const text = typeof answer === "string" ? answer : Array.isArray(answer) ? answer.join(", ") : "";
  const topic = forkInboxTopic(item);
  const header = q.header.trim();
  return {
    work: item.forkWork,
    author: q.forkAuthor,
    version: q.forkRevision,
    resolvedBy: item.forkResolvedBy,
    topic: topic === q.question ? undefined : topic,
    detailTitle:
      topic && topic !== q.question
        ? q.question
        : header && header !== q.question && !genericTopic.test(header)
          ? header
          : undefined,
    revisions: (item.forkPriorQuestions ?? []).map((previous) => ({
      id: previous.id,
      version: previous.forkRevision,
      author: previous.forkAuthor,
      lines: [
        previous.question,
        previous.forkContext ?? "",
        ...previous.options.map((o) => o.label + " · " + o.description),
      ],
    })),
    question: q.question,
    context: q.forkContext ?? "",
    options: q.options.map((option) => option.label + " · " + option.description),
    answer: text,
    reason: item.status === "cancelled" ? item.title : null,
  };
}

// Keep a delivery visible when its original question is outside the loaded page.
export function forkInboxAnswerVisibleOnCard(
  runs: ReadonlyMap<string, string | null>,
  id: string,
  runId: string | null,
) {
  const origin = runs.get(id);
  return origin === runId || (origin !== undefined && isForkInboxAnswer({ id }));
}

const genericTopic = /^(question|decision|option|answer)(\s+\d+)?$/i;

export function forkInboxTopic(item: OrchestrationV2TurnItem) {
  if (item.type !== "user_input_request") return undefined;
  const q = item.questions[0];
  if (!q?.forkRevision || !item.questionAnswer) return undefined;
  const topic = q.header.trim();
  return topic && !genericTopic.test(topic) && topic.length < q.question.length
    ? topic
    : q.question;
}
