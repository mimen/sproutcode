import { useAtomValue } from "@effect/atom-react";
import { choiceWithWords } from "@t3tools/client-runtime/state/fork-answering";
import { forkInboxExchange } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  forkInboxTalkId,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  forkInboxLabel,
  questionAnswerModel,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { forkInboxThreadSource } from "@t3tools/contracts/forkInboxList";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import { useEffect } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { usePendingUserInputAnswers } from "../../questionAttachments";
import type { PendingUserInput } from "../../session-logic";
import { useThreadStructureValue } from "../../state/entities";
import { readForkInboxRow, useForkInboxItem } from "../../state/forkInbox";
import { inboxSession } from "../inbox/inboxSession";
import { useInboxActions } from "../inbox/useInboxActions";
import { readForkAnswerFiles } from "./forkAnswerFiles";
import { requestHoldsText, useSentAnswers, writeReply } from "./forkQuestionDrafts";
import type { ForkTaskClick } from "./forkThreadTask";

const NO_DRAFTS: Record<string, PendingUserInputDraftAnswer> = {};

/** The thread's open questions as the server keeps them, with what was said about each. */
function selectForkOpenQuestions(projection: ThreadStructure | null) {
  return (projection?.visibleTurnItems ?? []).flatMap(({ item }): ForkInboxQuestionItem[] =>
    item.type === "user_input_request" &&
    item.status === "waiting" &&
    item.responseMode === "message" &&
    item.threadId === projection?.thread.id
      ? [item]
      : [],
  );
}

/**
 * Whether a choice goes out with the words typed beside it. "Ship it" approves only as it stands, so
 * words about a pull request go to the agent on their own and approve nothing.
 */
export const sendsChoice = (question: PendingUserInput["questions"][number]) =>
  question.forkFacts?.pullRequest === undefined;

/** What the server's list calls it, for a request the list does not have yet. */
const categoryOf = (question: PendingUserInput["questions"][number] | undefined) =>
  question?.forkSignInInstanceId
    ? "access"
    : question?.forkTask
      ? "task"
      : question?.forkFacts?.pullRequest
        ? "code"
        : question?.forkCalendar
          ? "date"
          : "decision";

/** A thread's question as its Inbox entry, whether or not the list has been read yet. */
function entryOf(threadRef: ScopedThreadRef, request: PendingUserInput): ForkInboxEntry {
  const { environmentId, threadId } = threadRef;
  const key = request.requestId;
  const row = readForkInboxRow({ environmentId, threadId, key });
  return {
    type: "question",
    title: request.questions[0]?.forkFacts?.title ?? forkInboxLabel(request) ?? "",
    category: categoryOf(request.questions[0]),
    botId: forkInboxThreadSource(threadId),
    createdAt: request.createdAt,
    ...row,
    environmentId,
    threadId,
    key,
    // The list can be a version behind. A bot's reported item has none there, only another key.
    ...(row && "reported" in row && row.reported
      ? {}
      : { version: String(request.questions[0]?.forkRevision ?? "") }),
  };
}

/**
 * Answers a thread's questions the way the Inbox does: what is sent leaves the open ones now, can be
 * undone for a moment, outlives the app, and comes back with the reason when it did not go through.
 */
export function useForkThreadAnswers(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly loaded: boolean;
  readonly inline: readonly PendingUserInput[];
  readonly attached: PendingUserInput | null;
  readonly savedModel: ModelSelection | undefined;
}) {
  const { threadRef, loaded, inline, attached } = input;
  const actions = useInboxActions();
  const session = useAtomValue(inboxSession.stateAtom);
  const accepted = useSentAnswers();
  const items = useThreadStructureValue(loaded ? threadRef : null, selectForkOpenQuestions);

  const loadedItem = (requestId: RuntimeRequestId) =>
    items.find((item) => item.requestId === requestId);
  /** An old question can be open while the page of history it is on is not loaded. */
  const itemOf = (request: PendingUserInput) =>
    loadedItem(request.requestId) ??
    ({
      type: "user_input_request",
      threadId: threadRef?.threadId,
      requestId: request.requestId,
      responseMode: "message",
      status: "waiting",
      questions: request.questions,
    } as unknown as ForkInboxQuestionItem);
  const versionOf = (request: PendingUserInput) =>
    threadRef ? forkInboxVersionId(entryOf(threadRef, request)) : "";
  const talkIdOf = (request: PendingUserInput) =>
    threadRef &&
    forkInboxTalkId({
      ...threadRef,
      key: request.requestId,
      talk: loadedItem(request.requestId)?.forkTalk,
    });
  const exchangeOf = (request: PendingUserInput) => {
    const item = loadedItem(request.requestId) ?? null;
    const about = talkIdOf(request);
    return forkInboxExchange(
      item,
      session.outgoing.filter((message) => message.about === about),
    );
  };

  const isGone = (requestId: string) => {
    if (!threadRef) return false;
    const { environmentId, threadId } = threadRef;
    const id = `${forkInboxEntryId({ environmentId, threadId, key: requestId })}\n`;
    return (
      accepted[userInputDraftKey(environmentId, threadId, requestId as RuntimeRequestId)] ===
        true || [...session.closed].some((closed) => closed.startsWith(id))
    );
  };
  /** From the press until the agent is done. The thread can show it arrived before the list does. */
  const isWithAgent = (request: PendingUserInput) => {
    const talk = loadedItem(request.requestId)?.forkTalk;
    const about = talkIdOf(request);
    return (
      talk?.waitingSince !== undefined ||
      session.outgoing.some(
        (message) =>
          message.about === about &&
          (message.phase === "sending" || message.phase === "held") &&
          !talk?.messages.some(({ id }) => id === message.messageId),
      )
    );
  };

  const entry = threadRef && attached && loaded ? entryOf(threadRef, attached) : null;
  // Only this read says whether the server is too old to take words that leave a question open.
  const detail = useForkInboxItem(entry).data;
  const answersWords = (request: PendingUserInput) =>
    request.requestId === attached?.requestId && detail?.item != null && detail.talks !== true;

  const unseen = attached && loadedItem(attached.requestId)?.forkTalk?.news;
  const news = unseen && `${attached.requestId}\n${unseen}`;
  const see = useStableCallback(() => {
    if (entry) void actions.seen(entry);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the server that what the agent said is in front of the user
  useEffect(() => {
    if (news) see();
  }, [news, see]);

  return {
    itemOf,
    exchangeOf,
    /** What the agent did with the user's words, until the user looks. */
    newsOf: (request: PendingUserInput) => loadedItem(request.requestId)?.forkTalk?.news,
    /** Answered, dismissed, or with the agent, as far as the user is concerned. */
    isLeaving: (request: PendingUserInput) => isGone(request.requestId) || isWithAgent(request),
    isWithAgent,
    /** Also for a question that closed, which has no request any more. */
    isGone,
    /** What the user did with it, until the server has it. */
    doneAs: (request: PendingUserInput) =>
      session.submitted.get(versionOf(request))?.kind ??
      (isGone(request.requestId) ? ("answer" as const) : null),
    isHeld: (request: PendingUserInput) =>
      session.pending.some(({ closes, held }) => held && closes.includes(versionOf(request))),
    /** When the user answered or dismissed each request on this device: its id, a tab and the time. */
    pressed: [...session.submitted.values()]
      .filter(({ about }) => {
        const open = inline.find(({ requestId }) => requestId === about.key);
        return (
          about.threadId === threadRef?.threadId &&
          about.environmentId === threadRef.environmentId &&
          // One that is open again, or in another version, is not over.
          (!open || session.submitted.has(versionOf(open)))
        );
      })
      .map(({ about, at }) => `${about.key}\t${at}`)
      .join("\n"),
    /** The answer as it was given here, before the server shows it. */
    answerOf: (request: PendingUserInput) =>
      Object.values(session.submitted.get(versionOf(request))?.answers ?? {})
        .flat()
        .filter((said) => typeof said === "string")
        .join(", "),
    /** Why it came back. */
    errorOf: (request: PendingUserInput) => session.errors.get(versionOf(request)) ?? null,
    /**
     * Sends what was picked or typed. Typed words go to the agent and leave the question open. False
     * for a provider's form, which blocks its run and is sent as one.
     */
    submit(
      request: PendingUserInput,
      answers: ProviderUserInputAnswers,
      task: ForkTaskClick | undefined,
      pick: ModelSelection | undefined,
    ) {
      const question = request.questions[0];
      if (!threadRef || !question || !inline.some((one) => one.requestId === request.requestId))
        return false;
      if (isGone(request.requestId) || isWithAgent(request)) return true;
      const subject = entryOf(threadRef, request);
      const draftKey = userInputDraftKey(
        threadRef.environmentId,
        threadRef.threadId,
        request.requestId,
      );
      const stored = usePendingUserInputAnswers.getState()[draftKey] ?? NO_DRAFTS;
      const files = readForkAnswerFiles(threadRef, request.requestId, [question.id]);
      const picked = normalizeSelectedOptionValues(
        question,
        stored[question.id]?.selectedOptionValues,
      );
      const words = stored[question.id]?.customAnswer ?? "";
      const both = sendsChoice(question) && picked.length > 0;
      if (both && words.trim()) answers = { [question.id]: choiceWithWords(picked, words) };
      if (task?.done || both || !requestHoldsText(threadRef, request) || answersWords(request)) {
        const model = questionAnswerModel(request, input.savedModel, pick);
        actions.answer(
          subject,
          request.requestId,
          async () => {
            const prepared = await files.prepare(draftKey, stored, answers);
            return "error" in prepared ? prepared : { ...prepared, ...model };
          },
          answers,
        );
        return true;
      }
      actions.say(
        subject,
        itemOf(request),
        words,
        async () => {
          const prepared = await files.prepare(draftKey, stored, { [question.id]: words });
          if ("error" in prepared) return prepared;
          const said = prepared.answers[question.id];
          return {
            text: typeof said === "string" ? said : words,
            attachments: prepared.attachmentsByQuestionId?.[question.id] ?? [],
          };
        },
        () => {
          files.clear();
          const now = usePendingUserInputAnswers.getState()[draftKey]?.[question.id]?.customAnswer;
          if (now === words) writeReply(threadRef, request.requestId, question, "");
        },
      );
      return true;
    },
    /** False for a provider's form. */
    dismiss(requestId: RuntimeRequestId) {
      const request = inline.find((one) => one.requestId === requestId);
      if (!threadRef || !request) return false;
      if (!isGone(requestId) && !isWithAgent(request))
        actions.dismiss(entryOf(threadRef, request), itemOf(request));
      return true;
    },
    versionOf,
    entryOf: (request: PendingUserInput) => threadRef && entryOf(threadRef, request),
  };
}
