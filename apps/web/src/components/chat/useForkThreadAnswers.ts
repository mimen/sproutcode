import { useAtomValue } from "@effect/atom-react";
import { forkBotDraftClarificationMessage } from "@t3tools/client-runtime/state/fork-bots";
import { choiceWithWords, sendsChoice } from "@t3tools/client-runtime/state/fork-answering";
import {
  forkInboxExchange,
  type ForkInboxTalkItem,
} from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  forkInboxEntryId,
  forkInboxTalkId,
  forkInboxVersionId,
  type ForkInboxEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkWindows } from "@t3tools/client-runtime/state/fork-calendar";
import type { ForkShown } from "@t3tools/client-runtime/state/fork-shown-requests";
import type {
  ForkInboxDraftItem,
  ForkInboxQuestionItem,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  forkPressedRequests,
  forkThreadDraftEntry,
  forkThreadEntry,
  forkThreadQuestionItem,
  isForkQuestionWithAgent,
} from "@t3tools/client-runtime/state/fork-thread-answers";
import {
  questionAnswerModel,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import { staysWithBot } from "@t3tools/contracts/forkInbox";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import { useEffect } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { usePendingUserInputAnswers } from "../../questionAttachments";
import type { PendingUserInput } from "../../session-logic";
import { useThreadStructureValue } from "../../state/entities";
import { readForkInboxRow, rereadForkInboxItem, useForkInboxItem } from "../../state/forkInbox";
import { inboxSession } from "../inbox/inboxSession";
import { useInboxActions } from "../inbox/useInboxActions";
import { readForkAnswerFiles } from "./forkAnswerFiles";
import {
  moveReplyToMessage,
  requestHoldsText,
  useSentAnswers,
  writeReply,
} from "./forkQuestionDrafts";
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

/** A thread's question as its Inbox entry, whether or not the list has been read yet. */
const entryOf = (threadRef: ScopedThreadRef, request: PendingUserInput) =>
  forkThreadEntry(threadRef, request, readForkInboxRow({ ...threadRef, key: request.requestId }));

/**
 * Answers a thread's questions the way the Inbox does: what is sent leaves the open ones now, can be
 * undone for a moment, outlives the app, and comes back with the reason when it did not go through.
 */
export function useForkThreadAnswers(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly loaded: boolean;
  readonly inline: readonly PendingUserInput[];
  /** The thread's own open drafts, whose requests are among `inline`. */
  readonly drafts: readonly ForkInboxDraftItem[];
  /** Requests of other threads. Their words wait here, and everything else names their thread. */
  readonly shown: readonly ForkShown[];
  readonly attached: PendingUserInput | null;
  readonly savedModel: ModelSelection | undefined;
}) {
  const { threadRef, loaded, inline, drafts, shown, attached } = input;
  const actions = useInboxActions();
  const session = useAtomValue(inboxSession.stateAtom);
  const accepted = useSentAnswers();
  const items = useThreadStructureValue(loaded ? threadRef : null, selectForkOpenQuestions);

  const shownOf = (requestId: string) =>
    shown.find(({ request }) => request?.requestId === requestId);
  const draftOf = (requestId: string) => drafts.find(({ id }) => String(id) === requestId);
  /** The thread that asked. */
  const ownerOf = (requestId: string): ScopedThreadRef | null => {
    const other = threadRef && shownOf(requestId);
    return other
      ? { environmentId: threadRef.environmentId, threadId: other.ref.threadId }
      : threadRef;
  };
  const entryFor = (request: PendingUserInput): ForkInboxEntry | null => {
    const owner = ownerOf(request.requestId);
    if (!owner || !threadRef) return null;
    const other = shownOf(request.requestId);
    const draft = draftOf(request.requestId);
    if (!other && draft) {
      const listed = readForkInboxRow({ ...owner, key: draft.id });
      return forkThreadDraftEntry(owner, draft, request.createdAt, listed);
    }
    if (!other) return entryOf(owner, request);
    return other.item?.type === "comma_draft" && other.entry
      ? other.entry
      : { ...entryOf(owner, request), answeredIn: threadRef.threadId };
  };
  const loadedItem = (requestId: RuntimeRequestId): ForkInboxTalkItem | undefined =>
    shownOf(requestId)?.item ??
    draftOf(requestId) ??
    items.find((item) => item.requestId === requestId);
  /** An old question can be open while the page of history it is on is not loaded. */
  const itemOf = (request: PendingUserInput): ForkInboxTalkItem =>
    loadedItem(request.requestId) ?? forkThreadQuestionItem(threadRef!, request);
  const versionOf = (request: PendingUserInput) => {
    const entry = entryFor(request);
    return entry ? forkInboxVersionId(entry) : "";
  };
  const talkIdOf = (request: PendingUserInput) =>
    threadRef &&
    forkInboxTalkId({
      ...ownerOf(request.requestId)!,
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
    const id = `${forkInboxEntryId({ ...ownerOf(requestId)!, key: requestId })}\n`;
    return (
      accepted[userInputDraftKey(environmentId, threadId, requestId as RuntimeRequestId)] ===
        true || [...session.closed].some((closed) => closed.startsWith(id))
    );
  };
  const isWithAgent = (request: PendingUserInput) =>
    isForkQuestionWithAgent(loadedItem(request.requestId), talkIdOf(request), session.outgoing);

  const entry = attached && loaded ? entryFor(attached) : null;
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

  const answer = (
    request: PendingUserInput,
    answers: ProviderUserInputAnswers,
    pick: ModelSelection | undefined,
    prepare: () => ReturnType<ReturnType<typeof readForkAnswerFiles>["prepare"]>,
  ) => {
    // The model picked here is for this thread, and another one goes on with its own.
    const model = shownOf(request.requestId)
      ? {}
      : questionAnswerModel(request, input.savedModel, pick);
    actions.answer(
      entryFor(request)!,
      request.requestId,
      async () => {
        const prepared = await prepare();
        return "error" in prepared ? prepared : { ...prepared, ...model };
      },
      answers,
    );
  };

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
    pressed: threadRef ? forkPressedRequests(session.submitted, threadRef, inline, versionOf) : "",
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
      const subject = entryFor(request)!;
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
      const item = itemOf(request);
      // Whatever is said about a draft goes to its agent. Only its own button sends it.
      const draft = item.type === "comma_draft" ? item : null;
      // It stays with its bot until the answer is in the calendar.
      const pressed = !draft && both && staysWithBot(question) ? picked[0] : undefined;
      const said = (draft || pressed) && both ? choiceWithWords(picked, words) : words;
      if (!draft && !pressed) {
        if (both && words.trim()) answers = { [question.id]: choiceWithWords(picked, words) };
        if (task?.done || both || !requestHoldsText(threadRef, request) || answersWords(request)) {
          answer(request, answers, pick, () => files.prepare(draftKey, stored, answers));
          return true;
        }
      }
      const prepare = async () => {
        const prepared = await files.prepare(draftKey, stored, { [question.id]: said });
        if ("error" in prepared) return prepared;
        const whole = prepared.answers[question.id];
        return {
          text: typeof whole === "string" ? whole : said,
          attachments: prepared.attachmentsByQuestionId?.[question.id] ?? [],
        };
      };
      const clear = () => {
        files.clear();
        const now = usePendingUserInputAnswers.getState()[draftKey]?.[question.id]?.customAnswer;
        if ((now ?? "") !== words) return;
        if (draft || pressed) usePendingUserInputAnswers.setState({ [draftKey]: {} });
        else writeReply(threadRef, request.requestId, question, "");
      };
      if (draft && answersWords(request))
        actions.reply(
          subject,
          async () => {
            const prepared = await prepare();
            return "error" in prepared
              ? prepared
              : { ...prepared, text: forkBotDraftClarificationMessage(draft, prepared.text) };
          },
          clear,
        );
      else actions.say(subject, item, said, prepare, clear, undefined, pressed);
      return true;
    },
    /** Approves the version there is now, as that option says. Nothing else goes along. */
    ship(request: PendingUserInput, label: string, pick: ModelSelection | undefined) {
      if (!threadRef || isGone(request.requestId) || isWithAgent(request)) return;
      const answers = { [request.questions[0]!.id]: label };
      answer(request, answers, pick, async () => ({ answers }));
    },
    /** The request with its days, which a thread never carries. Null until it is read. */
    openedOf: (request: PendingUserInput) =>
      request.requestId === attached?.requestId && detail?.item?.type === "user_input_request"
        ? detail.item
        : null,
    /** The days a draft is about, which only its opened item has. */
    daysOf: (request: PendingUserInput) =>
      request.requestId === attached?.requestId ? detail?.days : undefined,
    /** Accepts an invite by one of its buttons. Nothing typed goes along. */
    accept(request: PendingUserInput, label: string) {
      if (!threadRef || isGone(request.requestId) || isWithAgent(request)) return;
      if (!request.questions[0]?.forkFacts?.accepts?.includes(label)) return;
      const said = { text: label, attachments: [] };
      const draftKey = userInputDraftKey(
        threadRef.environmentId,
        threadRef.threadId,
        request.requestId,
      );
      // Whatever else was picked is answered with it, and must not go out later.
      const clear = () => usePendingUserInputAnswers.setState({ [draftKey]: {} });
      actions.say(entryFor(request)!, itemOf(request), label, said, clear, undefined, label);
    },
    offerTimes(request: PendingUserInput, windows: ForkWindows, labels: readonly string[]) {
      const item = itemOf(request);
      if (item.type !== "user_input_request" || isGone(request.requestId) || isWithAgent(request))
        return;
      actions.offerTimes(entryFor(request)!, item, windows, labels);
    },
    /** Sends the message as it is on screen, with the Inbox's own send. */
    sendDraft(request: PendingUserInput, action: ForkCommaDraftAction) {
      const item = itemOf(request);
      if (item.type !== "comma_draft" || isGone(request.requestId) || isWithAgent(request)) return;
      actions.sendDraft(entryFor(request)!, item, action);
    },
    /** False for a provider's form. */
    dismiss(requestId: RuntimeRequestId) {
      const request = inline.find((one) => one.requestId === requestId);
      if (!threadRef || !request) return false;
      if (!isGone(requestId) && !isWithAgent(request))
        actions.dismiss(entryFor(request)!, itemOf(request));
      return true;
    },
    versionOf,
    entryOf: entryFor,
    ownerOf,
    /** Whether another thread asked it. */
    isShown: (requestId: string) => shownOf(requestId) !== undefined,
    /** The id another thread's request was shown with. Its agent can have replaced a draft since. */
    shownAs: (requestId: string) => shownOf(requestId)?.ref.requestId ?? null,
    /** Reads one of another thread again, after something was done to it here. */
    reread(requestId: string) {
      const other = shownOf(requestId);
      if (!threadRef || !other) return;
      const { environmentId } = threadRef;
      for (const key of new Set<string>([requestId, other.ref.requestId]))
        rereadForkInboxItem({ environmentId, threadId: other.ref.threadId, key });
    },
    /** Takes one of another thread off this one. */
    remove(request: PendingUserInput) {
      const other = shownOf(request.requestId);
      if (!threadRef || !other) return;
      // Words typed for it have no other place to be found again.
      if (requestHoldsText(threadRef, request)) moveReplyToMessage(threadRef, request.requestId);
      void actions.hideFrom(threadRef, other.ref.requestId);
    },
  };
}
