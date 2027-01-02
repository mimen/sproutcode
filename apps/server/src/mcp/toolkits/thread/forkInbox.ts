import {
  CommandId,
  type RunId,
  TurnItemId,
  RuntimeRequestId,
} from "@t3tools/contracts/baseSchemas";
import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import {
  ForkInboxQuestion,
  ForkInboxReplacement,
  ForkInboxEvidence,
  ForkInboxWork,
  ForkInboxUpdate,
  forkInboxRequestId,
  type ForkInboxCommand,
} from "@t3tools/contracts/forkInbox";
import { ForkTaskCommitment, ForkBotItem } from "@t3tools/contracts/forkBots";
import { isForkSecretCardId } from "@t3tools/contracts/forkSecretCards";
import { ForkInboxFacts } from "@t3tools/contracts/forkInboxFacts";
import { ForkMediaInput } from "@t3tools/contracts/forkMedia";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";

import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import {
  recentInboxAnswers,
  recentUserMessages,
} from "../../../orchestration-v2/ForkInboxDecisions.ts";
import { availableTaskCommitments } from "../../../orchestration-v2/ForkTaskGate.ts";
import {
  inboxRequestIds,
  inboxEvidence,
  withoutCopies,
} from "../../../orchestration-v2/ForkInbox.ts";
import * as ForkUpdateContents from "../../../orchestration-v2/ForkUpdateContents.ts";
import {
  currentDraft,
  isDraftKey,
  talkRevision,
  unansweredWords,
} from "../../../orchestration-v2/ForkInboxTalk.ts";
import { recentUpdates } from "../../../orchestration-v2/ForkUpdateTalk.ts";
import {
  askedPullRequest,
  notPostedNote,
  pullRequestKey,
} from "../../../orchestration-v2/ForkInboxFollowers.ts";
import * as ForkTasks from "../../../forkTasks/ForkTasks.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import { ForkDraftSender } from "../../forkDraftSender.ts";
import { ForkOpenRequests, formatCrossThreadAdvisory } from "../../forkOpenRequests.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { openSecretCards, withdrawSecretCard } from "../../forkSecretCards.ts";
import { FeedbackForAgents, ForkFeedback } from "../../forkFeedback.ts";
import { dispatchFailure, newCommandId, readThread } from "../../threadAccess.ts";

/** An agent cannot answer for the user: a message-mode answer is delivered as a human message. */
export const refuseInboxAnswer = (
  questions: ReadonlyArray<{ readonly forkRevision?: number | undefined }>,
) =>
  questions.some((question) => question.forkRevision !== undefined)
    ? new OrchestratorMcpFailure({
        code: "invalid_request",
        message: "Only the user can answer this Inbox request.",
      })
    : Effect.succeed({});

/**
 * Open message drafts with something for the agent to do. One the user wrote about, or that is asked
 * for, comes as it reads now with their own edits, since it is rewritten as a whole. The id of a
 * draft that was replaced since stands for the one in its place.
 */
export const draftsToHandle = (
  items: ReadonlyArray<OrchestrationV2TurnItem>,
  requestId: string | undefined,
  nowMs: number,
) => {
  const named = items.find(({ id }) => id === requestId);
  const asked = named?.type === "comma_draft" ? currentDraft(items, named).id : requestId;
  return items.flatMap((item) => {
    if (item.type !== "comma_draft" || item.draftStatus !== "open" || item.forkSettledAs) return [];
    if (asked && item.id !== asked) return [];
    const replyConversationId =
      item.forkThreadId || (item.forkSnoozedUntil && Date.parse(item.forkSnoozedUntil) > nowMs)
        ? undefined
        : item.forkQuestion?.forkFacts?.replyConversationId;
    const shown = requestId !== undefined || item.forkTalk?.awaiting !== undefined;
    if (!shown && !replyConversationId) return [];
    return [
      {
        requestId: item.id,
        to: item.recipientName,
        revision: talkRevision(item),
        ...(shown
          ? {
              conversationId: item.conversationId,
              draftId: item.draftId,
              ...(item.fromAccount ? { fromAccount: item.fromAccount } : {}),
              ...(item.to ? { toAddresses: [...item.to] } : {}),
              ...(item.cc ? { cc: [...item.cc] } : {}),
              ...(item.subject ? { subject: item.subject } : {}),
              text: item.text,
              ...(item.forkContext ? { context: item.forkContext } : {}),
            }
          : {}),
        ...(item.forkQuestion && (shown || replyConversationId)
          ? { question: item.forkQuestion.question }
          : {}),
        ...(replyConversationId
          ? { replyConversationId, replySince: item.forkQuestion?.forkFacts?.replySince }
          : {}),
      },
    ];
  });
};

const common = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    SecureRandom.SecureRandom,
  ],
};
const ask = Schema.Struct({
  questions: Schema.Array(
    Schema.Struct({
      ...ForkInboxQuestion.fields,
      media: Schema.optional(ForkMediaInput).annotate({
        description:
          "What the user looks at to answer, in order, instead of in context: pictures and .mp4 or .mov videos by path, html_render pages by attachmentId, each with an alt caption. Of a video send a viewing copy, H.264 about 1080p.",
      }),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(8)),
  clientRequestId: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  ),
});
const Update = Schema.Struct({
  ...ForkInboxUpdate.fields,
  replacement: Schema.optional(
    Schema.Struct({ ...ForkInboxReplacement.fields, media: Schema.optional(ForkMediaInput) }),
  ),
  sendDraft: Schema.optional(Schema.Literal(true)).annotate({
    description: "Sends that comma-draft now. Goes alone with requestId and revision.",
  }),
});
const { quiet: _quiet, since: _since, ...reportedFields } = ForkBotItem.fields;
const ReportedItem = Schema.Struct(reportedFields);
export const inboxTools = [
  Tool.make("t3_ask_user", {
    ...common,
    parameters: ask,
    description:
      "Ask async any time, here and in a bot's Inbox. Give each decision its own Markdown context that makes sense without opening the thread (with a real example if abstract) and a recommendation; aim for about 60 words, running longer if needed. title names the act. True facts only: due with afterDue (what happens then; closes unanswered), waiting {who,by?} if another person is blocked, quick if a tap settles it. category: money to pay, bill or record; access for passwords, account security or sharing; scheduling for an invite, a clash or when something happens; content to look over, such as a flyer, video or page; else choice. A message to send is t3_comma_draft, not a question. Empty options: free text or sign-in (exact signInInstanceId). For task:true pass commitment {itemId,quote} from t3_list_requests, its exact title as question, steps in context, facts (phone, address, hours), outcome to ask for. For a sign-in that is one terminal command use task:true, manualAuth:true, preparedAction {command,cwd,verify?,expiresAt?}: one-line POSIX, absolute cwd, UTC expiry. Every other sign-in is request_secret. A reply returns work. Done confirms only the task. Never bundle later approvals, include login URLs or secrets, or ask for credentials or permissions. reportItemId asks a reported item. Reuse clientRequestId only for retries.",
    success: Schema.Struct({ requestIds: Schema.Array(RuntimeRequestId), note: Schema.String }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(Tool.OpenWorld, false)
    .annotate(Tool.Readonly, false)
    .annotate(Tool.Meta, { "anthropic/alwaysLoad": true })
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
  Tool.make("t3_list_requests", {
    ...common,
    parameters: Schema.Struct({
      requestId: Schema.optional(RuntimeRequestId),
      elsewhere: Schema.optional(Schema.Literal(true)),
    }),
    description:
      "List open requests, drafts the user wrote about, reported items and unused human commitments in this thread. Revise or withdraw requests by ID and revision. For reported items, t3_bot_status replaces them all when items is passed (omit items to keep them). Keep the same IDs for those that remain. `feedback` is what the user thought of items from any bot, never permission. Reason `Not worth asking` means: decide this kind yourself if you are allowed to. After an answer, pass requestId for linked or eligible work. elsewhere:true lists the other threads' requests instead.",
    success: Schema.Struct({
      elsewhere: Schema.optional(
        Schema.Array(
          Schema.Struct({
            requestId: Schema.String,
            title: Schema.String,
            thread: Schema.String,
            kind: Schema.String,
            due: Schema.optional(Schema.String),
            askedAt: Schema.String,
          }),
        ),
      ),
      commitments: Schema.optional(
        Schema.Array(
          Schema.Struct({
            ...ForkTaskCommitment.fields,
            title: Schema.String,
            sourceQuestion: Schema.optional(Schema.String),
          }),
        ),
      ),
      recentAnswers: Schema.optional(
        Schema.Array(
          Schema.Struct({
            requestId: RuntimeRequestId,
            reportItemId: Schema.optional(Schema.String),
            revision: Schema.Number,
            question: Schema.String,
            answer: Schema.String,
            answeredAt: Schema.String,
            work: Schema.optional(ForkInboxWork),
          }),
        ),
      ),
      recentMessages: Schema.optional(
        Schema.Array(Schema.Struct({ text: Schema.String, sentAt: Schema.String })),
      ),
      feedback: Schema.optional(Schema.Array(FeedbackForAgents)),
      updates: Schema.optional(
        Schema.Array(
          Schema.Struct({
            text: Schema.String,
            story: Schema.optional(Schema.String),
            requestId: Schema.optional(Schema.String),
            unanswered: Schema.optional(Schema.String),
          }),
        ),
      ),
      answered: Schema.optional(
        Schema.Struct({
          revision: Schema.Number,
          work: Schema.optional(ForkInboxWork),
          eligible: Schema.Array(ForkInboxEvidence),
        }),
      ),
      reported: Schema.optional(Schema.Array(ReportedItem)),
      /** Asked by other threads. This one gets a message when they end, and no approval. */
      waitingFor: Schema.optional(
        Schema.Array(
          Schema.Struct({
            pullRequest: Schema.String,
            thread: Schema.String,
            question: Schema.String,
          }),
        ),
      ),
      requests: Schema.Array(
        Schema.Struct({
          requestId: RuntimeRequestId,
          revision: Schema.Number,
          question: Schema.String,
          task: Schema.optional(Schema.Boolean),
          manualAuth: ForkInboxQuestion.fields.manualAuth,
          preparedAction: ForkInboxQuestion.fields.preparedAction,
          header: Schema.String,
          context: Schema.optional(Schema.String),
          options: Schema.optional(ForkInboxQuestion.fields.options),
          multiSelect: Schema.optional(Schema.Boolean),
          signInInstanceId: ForkInboxQuestion.fields.signInInstanceId,
          due: Schema.optional(Schema.String),
          snoozedUntil: Schema.optional(Schema.String),
          reportItemId: Schema.optional(Schema.String),
          facts: Schema.optional(ForkInboxFacts),
          startedThreadId: Schema.optional(Schema.String),
          unanswered: Schema.optional(Schema.String),
        }),
      ),
      secrets: Schema.optional(
        Schema.Array(
          Schema.Struct({
            requestId: RuntimeRequestId,
            revision: Schema.Number,
            label: Schema.String,
            snoozedUntil: Schema.optional(Schema.String),
            unconfirmed: Schema.optional(Schema.Boolean),
          }),
        ),
      ),
      drafts: Schema.optional(
        Schema.Array(
          Schema.Struct({
            requestId: Schema.String,
            to: Schema.String,
            revision: Schema.Number,
            conversationId: Schema.optional(Schema.String),
            draftId: Schema.optional(Schema.String),
            fromAccount: Schema.optional(Schema.String),
            toAddresses: Schema.optional(Schema.Array(Schema.String)),
            cc: Schema.optional(Schema.Array(Schema.String)),
            subject: Schema.optional(Schema.String),
            text: Schema.optional(Schema.String),
            context: Schema.optional(Schema.String),
            question: Schema.optional(Schema.String),
            replyConversationId: Schema.optional(Schema.String),
            replySince: Schema.optional(Schema.Number),
          }),
        ),
      ),
    }),
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Destructive, false)
    .annotate(Tool.OpenWorld, false)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
  Tool.make("t3_show_request", {
    ...common,
    parameters: Schema.Struct({
      requestIds: Schema.Array(RuntimeRequestId).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(20),
      ),
    }),
    description:
      "When the user wants to go through what their other threads ask, put those requests on this thread's card, in order, instead of asking again. Get IDs from t3_list_requests elsewhere:true. Only the thread that asked gets the answer and acts on it.",
    success: Schema.Struct({ shown: Schema.Number }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(Tool.OpenWorld, false)
    .annotate(Tool.Idempotent, true)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
  Tool.make("t3_update_request", {
    ...common,
    parameters: Update,
    description:
      'Use replacement (keeps task, due and facts you omit; due null clears it) or withdrawReason while open. After an [Inbox reply], do one: replacement rewrites the request, its context opening with the answer to anything they asked, or asks the user something back on it; settledAs closes it when their words settle it, saying in one plain sentence how you read them. requestId may be a comma-draft or update: id, or a request_secret card\'s: settledAs once it worked, else withdrawReason. A draft changes via t3_comma_draft, an update via t3_bot_status. After an answer, link work once via work {itemId from t3_list_requests, summary}. Public summaries only, no logs or secrets. sendDraft:true sends an open comma-draft, the one case where typed words replace its Send button: only when the [Inbox reply] on that very draft plainly says to send it now ("yes, send it", "looks good"), as it is or with a change it names. Make just that change first via t3_comma_draft, then sendDraft in the same turn. It closes the card, so no settledAs. Never send on a question, criticism, a later time, a wish to see it first, or words about something else. Never send a contract, terms, a legal letter, a negotiation, or a letter about money or to an investor, whatever they typed: reply that its Send button is ready. An everyday message that mentions a price is fine. In doubt, do not send. If refused, never send it another way.',
    success: Schema.Struct({
      requestId: RuntimeRequestId,
      open: Schema.Boolean,
      note: Schema.optional(Schema.String),
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(Tool.OpenWorld, false)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
] as const;

const record = Effect.fn("ForkInbox.recordForCaller")(function* (
  change: ForkInboxCommand["change"],
  key?: string,
) {
  const { threads, scope, projection } = yield* readThread();
  if (!scope.thread || scope.thread.threadId !== projection.thread.id)
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "A calling thread is required.",
    });
  const threadId = projection.thread.id;
  const commandId = key
    ? CommandId.make(
        "fork:ask:" +
          canonicalJsonDigest([
            threadId,
            key,
            change.type === "ask"
              ? { ...change, questions: change.questions.map(withoutCopies) }
              : change,
          ]),
      )
    : yield* newCommandId();
  if (key && change.type === "ask") {
    if (change.questions.length > 1) {
      // Older batches used positional IDs. Preserve exact retries across an upgrade.
      const legacy = change.questions.map((_, i) => forkInboxRequestId(commandId, i));
      const { item } = yield* threads
        .getTurnItem({ threadId, itemId: TurnItemId.make("item:" + legacy[0]) })
        .pipe(Effect.mapError(dispatchFailure));
      if (item) return legacy;
    }
    change = { ...change, clientRequestId: key };
  }
  yield* threads
    .dispatch({
      type: "fork.inbox.record",
      threadId,
      commandId,
      session: scope.thread.providerSessionId,
      change,
    })
    .pipe(Effect.mapError(dispatchFailure));
  return change.type === "ask" ? inboxRequestIds(threadId, commandId, change) : [];
});

/** Copies what a question shows into T3, or refuses the question with what is wrong. */
const takeMedia = Effect.fn("ForkInboxTools.takeMedia")(function* (
  media: typeof ForkMediaInput.Type,
) {
  const { projection } = yield* readThread();
  const contents = yield* ForkUpdateContents.ForkUpdateContents;
  return yield* contents
    .takeMedia(projection.thread.id, media)
    .pipe(
      Effect.mapError(
        ({ message }) => new OrchestratorMcpFailure({ code: "invalid_request", message }),
      ),
    );
});
/** Removes what a question no longer shows, once it was asked anew. */
const sweepMedia = Effect.fn("ForkInboxTools.sweepMedia")(function* () {
  const { projection } = yield* readThread();
  yield* (yield* ForkUpdateContents.ForkUpdateContents).sweep(projection.thread.id);
});

/**
 * Where the user is already asked about a question's pull request, the question waits for that
 * answer instead of being posted. Asked again it is posted: whether the two are the same question is
 * for its agent to judge. So is any other doubt, as a second card costs less than a lost question.
 */
const followInstead = Effect.fn("ForkInboxTools.follow")(function* (
  questions: (typeof ask.Type)["questions"],
) {
  const { threads, projection } = yield* readThread();
  const { id: threadId, title } = projection.thread;
  const named = questions.flatMap(({ pullRequest }) => (pullRequest ? [pullRequest] : []));
  const asked = named.length ? yield* (yield* ForkOpenRequests).askedAbout(named) : [];
  const post: (typeof ask.Type)["questions"][number][] = [];
  const notes = new Set<string>();
  const waitedFor: (typeof asked)[number][] = [];
  for (const question of questions) {
    const about = question.pullRequest && pullRequestKey(question.pullRequest);
    const same = asked.filter(({ item }) => about && askedPullRequest(item) === about);
    const [first] = same;
    const waits = same.filter(({ item }) =>
      item.forkFollowers?.some((one) => one.threadId === threadId),
    );
    if (
      !about ||
      !first ||
      waits.length > 0 ||
      // Reported items are in the Inbox already, and a sign-in or a chore is the thread's own.
      question.reportItemId ||
      question.task ||
      question.signInInstanceId ||
      same.some(({ item }) => item.threadId === threadId)
    ) {
      post.push(question);
      waitedFor.push(...waits);
      continue;
    }
    const follows = yield* threads
      .dispatch({
        type: "fork.inbox.act",
        threadId: first.item.threadId,
        commandId: yield* newCommandId(),
        change: {
          type: "follow",
          requestId: first.item.requestId,
          follower: { threadId, name: title.trim() || "Untitled", about },
        },
      })
      .pipe(
        Effect.as(true),
        // Closed a moment ago, for one.
        Effect.orElseSucceed(() => false),
      );
    if (follows) notes.add(notPostedNote(first));
    else post.push(question);
  }
  /** A thread that asks for itself waits for nobody. */
  const stopWaiting = Effect.forEach(
    waitedFor,
    ({ item }) =>
      newCommandId().pipe(
        Effect.flatMap((commandId) =>
          threads.dispatch({
            type: "fork.inbox.act",
            threadId: item.threadId,
            commandId,
            change: {
              type: "followed",
              requestId: item.requestId,
              followerId: threadId,
              now: "gone",
            },
          }),
        ),
        Effect.ignore,
      ),
    { discard: true },
  );
  return { post, notes: [...notes], stopWaiting };
});

/** A bot that hands over tasks has one place for them. */
const refuseInboxTask = Effect.fn("ForkInboxTools.refuseTask")(function* () {
  const tasks = yield* Effect.serviceOption(ForkTasks.ForkTasks);
  if (tasks._tag === "None") return;
  const { projection } = yield* readThread();
  if (yield* tasks.value.allows(projection.thread.botId))
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "Your tasks for the user go on their Tasks page. Use t3_user_task_give.",
    });
});

const readOpenRequests = Effect.fn("ForkInboxTools.openRequests")(function* () {
  const requests = yield* ForkOpenRequests;
  return yield* requests.list.pipe(
    Effect.mapError(
      ({ message }) => new OrchestratorMcpFailure({ code: "orchestration_error", message }),
    ),
  );
});

const listElsewhere = Effect.fn("ForkInboxTools.listElsewhere")(function* () {
  const { projection } = yield* readThread();
  const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
  return (yield* readOpenRequests())
    .filter(
      (row) =>
        row.threadId !== projection.thread.id &&
        // A sign-in or a password stays in its own thread.
        row.category !== "access" &&
        !row.startedThreadId &&
        !row.talk?.waitingSince &&
        !(row.snoozedUntil && Date.parse(row.snoozedUntil) > nowMs),
    )
    .map((row) => ({
      requestId: row.key,
      title: row.title,
      thread: row.thread,
      kind: row.type === "draft" ? "draft" : row.category,
      ...(row.due ? { due: row.due } : {}),
      askedAt: row.createdAt,
    }));
});

const showRequests = Effect.fn("ForkInboxTools.show")(function* (
  requestIds: ReadonlyArray<RuntimeRequestId>,
) {
  const { threads, projection } = yield* readThread();
  const owners = new Map((yield* readOpenRequests()).map(({ key, threadId }) => [key, threadId]));
  const requests = [];
  for (const requestId of new Set(requestIds)) {
    const threadId = owners.get(requestId);
    if (!threadId)
      return yield* new OrchestratorMcpFailure({
        code: "invalid_request",
        message: `${requestId} is not open in any thread on this machine. Nothing was shown.`,
      });
    requests.push({ threadId, requestId });
  }
  yield* threads
    .dispatch({
      type: "fork.inbox.act",
      threadId: projection.thread.id,
      commandId: yield* newCommandId(),
      change: { type: "show", requests },
    })
    .pipe(Effect.mapError(dispatchFailure));
  return { shown: requests.length };
});

const sendDraft = Effect.fn("ForkInbox.sendDraft")(function* (
  { requestId, revision: _revision, sendDraft: _send, ...rest }: typeof Update.Type,
  runId: RunId | null,
) {
  const refuse = (message: string) =>
    new OrchestratorMcpFailure({ code: "invalid_request", message });
  const { thread } = yield* McpInvocationContext.McpInvocationContext;
  if (!thread || thread.subagent || runId === null)
    return yield* refuse("Send a draft from its owning thread's active run.");
  if (Object.values(rest).some((value) => value !== undefined))
    return yield* refuse("Pass sendDraft on its own. Nothing was sent.");
  const drafts = yield* ForkDraftSender;
  const stop = "Do not send it another way. Tell the user its card is there for them to check.";
  const sent = yield* drafts
    .sendOnGoAhead({ threadId: thread.threadId, runId, requestId })
    .pipe(Effect.mapError((error) => refuse(`${error.message} ${stop}`)));
  if (sent.outcome !== "sent")
    return yield* refuse(
      `Nothing was sent. ${
        sent.moved
          ? "Someone wrote in the conversation after the draft was written."
          : "The draft was changed or removed in Comma."
      } ${stop}`,
    );
  return {
    requestId: RuntimeRequestId.make(sent.requestId),
    open: false,
    note: `On its way to ${sent.recipient}. T3 tells you if it fails, so never send it again. Quote what went out:\n\n${sent.text}`,
  };
});

const withdrawDraft = Effect.fn("ForkInbox.withdrawDraft")(function* (input: typeof Update.Type) {
  const refuse = (message: string) =>
    new OrchestratorMcpFailure({ code: "invalid_request", message });
  const { thread } = yield* McpInvocationContext.McpInvocationContext;
  if (!thread || thread.subagent) return yield* refuse("Withdraw a draft from its owning thread.");
  const drafts = yield* ForkDraftSender;
  const result = yield* drafts
    .withdrawDraft({ threadId: thread.threadId, requestId: input.requestId })
    .pipe(Effect.mapError((error) => refuse(error.message)));
  return {
    requestId: RuntimeRequestId.make(result.requestId),
    open: false,
  };
});

export const inboxHandlers = {
  t3_ask_user: McpToolAccess.actsAsCaller((input: typeof ask.Type) =>
    Effect.gen(function* () {
      if (input.questions.some(({ task, manualAuth }) => task && !manualAuth))
        yield* refuseInboxTask();
      const { scope } = yield* readThread();
      const requests = yield* ForkOpenRequests;
      const { post, notes, stopWaiting } = scope.thread
        ? yield* followInstead(input.questions)
        : { post: input.questions, notes: [], stopWaiting: Effect.void };
      if (post.length === 0) return { requestIds: [], note: notes.join("\n\n") };
      const related = scope.thread
        ? yield* requests.related({ threadId: scope.thread.threadId, questions: post })
        : [];
      const questions = yield* Effect.forEach(post, ({ media, ...question }) =>
        media
          ? Effect.map(takeMedia(media), (taken) => ({ ...question, media: taken }))
          : Effect.succeed(question),
      );
      const requestIds = yield* record({ type: "ask", questions }, input.clientRequestId);
      yield* stopWaiting;
      if (questions.some((question) => "media" in question)) yield* sweepMedia();
      return {
        requestIds,
        note: [
          ...notes,
          `${notes.length ? "The other questions are posted" : "Posted"}. Answers arrive as messages. Continue independent work. Silence is not consent.${formatCrossThreadAdvisory(related)}`,
        ].join("\n\n"),
      };
    }),
  ),
  t3_list_requests: McpToolAccess.actsAsCaller(
    (input: {
      readonly requestId?: RuntimeRequestId | undefined;
      readonly elsewhere?: true | undefined;
    }) =>
      Effect.gen(function* () {
        if (input.elsewhere) return { requests: [], elsewhere: yield* listElsewhere() };
        const { projection, threads } = yield* readThread(
          undefined,
          ["turnItems", "runtimeRequests"],
          {
            turnItemTypes: ["user_input_request", "user_message", "comma_draft", "secret_request"],
          },
        );
        const commitments = availableTaskCommitments(projection).filter(
          (c) => !input.requestId || c.itemId === "item:" + input.requestId,
        );
        const recentAnswers = recentInboxAnswers(
          projection.thread.id,
          projection.turnItems,
          input.requestId,
        );
        const available = {
          ...(commitments.length ? { commitments } : {}),
          ...(recentAnswers.length ? { recentAnswers } : {}),
        };
        if (input.requestId?.startsWith("fork:inbox:")) {
          const item = projection.turnItems.find(
            (t) => t.type === "user_input_request" && t.requestId === input.requestId,
          );
          if (
            item?.type === "user_input_request" &&
            !item.forkReopenedAs &&
            item.status === "completed" &&
            item.questionAnswer &&
            item.questions[0]?.forkRevision
          ) {
            const tid = projection.thread.id;
            const runId = item.forkWork
              ? null
              : (yield* threads.getThreadShell(tid).pipe(Effect.mapError(dispatchFailure)))
                  ?.activeRunId;
            const items = runId
              ? (yield* threads
                  .getThreadRecords(tid, ["turnItems"], {
                    turnItemRunId: runId,
                    turnItemTypes: ["file_change", "command_execution"],
                  })
                  .pipe(Effect.mapError(dispatchFailure))).turnItems
              : [];
            return {
              ...available,
              requests: [],
              answered: {
                revision: item.questions[0].forkRevision,
                work: item.forkWork,
                eligible: items.flatMap((t) => inboxEvidence(item, t) ?? []).slice(-8),
              },
            };
          }
        }
        const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
        const open = new Set(
          projection.runtimeRequests.filter((r) => r.status === "pending").map((r) => r.id),
        );
        const reported =
          !input.requestId && projection.thread.botId
            ? (projection.thread.botReport?.items ?? []).map(
                ({ quiet: _quiet, since: _since, snoozedUntil, ...item }) => ({
                  ...item,
                  ...(snoozedUntil && Date.parse(snoozedUntil) > nowMs ? { snoozedUntil } : {}),
                }),
              )
            : [];
        const recentMessages = input.requestId
          ? []
          : recentUserMessages(projection.thread.id, projection.turnItems);
        const drafts = draftsToHandle(projection.turnItems, input.requestId, nowMs);
        const secrets = openSecretCards(projection.turnItems, nowMs).filter(
          (card) => !input.requestId || card.requestId === input.requestId,
        );
        const feedback = input.requestId ? [] : yield* (yield* ForkFeedback).recent;
        const updates = input.requestId ? [] : recentUpdates(projection.thread.botReport);
        const waitingFor = input.requestId
          ? []
          : (yield* (yield* ForkOpenRequests).followedBy(projection.thread.id)).map(
              ({ asker, item }) => ({
                pullRequest: askedPullRequest(item) ?? "",
                thread: asker,
                question: item.questions[0]!.question,
              }),
            );
        return {
          ...available,
          ...(secrets.length ? { secrets } : {}),
          ...(updates.length ? { updates } : {}),
          ...(waitingFor.length ? { waitingFor } : {}),
          ...(drafts.length ? { drafts } : {}),
          ...(recentMessages.length ? { recentMessages } : {}),
          ...(feedback.length ? { feedback } : {}),
          ...(reported.length ? { reported } : {}),
          requests: projection.turnItems.flatMap((item) => {
            if (
              item.type !== "user_input_request" ||
              !open.has(item.requestId) ||
              (input.requestId && input.requestId !== item.requestId)
            )
              return [];
            const q = item.questions[0];
            return q?.forkRevision
              ? [
                  {
                    requestId: item.requestId,
                    revision: q.forkRevision,
                    question: q.question,
                    header: q.header,
                    ...(q.forkContext ? { context: q.forkContext } : {}),
                    ...(q.options ? { options: q.options } : {}),
                    ...(q.multiSelect ? { multiSelect: true } : {}),
                    ...(q.forkSignInInstanceId ? { signInInstanceId: q.forkSignInInstanceId } : {}),
                    ...(q.forkReportDue ? { due: q.forkReportDue } : {}),
                    ...(q.forkSnoozedUntil && Date.parse(q.forkSnoozedUntil) > nowMs
                      ? { snoozedUntil: q.forkSnoozedUntil }
                      : {}),
                    ...(q.forkPreparedAction ? { preparedAction: q.forkPreparedAction } : {}),
                    ...(q.forkManualAuth ? { manualAuth: true } : {}),
                    ...(q.forkTask ? { task: true } : {}),
                    ...(q.forkReportItemId ? { reportItemId: q.forkReportItemId } : {}),
                    ...(q.forkThreadId ? { startedThreadId: q.forkThreadId } : {}),
                    ...(q.forkFacts ? { facts: q.forkFacts } : {}),
                    ...(unansweredWords(item) ? { unanswered: unansweredWords(item)! } : {}),
                  },
                ]
              : [];
          }),
        };
      }),
  ),
  t3_show_request: McpToolAccess.actsAsCaller(
    ({ requestIds }: { readonly requestIds: ReadonlyArray<RuntimeRequestId> }) =>
      showRequests(requestIds),
  ),
  t3_update_request: McpToolAccess.actsAsCaller((input: typeof Update.Type, activeRunId) =>
    Effect.gen(function* () {
      if (input.sendDraft) return yield* sendDraft(input, activeRunId);
      if (
        isDraftKey(input.requestId) &&
        input.withdrawReason !== undefined &&
        !input.replacement &&
        !input.settledAs &&
        !input.work
      ) {
        return yield* withdrawDraft(input);
      }
      if (isForkSecretCardId(input.requestId)) return yield* withdrawSecretCard(input);
      const { sendDraft: _send, replacement, ...change } = input;
      const media = replacement?.media && (yield* takeMedia(replacement.media));
      yield* record({
        ...change,
        ...(replacement ? { replacement: { ...replacement, media } } : {}),
        type: "update",
      });
      if (media) yield* sweepMedia();
      return {
        requestId: input.requestId,
        open: input.withdrawReason === undefined && input.settledAs === undefined && !input.work,
      };
    }),
  ),
};
