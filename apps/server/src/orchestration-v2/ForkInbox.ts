import {
  forkInboxRequestId,
  type ForkInboxSnooze,
  type ForkInboxCommand,
  type ForkInboxQuestion,
} from "@t3tools/contracts/forkInbox";
import {
  forkInboxFacts,
  forkReplyLink,
  ForkReplyConversationId,
  withForkFacts,
  withForkPayment,
  type ForkInboxFacts,
} from "@t3tools/contracts/forkInboxFacts";
import {
  forkPayOptions,
  readForkAmount,
  readForkInboxPayment,
} from "@t3tools/contracts/forkInboxPayment";
import { forkShipOptions } from "@t3tools/contracts/forkInboxPullRequest";
import {
  forkBotItemDueMs,
  forkBotResolution,
  type ForkBotItem,
  resolveForkBotItems,
} from "@t3tools/contracts/forkBots";
import { CommandId, type ThreadId, NodeId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import type {
  OrchestrationV2Command,
  OrchestrationV2ThreadProjection,
  OrchestrationV2DomainEvent,
  OrchestrationV2ExecutionNode,
  OrchestrationV2RuntimeRequest,
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { askAgain } from "./ForkInboxAgain.ts";
import { calendarOptions, readCalendar, withoutCalendar } from "./ForkInboxCalendar.ts";
import { readClash } from "./ForkInboxClash.ts";
import { inviteOptions, onlyFromScheduler, readInvite } from "./ForkInboxInvite.ts";
import { forkAcceptLabels } from "@t3tools/contracts/forkInvite";
import { duplicateInboxQuestion } from "./ForkInboxDecisions.ts";
import {
  answerDraftTalk,
  findTalkItem,
  isDraftKey,
  settlingWords,
  withHandledTalk,
} from "./ForkInboxTalk.ts";
import { taskGate } from "./ForkTaskGate.ts";
import { settleUpdateTalk, isForkUpdateKey } from "./ForkUpdateTalk.ts";
import type { ProviderSessionManagerV2Shape } from "./ProviderSessionManager.ts";
import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

const isReplyConversationId = Schema.is(ForkReplyConversationId);

const activeSnooze = (until: string | null | undefined, nowMs: number) =>
  until && Date.parse(until) > nowMs ? until : undefined;

const stripRecommendedSuffix = (title: string) => title.replace(/\s*\(recommended\)[.!]?$/i, "");

const inheritsTaskTitle = (prior: string, next: string) =>
  prior === next ||
  (stripRecommendedSuffix(prior) !== prior && stripRecommendedSuffix(prior) === next);

/** As asked, or as a revision has it, whose payment is checked here alone. */
type QuestionInput = Omit<typeof ForkInboxQuestion.Type, "payment"> & {
  readonly payment?: Parameters<typeof readForkInboxPayment>[0] | undefined;
};

// Answers are keyed by question id. Changing it on revision rejects stale submissions
// even on clients that predate the Inbox.
const question = Effect.fn("ForkInbox.question")(function* (
  input: QuestionInput,
  revision: number,
  gate: ReturnType<typeof taskGate>,
  previous?: {
    readonly title: string;
    readonly task?: boolean | undefined;
    readonly manualAuth?: boolean | undefined;
    readonly claim?: string | undefined;
    readonly facts?: ForkInboxFacts | undefined;
    readonly due?: string | undefined;
    readonly calendar?: OrchestrationV2UserInputQuestion["forkCalendar"];
    readonly invite?: OrchestrationV2UserInputQuestion["forkInvite"];
    readonly clash?: OrchestrationV2UserInputQuestion["forkClash"];
    readonly options?: OrchestrationV2UserInputQuestion["options"] | undefined;
  },
  cameBack = false,
) {
  const {
    context,
    signInInstanceId,
    reportItemId,
    task = previous?.task ?? false,
    manualAuth = task && previous?.manualAuth,
    commitment,
    preparedAction,
    due,
    header,
    question: text,
    options: given,
    multiSelect,
    calendar: read,
    replyConversationId,
    payment: paid,
    amount: figure,
    ...facts
  } = input;
  // Kept apart from the options, whose shape is upstream's.
  const words = given.flatMap((option) => (option.words ? [option.label] : []));
  const options = given.map(({ words: _words, ...option }) => option);
  if (words.some((label) => facts.pullRequest?.ships.includes(label)))
    return yield* Effect.fail("An option that ships takes no words.");
  const now = DateTime.toEpochMillis(yield* DateTime.now);
  if (facts.afterDue && !(due ?? previous?.due))
    return yield* Effect.fail("afterDue says what happens after a date. Pass due with it.");
  if (due && forkBotItemDueMs(due) <= now)
    return yield* Effect.fail(
      "That due date has passed. Ask what should happen now, or leave the date out.",
    );
  if (preparedAction && !manualAuth)
    return yield* Effect.fail("A prepared command requires manualAuth:true and task:true.");
  if (preparedAction?.expiresAt && Date.parse(preparedAction.expiresAt) <= now)
    return yield* Effect.fail("Prepare a fresh action. This one has expired.");
  if (manualAuth && !task) return yield* Effect.fail("Manual authentication requires a task.");
  if (task && (options.length || multiSelect || signInInstanceId)) {
    return yield* Effect.fail(
      "A task requires empty options, no multi-select and no provider sign-in.",
    );
  }
  if (read?.invite && (task || signInInstanceId || multiSelect))
    return yield* Effect.fail("An invite stands alone. Its options are what else they can answer.");
  const moves = read?.moves?.length ? read : undefined;
  if (moves && (task || signInInstanceId || multiSelect))
    return yield* Effect.fail("A clash stands alone. Its options are the ways out of it.");
  if (read && !read.invite && !moves && (task || signInInstanceId || options.length))
    return yield* Effect.fail(
      "With calendar, leave options empty. T3 lists the times itself, and it is no task or sign-in.",
    );
  // Asked something else on it, the week stays. Options of its own make it another question.
  const invite = read?.invite
    ? yield* readInvite(read, read.invite, now)
    : read || options.length || task
      ? undefined
      : previous?.invite;
  const clash = moves
    ? yield* readClash(moves, options, now)
    : !read && !task && sameLabels(options, previous?.options)
      ? previous?.clash
      : undefined;
  const calendar =
    invite || clash
      ? undefined
      : read
        ? yield* readCalendar(read, now)
        : options.length || task
          ? undefined
          : previous?.calendar;
  const inherited =
    previous?.task && !previous.manualAuth && inheritsTaskTitle(previous.title, text);
  const claim =
    task && !inherited && (!manualAuth || commitment)
      ? yield* gate.claim(text, commitment)
      : undefined;
  // A revision keeps what its bot did not restate. A title names the old wording, so it goes with it.
  const {
    title: _title,
    replySince: _since,
    replyConversationId: _id,
    pullRequest: before,
    words: _words,
    accepts: _accepts,
    reports: _reports,
    payment: paidBefore,
    amount: figureBefore,
    ...kept
  } = previous?.facts ?? {};
  // Other options make it another question, so the pull request goes with the old ones.
  const named =
    facts.pullRequest ??
    (before && !task && !read && (options.length === 0 || sameLabels(options, previous?.options))
      ? { ...before, ships: before.ships ?? [] }
      : undefined);
  if (named && (task || signInInstanceId || read || multiSelect))
    return yield* Effect.fail("A pull request stands alone. Ask anything else apart.");
  const ship = named && forkShipOptions(options, named.ships);
  if (ship === null)
    return yield* Effect.fail("pullRequest.ships names an option this request does not offer.");
  if (ship && ship.options.length > 4)
    return yield* Effect.fail("Give at most 3 options with pullRequest. T3 adds Not yet.");
  const pullRequest = named && ship && { ...named, ships: ship.ships };
  const since = pullRequest?.since;
  if (since && !cameBack && !before?.since)
    return yield* Effect.fail("since is only for bringing back one the user approved.");
  const isOther =
    task || Boolean(signInInstanceId || calendar || invite || clash || pullRequest) || multiSelect;
  if (paid && isOther)
    return yield* Effect.fail("A payment stands alone. Ask anything else apart.");
  const payment = paid
    ? readForkInboxPayment(paid)
    : isOther || (facts.category ?? "payment") !== "payment"
      ? undefined
      : paidBefore;
  if (typeof payment === "string") return yield* Effect.fail(payment);
  const payOptions = payment && forkPayOptions(payment, options);
  if (payOptions === null)
    return yield* Effect.fail(
      "An option names another amount than the payment. T3 adds the one that pays. Ask for another amount as its own payment.",
    );
  if (payOptions && payOptions.length > 12)
    return yield* Effect.fail("Give at most 11 options with payment. T3 adds the one that pays.");
  const amount =
    payment || (facts.category ?? "money") !== "money"
      ? undefined
      : figure
        ? readForkAmount(figure)
        : figureBefore;
  if (amount === null)
    return yield* Effect.fail(
      "amount is one figure with its unit: 850.00 USD, +200 USD or 6 hours.",
    );
  const forkFacts = {
    ...kept,
    ...(previous?.title === text && previous.facts?.title ? { title: previous.facts.title } : {}),
    ...forkInboxFacts({ ...facts, pullRequest, words: words.length ? words : undefined }),
    ...forkReplyLink(replyConversationId, previous?.facts, now),
    ...(calendar || invite || clash ? { category: "date" } : {}),
    ...(invite ? { accepts: forkAcceptLabels(invite) } : {}),
    ...(clash ? { reports: true as const } : {}),
    ...(payment ? { payment, category: "payment" } : {}),
    ...(amount ? { amount } : {}),
    ...(claim?.agreedAt ? { agreedAt: claim.agreedAt } : {}),
  };
  return {
    header,
    question: text,
    options: calendar
      ? calendarOptions(calendar)
      : invite
        ? inviteOptions(invite, options)
        : (ship?.options ?? payOptions ?? options),
    ...(invite ? { forkInvite: invite } : {}),
    ...(clash ? { forkClash: clash } : {}),
    ...(calendar
      ? { forkCalendar: calendar, multiSelect: true }
      : multiSelect === undefined
        ? {}
        : { multiSelect }),
    ...(due ? { forkReportDue: due } : {}),
    ...(Object.keys(forkFacts).length ? { forkFacts } : {}),
    ...(claim
      ? { forkTaskClaim: claim.key }
      : inherited && task && !manualAuth && previous.claim
        ? { forkTaskClaim: previous.claim }
        : {}),
    ...(preparedAction ? { forkPreparedAction: preparedAction } : {}),
    ...(manualAuth ? { forkManualAuth: true } : {}),
    ...(task ? { forkTask: true, allowCustomAnswer: true } : {}),
    ...(reportItemId ? { forkReportItemId: reportItemId } : {}),
    ...(signInInstanceId ? { forkSignInInstanceId: signInInstanceId } : {}),
    id: `decision-${revision}`,
    forkContext: withForkPayment(
      withForkFacts(
        since ? `**Since your approval:** ${since}\n\n${context}` : context,
        forkFacts.facts,
      ),
      payment,
    ),
    forkRevision: revision,
  };
});

const sameLabels = (
  a: ReadonlyArray<{ readonly label: string }>,
  b: ReadonlyArray<{ readonly label: string }> | undefined,
) => a.length === b?.length && a.every(({ label }, index) => label === b[index]?.label);

// Snoozing changes presentation only. The original request and its revision stay answerable.
export const snoozeInbox = Effect.fn("ForkInbox.snooze")(function* (
  command: ForkInboxSnooze,
  store: Pick<ProjectionStoreV2Shape, "getRuntimeResponseContext">,
) {
  const { threadId, requestId, revision, snoozedUntil } = command;
  const { node, item, request } = yield* store.getRuntimeResponseContext(threadId, requestId);
  if (
    !node ||
    node.threadId !== threadId ||
    request?.status !== "pending" ||
    request.responseCapability.type !== "message" ||
    item?.type !== "user_input_request" ||
    item.threadId !== threadId ||
    item.requestId !== requestId ||
    !requestId.startsWith("fork:inbox:") ||
    item.questions.length !== 1 ||
    item.questions[0]?.forkRevision !== revision
  )
    return yield* Effect.fail("This question changed or closed. Check the current revision.");
  const now = yield* DateTime.now;
  const until = activeSnooze(snoozedUntil, DateTime.toEpochMillis(now));
  const { forkSnoozedUntil: _cleared, ...questionRest } = item.questions[0];
  return {
    type: "turn-item.updated" as const,
    threadId,
    nodeId: node.id,
    ...(node.runId ? { runId: node.runId } : {}),
    occurredAt: now,
    payload: {
      ...item,
      questions: [until ? { ...questionRest, forkSnoozedUntil: until } : questionRest],
      updatedAt: now,
    },
  };
});

const named = (value: string | undefined) => value?.trim().toLowerCase();
const GENERIC_HEADER = /^(?:question|decision|option|answer|follow-?up)(?:\s+\d+)?$/i;
/** The same decision in other words: its question, its title, or a header that says something. */
const sameSubject = (
  asked: OrchestrationV2UserInputQuestion,
  input: typeof ForkInboxQuestion.Type,
) =>
  named(asked.question) === named(input.question) ||
  (input.title !== undefined && named(asked.forkFacts?.title) === named(input.title)) ||
  (!GENERIC_HEADER.test(input.header.trim()) && named(asked.header) === named(input.header));

type Ask = Extract<ForkInboxCommand["change"], { type: "ask" }>;

/** Each try copies its files anew, so what they are and not which copy tells one question from another. */
export const withoutCopies = <Q extends Pick<typeof ForkInboxQuestion.Type, "media">>(
  question: Q,
) =>
  question.media
    ? {
        ...question,
        media: question.media.map(({ attachmentId, ...piece }) =>
          piece.type === "file" ? piece : { ...piece, attachmentId },
        ),
      }
    : question;

// Key each question as if submitted alone. Reordering or retrying a subset must
// preserve the original request, including its revisions and terminal state.
export function inboxRequestIds(threadId: ThreadId, commandId: CommandId, ask: Ask) {
  const counts = new Map<string, number>();
  return ask.questions.map((q, index) => {
    if (!ask.clientRequestId) return forkInboxRequestId(commandId, index);
    const id = CommandId.make(
      "fork:ask:" +
        canonicalJsonDigest([
          threadId,
          ask.clientRequestId,
          { type: "ask", questions: [withoutCopies(q)] },
        ]),
    );
    const occurrence = counts.get(id) ?? 0;
    counts.set(id, occurrence + 1);
    return forkInboxRequestId(id, occurrence);
  });
}

// Keep command text and output out of the Inbox. A successful exit only
// establishes the command result. The relation to the decision is the agent's.
export function inboxEvidence(
  question: OrchestrationV2TurnItem,
  work: OrchestrationV2TurnItem | null,
) {
  if (
    question.type !== "user_input_request" ||
    !question.requestId.startsWith("fork:inbox:") ||
    !question.questions[0]?.forkRevision ||
    question.status !== "completed" ||
    !question.completedAt ||
    question.questionAnswer?.requestId !== question.requestId ||
    !work ||
    work.threadId !== question.threadId ||
    work.status !== "completed" ||
    !work.startedAt ||
    !work.completedAt ||
    DateTime.toEpochMillis(work.completedAt) < DateTime.toEpochMillis(work.startedAt) ||
    DateTime.toEpochMillis(work.startedAt) <= DateTime.toEpochMillis(question.completedAt) ||
    (work.type !== "file_change" &&
      !(
        work.type === "command_execution" &&
        work.exitCode === 0 &&
        !work.outputIndicatesFailure &&
        !work.monitor
      ))
  )
    return undefined;
  return { itemId: work.id, kind: work.type, at: DateTime.formatIso(work.completedAt) };
}

export const recordInbox = Effect.fn("ForkInbox.record")(function* (
  command: ForkInboxCommand,
  store: Pick<
    ProjectionStoreV2Shape,
    | "pendingReportItems"
    | "getTurnItem"
    | "getThreadRecords"
    | "getThread"
    | "getRunningTurnContext"
    | "getRuntimeResponseContext"
    | "getNextTurnItemOrdinal"
  >,
  sessions: Pick<ProviderSessionManagerV2Shape, "ownsMcpCredential">,
) {
  const { threadId, change } = command;
  const { run, providerThread, providerTurn } = yield* store.getRunningTurnContext(threadId);
  if (
    !run?.rootNodeId ||
    !providerTurn ||
    !providerThread?.providerSessionId ||
    !(yield* sessions.ownsMcpCredential(
      providerThread.providerSessionId,
      threadId,
      command.session,
    ))
  ) {
    return yield* Effect.fail("The requesting session is no longer running.");
  }
  const calendars =
    change.type === "ask"
      ? change.questions.map(({ calendar }) => calendar)
      : [change.replacement?.calendar];
  if (calendars.some((calendar) => calendar?.invite || calendar?.moves?.length))
    yield* onlyFromScheduler((yield* store.getThread(threadId)).botId, calendars);
  const now = yield* DateTime.now;
  const events: Omit<OrchestrationV2DomainEvent, "id">[] = [];
  const forkAuthor = { driver: providerThread.driver, at: DateTime.formatIso(now) };
  function record(
    node: OrchestrationV2ExecutionNode,
    request: OrchestrationV2RuntimeRequest,
    item: OrchestrationV2TurnItem,
  ) {
    const base = {
      threadId,
      nodeId: node.id,
      ...(node.runId ? { runId: node.runId } : {}),
      occurredAt: now,
    };
    events.push(
      { ...base, type: "node.updated", payload: node },
      { ...base, type: "turn-item.updated", payload: item },
      { ...base, type: "runtime-request.updated", payload: request },
    );
  }
  if (change.type === "update" && isForkUpdateKey(change.requestId))
    return yield* settleUpdateTalk(yield* store.getThread(threadId), change);
  if (change.type === "update" && isDraftKey(change.requestId)) {
    const { replacement, settledAs, withdrawReason, work } = change;
    if (withdrawReason || work || (replacement && settledAs) || !(replacement || settledAs))
      return yield* Effect.fail(
        "On a draft, pass settledAs, or replacement to ask about it. Change its text with t3_comma_draft.",
      );
    if (replacement?.calendar)
      return yield* Effect.fail("A draft shows no calendar. Ask with t3_ask_user instead.");
    const { due: _due, ...asked } = replacement ?? {};
    const thread = yield* store.getThread(threadId);
    const draft = yield* findTalkItem(threadId, change, store);
    const conversationId =
      draft?.type === "comma_draft" &&
      draft.platform !== "gmail" &&
      isReplyConversationId(draft.conversationId)
        ? draft.conversationId
        : undefined;
    if (replacement?.replyConversationId && replacement.replyConversationId !== conversationId)
      return yield* Effect.fail("A draft's question follows its own Comma conversation.");
    return yield* answerDraftTalk(draft?.type === "comma_draft" ? draft : undefined, {
      settledAs,
      ...(replacement
        ? {
            question: {
              ...(yield* question(
                {
                  ...(asked as Omit<typeof replacement, "due">),
                  ...(replacement.replyConversationId === undefined && conversationId
                    ? { replyConversationId: conversationId }
                    : {}),
                  task: false,
                },
                1,
                taskGate(store, thread),
              )),
              forkAuthor,
            },
          }
        : {}),
    });
  }
  if (change.type === "update") {
    const { request, node, item } = yield* store.getRuntimeResponseContext(
      threadId,
      change.requestId,
    );
    if (change.work) {
      if (
        change.replacement ||
        change.withdrawReason ||
        change.settledAs ||
        item?.type !== "user_input_request" ||
        item.threadId !== threadId ||
        item.requestId !== change.requestId ||
        item.questions[0]?.forkRevision !== change.revision ||
        item.forkWork
      )
        return yield* Effect.fail(
          "Link work once to the answered revision, separately from edits.",
        );
      const work = yield* store.getTurnItem({ threadId, itemId: change.work.itemId });
      const evidence = inboxEvidence(item, work);
      if (!evidence || work?.runId !== run.id || work.providerThreadId !== providerThread.id)
        return yield* Effect.fail(
          "Choose completed work from this run that started after the answer.",
        );
      events.push({
        type: "turn-item.updated",
        threadId,
        ...(item.nodeId ? { nodeId: item.nodeId } : {}),
        ...(item.runId ? { runId: item.runId } : {}),
        occurredAt: now,
        payload: {
          ...item,
          forkWork: {
            ...evidence,
            runId: run.id,
            driver: providerThread.driver,
            summary: change.work.summary,
          },
          updatedAt: now,
        },
      });
      return events;
    }
    const approved = item?.type === "user_input_request" ? item.questions[0] : undefined;
    if (
      change.replacement?.pullRequest &&
      approved?.forkRevision === change.revision &&
      item?.type === "user_input_request" &&
      item.forkLanding &&
      !item.forkLanding.endedAs &&
      !item.forkReopenedAs
    ) {
      const { due, ...replacement } = change.replacement;
      const { number, repository, since } = change.replacement.pullRequest;
      const { pullRequest: before } = approved.forkFacts ?? {};
      if (before?.number !== number || before.repository !== repository || !since)
        return yield* Effect.fail(
          "Bring back the same pull request, and say in since what changed after the approval.",
        );
      const thread = yield* store.getThread(threadId);
      const asked = yield* question(
        { ...replacement, ...(due ? { due } : {}) },
        1,
        taskGate(store, thread),
        undefined,
        true,
      );
      return yield* askAgain(
        { ...item, forkLanding: { ...item.forkLanding, broughtBack: true } },
        {
          ...asked,
          forkAuthor,
          ...(approved.forkReportItemId ? { forkReportItemId: approved.forkReportItemId } : {}),
        },
        forkInboxRequestId(command.commandId, 0),
        store,
        now,
      );
    }
    if (
      (change.settledAs || change.withdrawReason) &&
      node?.threadId === threadId &&
      request &&
      request.status !== "pending"
    )
      return yield* Effect.fail(
        "This request is already closed, so nothing was changed. You have nothing left to close.",
      );
    if (
      !node ||
      node.threadId !== threadId ||
      request?.status !== "pending" ||
      request.responseCapability.type !== "message" ||
      item?.type !== "user_input_request" ||
      item.requestId !== change.requestId ||
      !item.requestId.startsWith("fork:inbox:") ||
      item.questions[0]?.forkRevision !== change.revision
    ) {
      return yield* Effect.fail("Question changed or closed. List open requests before updating.");
    }
    const { settledAs, withdrawReason, replacement } = change;
    const kinds = [settledAs, withdrawReason, replacement].filter(Boolean).length;
    if (kinds !== 1)
      return yield* Effect.fail("Pass one of replacement, settledAs or withdrawReason.");
    if (settledAs) {
      const words = settlingWords(item);
      if (!words)
        return yield* Effect.fail(
          "The user has not written about this request. Use replacement or withdrawReason.",
        );
      const { id } = item.questions[0];
      record(
        { ...node, status: "completed", completedAt: now },
        // The reading is the bot's. What the user typed never counts as a pressed answer.
        { ...request, status: "resolved", resolvedAt: now },
        {
          ...withHandledTalk(item, null),
          forkSettledAs: settledAs,
          questionAnswer: {
            requestId: item.requestId,
            answers: { [id]: words.text },
            attachmentsByQuestionId: {},
          },
          status: "completed",
          forkResolvedBy: "agent",
          updatedAt: now,
          completedAt: now,
        },
      );
      return events;
    }
    if (change.replacement && !change.withdrawReason) {
      const previous = item.questions[0];
      const thread = yield* store.getThread(threadId);
      const gate = taskGate(store, thread);
      if (
        change.replacement.reportItemId &&
        previous.forkReportItemId &&
        change.replacement.reportItemId !== previous.forkReportItemId
      )
        return yield* Effect.fail(
          "A revision cannot change which report item the question replaces.",
        );
      const backfilledId =
        !previous.forkReportItemId && change.replacement.reportItemId
          ? change.replacement.reportItemId
          : undefined;
      let backfilledItem: ForkBotItem | undefined;
      if (backfilledId) {
        const pending = yield* store.pendingReportItems(threadId);
        if (pending.has(backfilledId)) {
          return yield* Effect.fail("Use each open report item once in its own bot thread.");
        }
        backfilledItem = thread.botReport?.items?.find((entry) => entry.id === backfilledId);
        if (backfilledItem) {
          const botReport = resolveForkBotItems(
            thread.botReport,
            [forkBotResolution(backfilledItem)],
            now,
          );
          if (botReport) {
            events.push({
              type: "thread.bot-set",
              threadId,
              providerInstanceId: thread.providerInstanceId,
              occurredAt: now,
              payload: { ...thread, botReport },
            });
          }
        }
      }
      const nowMs = DateTime.toEpochMillis(now);
      const { due: replacementDue, ...replacementFields } = change.replacement;
      const reportItemId = previous.forkReportItemId ?? backfilledId;
      const snoozedUntil = activeSnooze(previous.forkSnoozedUntil, nowMs);
      const reportDue =
        replacementDue !== undefined
          ? (replacementDue ?? undefined)
          : (previous.forkReportDue ?? backfilledItem?.due);
      events.push({
        type: "turn-item.updated",
        threadId,
        nodeId: node.id,
        ...(node.runId ? { runId: node.runId } : {}),
        occurredAt: now,
        payload: withHandledTalk(
          {
            ...item,
            forkPriorQuestions: [
              ...(item.forkPriorQuestions ?? []),
              withoutCalendar(item.questions[0]),
            ],
            questions: [
              {
                ...(yield* question(
                  { ...replacementFields, ...(replacementDue ? { due: replacementDue } : {}) },
                  change.revision + 1,
                  gate,
                  {
                    title: previous.question,
                    task: previous.forkTask,
                    manualAuth: previous.forkManualAuth,
                    claim: previous.forkTaskClaim,
                    due: reportDue,
                    calendar: previous.forkCalendar,
                    invite: previous.forkInvite,
                    clash: previous.forkClash,
                    options: previous.options,
                    // Without its date there is nothing left to happen after it.
                    facts: reportDue
                      ? previous.forkFacts
                      : { ...previous.forkFacts, afterDue: undefined },
                  },
                )),
                forkAuthor,
                ...(reportItemId ? { forkReportItemId: reportItemId } : {}),
                ...(snoozedUntil ? { forkSnoozedUntil: snoozedUntil } : {}),
                ...(previous.forkThreadId ? { forkThreadId: previous.forkThreadId } : {}),
                ...(reportDue ? { forkReportDue: reportDue } : {}),
              },
            ],
            updatedAt: now,
          },
          "changed",
        ),
      });
    } else if (change.withdrawReason && !change.replacement) {
      record(
        { ...node, status: "cancelled", completedAt: now },
        { ...request, status: "cancelled", resolvedAt: now },
        {
          ...withHandledTalk(item, null),
          status: "cancelled",
          title: change.withdrawReason,
          forkResolvedBy: "agent",
          updatedAt: now,
          completedAt: now,
        },
      );
    } else return yield* Effect.fail("Supply a replacement or withdrawal reason.");
    return events;
  }

  const promoted = new Map<string, ForkBotItem>();
  const ids = inboxRequestIds(threadId, command.commandId, change);
  const fresh = [];
  for (const [index, input] of change.questions.entries()) {
    const requestId = ids[index]!;
    if (
      change.clientRequestId &&
      (yield* store.getRuntimeResponseContext(threadId, requestId)).request
    )
      continue;
    fresh.push({ input, requestId });
  }
  if (!fresh.length) return events;
  const keys = fresh.flatMap(({ input: q }) => (q.reportItemId ? [q.reportItemId] : []));
  const thread = yield* store.getThread(threadId);
  const gate = taskGate(store, thread);
  if (keys.length) {
    const pending = yield* store.pendingReportItems(threadId);
    for (const id of keys) {
      const item = thread.botReport?.items?.find((entry) => entry.id === id);
      if (!thread.botId || !item || promoted.has(id) || pending.has(id))
        return yield* Effect.fail("Use each open report item once in its own bot thread.");
      promoted.set(id, item);
    }
    const botReport = resolveForkBotItems(
      thread.botReport,
      [...promoted.values()].map(forkBotResolution),
      now,
    );
    if (!botReport) return yield* Effect.fail("The reported items changed. Refresh the queue.");
    events.push({
      type: "thread.bot-set",
      threadId,
      providerInstanceId: thread.providerInstanceId,
      occurredAt: now,
      payload: { ...thread, botReport },
    });
  }
  const { turnItems } = yield* store.getThreadRecords(threadId, ["turnItems"], {
    turnItemTypes: ["user_input_request"],
  });
  const candidates = [...turnItems];
  // What the user wrote about an open request is answered on that request, never beside it.
  const talked = turnItems.flatMap((item) =>
    item.type === "user_input_request" && item.status === "waiting" && item.forkTalk?.awaiting
      ? [item]
      : [],
  );
  for (const { input } of fresh) {
    const same = talked.find(({ questions: [asked] }) => asked && sameSubject(asked, input));
    if (same)
      return yield* Effect.fail(
        `The user just replied to this in ${same.requestId}. Revise that request with t3_update_request.`,
      );
  }
  const ordinal = yield* store.getNextTurnItemOrdinal(threadId);
  for (const [index, { input, requestId }] of fresh.entries()) {
    const source = input.reportItemId ? promoted.get(input.reportItemId) : undefined;
    const current = {
      ...(yield* question(
        input,
        1,
        gate,
        source && {
          title: source.summary,
          task: source.kind === "do",
          manualAuth: source.manualAuth,
          facts: forkInboxFacts(source),
          due: source.due,
        },
      )),
      forkAuthor,
      ...(!input.due && source?.due ? { forkReportDue: source.due } : {}),
      ...(activeSnooze(source?.snoozedUntil, DateTime.toEpochMillis(now))
        ? { forkSnoozedUntil: source!.snoozedUntil! }
        : {}),
    };
    const duplicate = duplicateInboxQuestion(threadId, candidates, current);
    if (duplicate) {
      if (duplicate.ordinal >= ordinal)
        return yield* Effect.fail("Include each question only once in this batch.");
      return yield* Effect.fail(
        `Already ${duplicate.status === "waiting" ? "open" : "answered"}: ${duplicate.requestId}. Check t3_list_requests with that requestId. Revise open questions in place or explain what changed in the new context.`,
      );
    }
    const nodeId = NodeId.make(`node:${requestId}`);
    const shared = {
      threadId,
      runId: run.id,
      providerThreadId: providerThread.id,
      providerTurnId: providerTurn.id,
      nativeItemRef: null,
      startedAt: now,
      completedAt: null,
      status: "waiting" as const,
    };
    const item: OrchestrationV2TurnItem = {
      ...shared,
      id: TurnItemId.make(`item:${requestId}`),
      nodeId,
      parentItemId: null,
      ordinal: ordinal + index,
      title: null,
      updatedAt: now,
      type: "user_input_request",
      requestId,
      questions: [current],
      responseMode: "message",
    };
    candidates.push(item);
    record(
      {
        ...shared,
        id: nodeId,
        parentNodeId: run.rootNodeId,
        rootNodeId: run.rootNodeId,
        kind: "user_input_request",
        countsForRun: false,
        runtimeRequestId: requestId,
        checkpointScopeId: null,
      },
      {
        id: requestId,
        nodeId,
        providerTurnId: providerTurn.id,
        nativeRequestRef: null,
        kind: "user_input",
        status: "pending",
        responseCapability: { type: "message" },
        createdAt: now,
        resolvedAt: null,
      },
      item,
    );
  }
  return events;
});

// The bot report change and the user's message share one commit. A rejected
// dispatch leaves the queue intact, and a competing client sees the new report.
export const settleBotReply = Effect.fn("ForkInbox.settleBotReply")(function* (
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
  thread: OrchestrationV2ThreadProjection["thread"],
) {
  if (
    !thread.botId ||
    !command.forkBotResolutions ||
    command.createdBy !== "user" ||
    command.senderThreadId ||
    command.linkedSender ||
    command.guestMessageId ||
    command.scheduledTaskId ||
    command.notification ||
    command.idleCompaction ||
    !command.text.trim()
  ) {
    return yield* Effect.fail(
      "Only a user reply in the original bot thread can close a queued item.",
    );
  }
  const now = yield* DateTime.now;
  const botReport = resolveForkBotItems(thread.botReport, command.forkBotResolutions, now);
  if (!botReport)
    return yield* Effect.fail(
      "A queued item changed or closed. Check the current report before replying.",
    );
  return {
    type: "thread.bot-set" as const,
    threadId: thread.id,
    providerInstanceId: thread.providerInstanceId,
    occurredAt: now,
    payload: { ...thread, botReport },
  };
});

export function inboxReplyLabel(
  question: OrchestrationV2UserInputQuestion,
  requestId: string,
  approved = false,
  system = false,
) {
  if (!question.forkRevision) return question.question;
  const kind = question.forkSignInInstanceId
    ? "Verified sign-in"
    : question.forkTask
      ? "Task reply"
      : approved
        ? "Approved"
        : system && question.forkFacts?.pullRequest
          ? "Pull request status"
          : question.forkFacts?.pullRequest
            ? "Inbox answer, not an approval"
            : "Inbox answer";
  return `[${kind} · ${question.header} · v${question.forkRevision} · ${requestId}]\n${question.question}`;
}
