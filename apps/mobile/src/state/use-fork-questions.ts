import { useAtomValue } from "@effect/atom-react";
import { useIsFocused } from "@react-navigation/native";
import {
  answeringConflict,
  answeringId,
  type AnsweringItem,
  asksWords,
  choiceWithWords,
  lacksWords,
  pickedTags,
  closeAnswering,
  dueToOpen,
  followAnswering,
  openAnswering,
  putAwayIds,
  sendsChoice,
  stepAnswering,
} from "@t3tools/client-runtime/state/fork-answering";
import { isForkCommaDraftSnoozed } from "@t3tools/client-runtime/state/fork-bots";
import {
  forkInboxExchange,
  type ForkInboxTalkItem,
} from "@t3tools/client-runtime/state/fork-inbox-exchange";
import { forkAccepts } from "@t3tools/client-runtime/state/fork-invite";
import { forkItemRequest } from "@t3tools/client-runtime/state/fork-shown-requests";
import {
  type ForkInboxEntry,
  forkInboxTalkId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type {
  ForkInboxDraftItem,
  ForkInboxQuestionItem,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  forkPressedRequests,
  forkThreadQuestionItem,
  forkThreadRequestEntry,
  forkThreadSecretEntry,
  isForkQuestionWithAgent,
} from "@t3tools/client-runtime/state/fork-thread-answers";
import {
  asksForAccess,
  forkItemLead,
  splitForkShips,
  staysOnCard,
  withForkTimes,
  forkItemTopic,
  withoutForkShips,
} from "@t3tools/client-runtime/state/fork-item";
import { normalizeSelectedOptionValues } from "@t3tools/client-runtime/state/pending-user-input";
import {
  type PendingThreadRequests,
  snoozedQuestionUntil,
  splitQuestions,
  takesReply,
  type ThreadPendingUserInput,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ForkWindows } from "@t3tools/client-runtime/state/fork-calendar";
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import { resolveActiveThreadRun } from "@t3tools/client-runtime/state/thread-workflows";
import {
  pendingThreadMessageJump,
  requestThreadMessageJump,
  subscribeThreadMessageJump,
} from "@t3tools/client-runtime/thread-message-jump";
import { voiceInputBlocksSubmission } from "@t3tools/client-runtime/voice-input";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  type EnvironmentId,
  MessageId,
  type RuntimeRequestId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import * as Dialog from "../components/ui/Dialog";
import { endKeptJump } from "../features/threads/forkFeedJump";
import type { ForkInboxBarProps } from "../features/threads/forkInboxTypes";
import { useForkRequestsList } from "../features/threads/useForkRequestsList";
import { useSnoozeNowMs } from "../lib/useSettledMinute";
import { voiceInputAtom } from "../features/voice-input/VoiceInputProvider";
import { scopedThreadKey } from "../lib/scopedEntities";
import { useStableCallback } from "../lib/useStableCallback";
import { appAtomRegistry } from "./atom-registry";
import { pickBesideWords } from "./fork-answer-drafts";
import { prepareAnswer, uploadedFiles } from "./fork-answer-files";
import {
  closeQuestion,
  isQuestionClosed,
  typedJustNow,
  loadClosedQuestions,
  readAnswering,
  setAnswering,
  useAnswering,
  useClosedQuestionsReady,
} from "./fork-answering-state";
import { typingCardAtom } from "./fork-card-typing";
import {
  answerInThread,
  answersInThread,
  dismissInThread,
  inboxActions,
  inboxSession,
  sayInThread,
  sendDraftInThread,
  useForkThreadInbox,
  useForkInboxItem,
} from "./fork-inbox-list";
import {
  adoptSavedReply,
  carryReply,
  holdsMessage,
  holdsReply,
  mirrorReply,
  questionReplies,
  replyDraftKey,
  setDictationReader,
} from "./fork-question-replies";
import { useQueuedRunEdit } from "./queued-run-edit";
import { readEnvironmentScope, useEnvironmentScope } from "./session";
import { environmentThreadDetails } from "./threads";
import { sendFromReplyBox } from "./fork-reply-box";
import {
  returnUnsentAnswersToThreadDraft,
  useThreadRequestsForInbox,
} from "./use-selected-thread-requests";
import { useQuietThreadStructure } from "./use-thread-detail";

/** One line of what the thread asks, in the order of the Inbox. */
export interface ForkRequestItem extends AnsweringItem {
  readonly entry: ForkInboxEntry;
  readonly topic: string;
  /** A password or a code, whose card keeps what is typed to itself. */
  readonly secret: SecretRequestItem | null;
  /** Where it is in the chat. Null for one the composer shows, and for one only its bot reported. */
  readonly itemId: string | null;
}

/** What came back to the user that has opened by itself, so that closing it keeps it closed. */
const openedNews = new Set<string>();

type Thread = {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly modelSelection?: ModelSelection;
};

setDictationReader((draftKey) => {
  const { ownerKey, state } = appAtomRegistry.get(voiceInputAtom).session.getSnapshot();
  return ownerKey === draftKey && voiceInputBlocksSubmission(state);
});

const noCards: readonly OrchestrationV2ProjectedTurnItem[] = [];
const noInputs: readonly ThreadPendingUserInput[] = [];
const noItemsAtom = Atom.make(noCards);
/** The one question to offer a way to, as `place id`, so a scroll only redraws on a change. */
export const questionJumpAtom = Atom.family((_threadKey: string) =>
  Atom.make<string | null>(null).pipe(Atom.keepAlive),
);

/** Open secrets and drafts, which have their own cards in the conversation. */
function openCards(rows: readonly OrchestrationV2ProjectedTurnItem[]) {
  const open = rows.filter(
    ({ item, visibility, sourceThreadId }) =>
      visibility === "local" &&
      item.threadId === sourceThreadId &&
      ((item.type === "secret_request" &&
        item.status === "waiting" &&
        item.secretStatus === "pending") ||
        (item.type === "comma_draft" && item.draftStatus === "open")),
  );
  return open.length ? open : noCards;
}

// The thread's whole screen renders with what `useForkQuestions` returns, and the compiler caches
// nothing that is made between two hooks. So each of these reads its hooks, and then makes its part.
function useThreadPlace(thread: Thread | null) {
  const environmentId = thread?.environmentId ?? null;
  const threadId = thread?.id ?? null;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const ref = environmentId && threadId ? { environmentId, threadId } : null;
  return {
    canOperate,
    ref,
    shownRef: ref ?? { environmentId: "" as EnvironmentId, threadId: "" as ThreadId },
  };
}
function usePendingAsks(
  requests: PendingThreadRequests | null | undefined,
  cards: readonly OrchestrationV2ProjectedTurnItem[],
) {
  const { inline: requested, forms } = splitQuestions(requests?.userInputs ?? noInputs);
  // The pull request's card has the button that ships it, so nothing else here offers that.
  const questions = requested.map(withoutForkShips).map(withForkTimes);
  const drafts = cards.flatMap(({ item }) =>
    item.type === "comma_draft" && item.forkSettledAs === undefined ? [item] : [],
  );
  const secrets = cards.flatMap(({ item }) => (item.type === "secret_request" ? [item] : []));
  const pending = [
    ...questions,
    ...drafts.map((draft) =>
      forkItemRequest(draft, DateTime.formatIso(draft.startedAt ?? draft.updatedAt)),
    ),
  ];
  // The whole screen hangs on this, so it follows no clock but the end of a snooze. What is left out
  // here comes back late: every kind of card that can be put off has to be in it.
  const nowMs = useSnoozeNowMs([
    ...questions.map((request) => ({
      snoozedUntil: request.questions[0]?.forkSnoozedUntil ?? null,
    })),
    ...cards.map(({ item }) => ({
      snoozedUntil:
        item.type === "comma_draft" || item.type === "secret_request"
          ? (item.forkSnoozedUntil ?? null)
          : null,
    })),
  ]);
  return { requested, forms, drafts, secrets, pending, nowMs };
}

/** What the thread asks and where each of it stands. */
function useThreadAsks(read: {
  readonly ref: ScopedThreadRef | null;
  readonly shownRef: ScopedThreadRef;
  readonly projection: NonNullable<ReturnType<typeof useQuietThreadStructure>>["projection"] | null;
  readonly pending: readonly ThreadPendingUserInput[];
  readonly drafts: ReturnType<typeof usePendingAsks>["drafts"];
  readonly secrets: ReturnType<typeof usePendingAsks>["secrets"];
  readonly cards: readonly OrchestrationV2ProjectedTurnItem[];
  readonly nowMs: number;
}) {
  const { ref, shownRef, projection, pending, drafts, secrets, cards, nowMs } = read;
  const sent = useAtomValue(questionReplies.sentAtom);
  const session = useAtomValue(inboxSession.stateAtom);
  const all = useForkThreadInbox(shownRef);
  const draftOf = (requestId: string): ForkInboxDraftItem | undefined =>
    drafts.find(({ id }) => String(id) === requestId);
  const answers = answersInThread(session, shownRef, draftOf);

  /** The question as the server keeps it, with what was said about it. */
  const loadedItem = (requestId: RuntimeRequestId): ForkInboxTalkItem | undefined =>
    draftOf(requestId) ??
    projection?.turnItems.findLast(
      (item): item is ForkInboxQuestionItem =>
        item.type === "user_input_request" && item.requestId === requestId,
    );
  const itemOf = (request: ThreadPendingUserInput): ForkInboxTalkItem =>
    loadedItem(request.requestId) ?? forkThreadQuestionItem(shownRef, request);
  const aboutOf = (request: ThreadPendingUserInput) =>
    forkInboxTalkId({
      ...shownRef,
      key: request.requestId,
      talk: loadedItem(request.requestId)?.forkTalk,
    });
  const exchangeOf = (request: ThreadPendingUserInput) => {
    const about = aboutOf(request);
    return forkInboxExchange(
      loadedItem(request.requestId) ?? null,
      session.outgoing.filter((message) => message.about === about),
    );
  };
  /** Answered or dismissed here, whether or not the server has it. */
  const isGone = (key: string) =>
    answers.isDone(key) ||
    sent.has(userInputDraftKey(shownRef.environmentId, shownRef.threadId, key));
  /** What the user is done with for now, whether it is on its way or with the agent. */
  const isDone = (key: string) => {
    const request = pending.find(({ requestId }) => requestId === key);
    return (
      isGone(key) ||
      (request !== undefined &&
        isForkQuestionWithAgent(loadedItem(request.requestId), aboutOf(request), session.outgoing))
    );
  };
  const isOver = (key: string) =>
    isDone(key) ||
    // The list still has a secure card for a moment after it is answered.
    projection?.turnItems.some(
      (item) =>
        item.type === "secret_request" && item.id === key && item.secretStatus !== "pending",
    ) === true ||
    projection?.runtimeRequests.some(({ id, status }) => id === key && status !== "pending") ===
      true;
  const isDraftSnoozed = (requestId: string) => {
    const draft = draftOf(requestId);
    return draft !== undefined && isForkCommaDraftSnoozed(draft, nowMs);
  };
  const awake = pending.filter(
    (request) =>
      !isDone(request.requestId) &&
      !snoozedQuestionUntil(request.questions[0], nowMs) &&
      !isDraftSnoozed(request.requestId),
  );
  const openDrafts = cards.filter(
    ({ item }) => item.type !== "comma_draft" || !isForkCommaDraftSnoozed(item, nowMs),
  );
  const belongs = (entry: ForkInboxEntry) =>
    ref !== null &&
    entry.environmentId === ref.environmentId &&
    entry.threadId === ref.threadId &&
    !isOver(entry.key);
  const listed = all.open.filter(belongs);
  const entryOf = (request: ThreadPendingUserInput) => {
    const draft = draftOf(request.requestId);
    const known = listed.find(({ key }) => key === request.requestId);
    return known && !draft ? known : forkThreadRequestEntry(shownRef, request, draft, known);
  };
  const items = [
    ...listed,
    // Asked since the list was read.
    ...awake.filter(({ requestId }) => !listed.some(({ key }) => key === requestId)).map(entryOf),
    ...secrets
      .filter(
        ({ id, forkSnoozedUntil }) =>
          !listed.some(({ key }) => key === id) && !(Date.parse(forkSnoozedUntil ?? "") > nowMs),
      )
      .map((item) =>
        forkThreadSecretEntry(
          shownRef,
          item,
          DateTime.formatIso(item.startedAt ?? item.updatedAt),
          undefined,
        ),
      ),
  ].map((entry): ForkRequestItem => {
    const request = awake.find(({ requestId }) => requestId === entry.key) ?? null;
    const question = request?.questions[0];
    const secret = secrets.find(({ id }) => id === entry.key) ?? null;
    const onComposer = question ? !staysOnCard(question) : secret !== null;
    return {
      key: entry.key,
      entry,
      request,
      secret,
      onComposer,
      topic: request ? forkItemTopic(request) : "",
      itemId: question
        ? onComposer
          ? null
          : (loadedItem(request!.requestId)?.id ?? `item:${entry.key}`)
        : secret
          ? null
          : (openDrafts.find(({ item }) => item.id === entry.key)?.item.id ?? null),
    };
  });
  return {
    answers,
    draftOf,
    loadedItem,
    itemOf,
    exchangeOf,
    isGone,
    isDone,
    awake,
    openDrafts,
    entryOf,
    items,
    snoozed: all.snoozed.filter(belongs),
  };
}

export function useForkQuestions(
  thread: Thread | null,
  requests: PendingThreadRequests | null | undefined,
  inbox: { readonly wakeActions: ForkInboxBarProps["wakeActions"] },
) {
  const { canOperate, ref, shownRef } = useThreadPlace(thread);
  const threadKey = ref ? scopedThreadKey(ref.environmentId, ref.threadId) : "";
  const stored = useAnswering(threadKey);
  const session = useAtomValue(inboxSession.stateAtom);
  const typing = useAtomValue(questionReplies.typingAtom(threadKey));
  const structure = useQuietThreadStructure(ref);
  const projection = structure?.projection ?? null;
  const editingQueued = useQueuedRunEdit(threadKey) !== null;
  const cards = useAtomValue(
    ref ? environmentThreadDetails.timelineVisibleTurnItemsAtom(ref) : noItemsAtom,
    openCards,
  );
  const { requested, forms, drafts, secrets, pending, nowMs } = usePendingAsks(requests, cards);
  const asked = useThreadAsks({
    ref,
    shownRef,
    projection,
    pending,
    drafts,
    secrets,
    cards,
    nowMs,
  });
  const { answers, draftOf, loadedItem, itemOf, isGone, isDone, awake, entryOf, items } = asked;

  // What was just sent makes room in the same frame its line and Undo appear, not in the one after.
  const state =
    stored.key !== null && isDone(stored.key)
      ? followAnswering(stored, { items, isDone, holdsWords: false })
      : stored;
  const read = () => readAnswering(threadKey);
  const set = (next: ReturnType<typeof read>) => {
    if (ref) setAnswering(threadKey, next);
  };
  const holds = (request: ThreadPendingUserInput | null) =>
    ref !== null &&
    request !== null &&
    !isDone(request.requestId) &&
    holdsReply(ref, { requestId: request.requestId, questionId: request.questions[0]!.id });
  const showItem = useStableCallback((id: string) =>
    requestThreadMessageJump(threadKey, MessageId.make(id)),
  );
  const showPlace = (key: string) => {
    const item = items.find((one) => one.key === key);
    if (item?.itemId) showItem(item.itemId);
  };
  const follow = useStableCallback(() => {
    if (!ref) return;
    for (const request of pending) adoptSavedReply(ref, request);
    const current = read();
    const next = followAnswering(current, { items, isDone, holdsWords: holds(current.request) });
    set(next);
    if (next.key !== null && next.key !== current.key) showPlace(next.key);
  });
  const ready = useClosedQuestionsReady() && requests != null && projection !== null;
  const itemsKey = JSON.stringify([
    threadKey,
    items.map(({ key, request, onComposer }) => [key, request?.questions[0]?.id, onComposer]),
    stored.key !== null && isDone(stored.key),
  ]);
  const visited = useRef<string | null>(null);
  const weighed = useRef(new Set<string>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads what the user closed from native storage
  useLayoutEffect(() => void loadClosedQuestions(), []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- requests change and close on the server and in the Inbox, and what is typed at that moment lives in stores this screen does not subscribe to
  useLayoutEffect(() => {
    if (ready) follow();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the key is everything that can change about the open requests
  }, [ready, itemsKey, follow]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- what was open is let go when the user leaves, and whether it opens again is decided when they come back
  useLayoutEffect(
    () => () => {
      visited.current = null;
      weighed.current.clear();
      if (threadKey) setAnswering(threadKey, closeAnswering(readAnswering(threadKey)));
    },
    [threadKey],
  );

  /** Something that blocks the run has the composer. The request is back once it is dealt with. */
  const isBlocked = (requests?.approvals.length ?? 0) > 0 || forms.length > 0 || editingQueued;
  const attached =
    state.request && !state.isShelved && !isBlocked && takesComposer(state.request)
      ? state.request
      : null;
  const conflict = answeringConflict(state.request, {
    live: pending.find(({ requestId }) => requestId === state.key),
    isDone: state.key !== null && isDone(state.key),
    isResolved:
      projection?.runtimeRequests.find(({ id }) => id === state.key)?.status === "resolved",
  });
  const draftKey =
    ref && attached
      ? replyDraftKey(ref, { requestId: attached.requestId, questionId: attached.questions[0]!.id })
      : null;
  const mirror = useStableCallback(() =>
    ref && attached ? mirrorReply(ref, attached) : undefined,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the composer's native draft store and the answer store on the same text while a reply is open
  useLayoutEffect(() => (draftKey === null ? undefined : mirror()), [draftKey, mirror]);

  const composerRef = useRef<{ readonly focus: () => void; readonly blur: () => void } | null>(
    null,
  );
  const open = (item: Pick<ForkRequestItem, "key" | "request">) => {
    set(openAnswering(read(), item));
    showPlace(item.key);
  };
  /** The user put the card away, so nothing on it opens by itself again. */
  const keepClosed = () => {
    if (ref) putAwayIds(ref, read().request, awake).forEach(closeQuestion);
    for (const { secret } of items) if (secret) closeQuestion(secretId(secret));
  };

  /** The requests sheet is up. */
  const list = useForkRequestsList<ForkRequestItem>(threadKey);
  const { isListing } = list;
  /** A page or a notification leads to a request by its place in the chat, where an open one is not. */
  const jump = useSyncExternalStore(subscribeThreadMessageJump, () =>
    pendingThreadMessageJump(threadKey),
  );
  const sought =
    jump === null
      ? undefined
      : items.find(
          ({ key, secret, onComposer }) =>
            onComposer && (jump === `item:${key}` || (secret !== null && jump === key)),
        );
  const openSought = useStableCallback(() => {
    endKeptJump(threadKey);
    if (sought) open(sought);
    else list.show();
  });
  /** One put off is in the list, where it can be woken. */
  const isSoughtAsleep =
    jump !== null &&
    pending.some(
      (request) =>
        jump === `item:${request.requestId}` &&
        !isDone(request.requestId) &&
        !staysOnCard(request.questions[0]!) &&
        snoozedQuestionUntil(request.questions[0], nowMs) !== null,
    );
  const isSought = sought !== undefined || isSoughtAsleep;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a link on another page was followed, and what it leads to is known only once this thread is loaded
  useLayoutEffect(() => {
    if (isSought) openSought();
  }, [isSought, openSought]);

  const returned = answers.returnedOf(awake);
  // An undo from before this thread opened must not move its composer.
  const reopened = useRef(returned);
  const reopen = useStableCallback((requestId: RuntimeRequestId) => {
    const request = awake.find((one) => one.requestId === requestId);
    if (request) open({ key: requestId, request });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Undo is pressed on a line that knows no composer, and what it brought back is answered here again
  useLayoutEffect(() => {
    if (returned === reopened.current) return;
    reopened.current = returned;
    if (returned !== null) reopen(returned);
  }, [returned, reopen, reopened]);

  /** What came back to the user: an agent's answer, or their own words or answer that did not go out. */
  const news = items.flatMap((item) => {
    const { request } = item;
    if (!request || !item.onComposer) return [];
    const unsent = asked.exchangeOf(request).unsent.at(-1);
    const why =
      loadedItem(request.requestId)?.forkTalk?.news ??
      answers.errorOf(request) ??
      (unsent?.phase === "failed" ? "failed" : undefined);
    return why
      ? [{ item, id: [threadKey, item.key, request.questions[0]?.id, why, unsent?.id].join() }]
      : [];
  });
  const unseen = attached && loadedItem(attached.requestId)?.forkTalk?.news;
  const unseenKey = unseen ? `${attached.requestId}\n${unseen}` : null;
  const see = useStableCallback(() => {
    if (attached) void inboxActions.seen(entryOf(attached));
  });
  const asks = items.flatMap((item) =>
    item.request && item.onComposer ? [{ item, id: answeringId(shownRef, item.request) }] : [],
  );
  /** Access the agent cannot go on without, so it does not wait for its turn to end. */
  const access = items.flatMap((item) => {
    const { request, secret } = item;
    if (!isAccess(item) || secret?.forkAccess?.waiting) return [];
    return [{ item, id: secret ? secretId(secret) : answeringId(shownRef, request!) }];
  });
  /** The turn that ended last. Null while the agent works. */
  const endedTurn =
    projection && resolveActiveThreadRun(projection) === null
      ? (projection.runs.at(-1)?.id ?? "")
      : null;
  const isFocused = useIsFocused();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the server that what the agent said is in front of the user
  useEffect(() => {
    if (unseenKey && isFocused) see();
  }, [unseenKey, isFocused, see]);
  /**
   * Opens what came back, or else a question that is still open once its agent is done. What it finds
   * the user busy for waits for the next turn to end, or for the user to come back to the thread.
   */
  const openByItself = useStableCallback(() => {
    // Under a sheet, a file or another app nobody sees it open, so it is decided when they are back.
    if (!ref || !isFocused || isListing || AppState.currentState !== "active") return;
    const isReturn = visited.current !== threadKey;
    visited.current = threadKey;
    const due = dueToOpen({
      news: [...news, ...access.filter(({ id }) => !isQuestionClosed(id))].filter(
        ({ id }) => !openedNews.has(id),
      ),
      asks: [...asks, ...access.filter(({ item }) => item.secret)],
      endedTurn,
      isReturn,
      isClosed: isQuestionClosed,
      isWeighed: (id) => weighed.current.has(id),
    });
    for (const { id } of due) weighed.current.add(id);
    const first = due[0];
    const isBusy =
      read().key !== null ||
      isBlocked ||
      holdsMessage(ref) ||
      typedJustNow() ||
      appAtomRegistry.get(questionReplies.typingAtom(threadKey)) ||
      appAtomRegistry.get(typingCardAtom(threadKey)) !== null;
    if (!first || isBusy) return;
    openedNews.add(first.id);
    open(first.item);
  });
  const dueKey = [endedTurn, ...[...news, ...asks, ...access].map(({ id }) => id)].join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the system says when the app is back in front
  useEffect(() => {
    const subscription = AppState.addEventListener("change", openByItself);
    return () => subscription.remove();
  }, [openByItself]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the server says when a turn ends or an agent answers, and whether something may open depends on what is typed in stores this screen does not subscribe to
  useEffect(() => {
    if (ready) openByItself();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the key is each turn that ended and everything that can open
  }, [ready, threadKey, dueKey, isFocused, isListing, openByItself]);

  return {
    thread,
    ref,
    canOperate,
    ...inbox,
    pending,
    awake,
    attached,
    conflict,
    draftKey,
    /** Someone is in the middle of a word, so a form that takes the composer's place waits. */
    typing,
    /** When a snooze last ended, or the thread was opened. It is not the time: that is `useNowMinuteMs`. */
    lastWokenMs: nowMs,
    cards: asked.openDrafts,
    /** Everything the thread asks, and what of it is put off. */
    items,
    snoozed: asked.snoozed,
    /** The one open or folded. */
    current: items.find(({ key }) => key === state.key) ?? null,
    request: state.request,
    isShelved: state.isShelved,
    isBlocked,
    isGone,
    isDone,
    itemOf,
    entryOf,
    exchangeOf: asked.exchangeOf,
    /** The ways to ship what it asks about, which are none of its answers. */
    shipsOf: ({ requestId }: ThreadPendingUserInput) => {
      const question = requested.find((one) => one.requestId === requestId)?.questions[0];
      return question ? splitForkShips(question).ships : [];
    },
    /** What the user did with it here, until the server has it. */
    leftAs: (request: ThreadPendingUserInput) => {
      const left = session.submitted.get(answers.versionOf(request));
      if (!left) return null;
      const said = Object.values(left.answers ?? {}).flat();
      const isAnswer = left.kind === "answer";
      return {
        isAnswer,
        answer: isAnswer ? said.filter((one) => typeof one === "string").join(", ") : undefined,
      };
    },
    errorOf: answers.errorOf,
    /** What became of a draft here, until the server has it. */
    draftStage: (request: ThreadPendingUserInput) => {
      const version = answers.versionOf(request);
      const done = session.submitted.get(version)?.kind;
      if (done) return done === "dismiss" ? ("dismissed" as const) : ("sending" as const);
      if (isDone(request.requestId)) return isGone(request.requestId) ? "sending" : "withAgent";
      if (session.unconfirmed.has(version)) return "unconfirmed";
      const draft = draftOf(request.requestId);
      return draft?.draftDelivery?.state === "failed" || session.errors.has(version)
        ? "unsent"
        : "open";
    },
    versionOf: answers.versionOf,
    /** Ends a draft's snooze. The line in the chat calls it, and loads none of the Inbox for that. */
    onWake: (request: ThreadPendingUserInput) =>
      void inboxActions.snooze(entryOf(request), itemOf(request), null),
    /** The open requests the composer shows whole, for the chat to leave out, one on each line. */
    onComposerIds: pending
      .filter(
        (request) =>
          !staysOnCard(request.questions[0]!) && !session.submitted.has(answers.versionOf(request)),
      )
      .map(({ requestId }) => requestId)
      .join("\n"),
    /** When the user dealt with each on this phone, which places its line until the server has it. */
    pressed: forkPressedRequests(session.submitted, shownRef, pending, answers.versionOf),
    /** What the pill above the composer can go to: what has its buttons on a card in the chat. */
    targets: items.flatMap(({ itemId, request, topic, entry }) =>
      itemId
        ? [
            {
              id: itemId,
              topic: topic || entry.title,
              kind: request ? ("open" as const) : ("waiting" as const),
            },
          ]
        : [],
    ),
    list,
    setComposer: useStableCallback((composer: typeof composerRef.current) => {
      composerRef.current = composer;
    }),
    showItem,
    onOpen: useStableCallback(open),
    /** From its card in the chat, whose words are typed in the composer. */
    onReply: useStableCallback((request: ThreadPendingUserInput, focus: boolean) => {
      if (!takesReply(request)) return;
      set(openAnswering(read(), { key: request.requestId, request }));
      // Attaching changes the composer's draft, which can replace its editor on the next render.
      if (focus) requestAnimationFrame(() => composerRef.current?.focus());
    }),
    onStep: useStableCallback((by: 1 | -1) => {
      const next = stepAnswering(read(), items, by);
      if (next) open(next);
    }),
    onShelve: useStableCallback((isShelved: boolean) => {
      if (isShelved) keepClosed();
      composerRef.current?.blur();
      set({ ...read(), isShelved });
    }),
    /** Back to the chat. What was typed stays with its question. */
    leave: useStableCallback(() => {
      keepClosed();
      composerRef.current?.blur();
      set(closeAnswering(read()));
    }),
    blur: useStableCallback(() => composerRef.current?.blur()),
    /** Hands the composer back for something only a message can carry. What was typed stays. */
    release: useStableCallback(() => {
      if (attached) set({ ...read(), isShelved: true });
    }),
    onUseNewVersion: useStableCallback(() => {
      const live = pending.find(({ requestId }) => requestId === state.key);
      if (!ref || !state.request || !live) return;
      carryReply(ref, state.request, live);
      set(openAnswering(read(), { key: live.requestId, request: live }));
    }),
    onMoveToMessage: useStableCallback((requestId: RuntimeRequestId) => {
      if (!ref) return;
      returnUnsentAnswersToThreadDraft(ref.environmentId, ref.threadId, [requestId]);
      questionReplies.discard(ref, requestId);
      if (read().key === requestId) set(closeAnswering(read()));
    }),
    onDiscard: useStableCallback((requestId: RuntimeRequestId) => {
      if (!ref) return;
      questionReplies.discard(ref, requestId);
      follow();
    }),
    /** Emptying a reply that can no longer be sent lets go of it. */
    onReplyChange: useStableCallback(() => {
      if (conflict) follow();
    }),
  };
}

/** A password, a code or a sign-in. It is done on its card alone, and has no words to type. */
const isAccess = ({ request, secret }: Pick<ForkRequestItem, "request" | "secret">) =>
  secret !== null || (request !== null && asksForAccess(request.questions[0]!));

const takesComposer = (request: ThreadPendingUserInput) => {
  const question = request.questions[0]!;
  return takesReply(request) || (!staysOnCard(question) && !asksForAccess(question));
};

/** Each step of a sign-in is another one, which the user has not put away yet. */
const secretId = ({ threadId, id, forkRevision }: SecretRequestItem) =>
  JSON.stringify(["secret", threadId, id, forkRevision]);

export type ForkQuestions = ReturnType<typeof useForkQuestions>;

const canAnswer = (ref: ScopedThreadRef) =>
  readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope);

/**
 * The next request takes the place of the one just sent, and can hold a pick from before. A second
 * tap that was meant for the first must neither send it nor change it.
 */
const SETTLES_MS = 600;
let sentAt = Number.NEGATIVE_INFINITY;
const isSettling = () => performance.now() - sentAt < SETTLES_MS;

/** One question's answer, for its card and for the composer replying to it. */
export function useForkQuestionAnswer(
  questions: ForkQuestions | null,
  request: ThreadPendingUserInput | null,
) {
  const gt = useGT();
  const thread = questions?.thread ?? null;
  const state = useThreadRequestsForInbox(
    thread,
    request && { approvals: [], userInputs: [request] },
    true,
  );
  const question = request?.questions[0];
  const draft = question ? state.activePendingUserInputDrafts[question.id] : undefined;
  const picked = question
    ? normalizeSelectedOptionValues(question, draft?.selectedOptionValues)
    : [];
  const words = draft?.customAnswer ?? "";
  const hasWords = words.trim() !== "" || (draft?.attachmentCount ?? 0) > 0;
  const lacks =
    question !== undefined &&
    lacksWords(question, { picked, words, hasFiles: (draft?.attachmentCount ?? 0) > 0 });
  const entry = questions && request ? questions.entryOf(request) : null;
  // Only this read says whether the server is too old to take words that leave a question open.
  const detail = useForkInboxItem(entry).data;
  const answersWords = detail?.item != null && detail.talks !== true;
  const opened =
    detail?.item?.type === "user_input_request" && detail.item.requestId === request?.requestId
      ? detail.item
      : null;
  return {
    /** The request with its days, which a thread never carries. Null until it is read. */
    opened,
    draft,
    picked,
    hasWords,
    lead: forkItemLead({ isPicked: picked.length > 0, holdsUnsent: hasWords }),
    /** Sends exactly that way to ship, and never with words still in the composer. */
    ship: (label: string) => {
      if (!questions?.ref || !request || !question || !canAnswer(questions.ref)) return;
      if (isSettling() || hasWords || !state.canSubmit()) return;
      if (request.responseCapability === "not_resumable" || questions.isDone(request.requestId))
        return;
      const answers = { [question.id]: label };
      const prepared = prepareAnswer(questions.ref, request, answers, thread?.modelSelection);
      if (!prepared) return;
      answerInThread(questions.ref, request, prepared);
      sentAt = performance.now();
    },
    ready:
      (state.activePendingUserInputAnswers !== null || picked.length > 0) &&
      !lacks &&
      !draft?.attachmentsBlocked,
    tags: question ? pickedTags(question, picked) : [],
    asks: question !== undefined && asksWords(question, picked),
    snoozing: request !== null && state.respondingUserInputId === request.requestId,
    // A draft is put off by itself, and a question on it goes along.
    snooze:
      entry && request && questions?.itemOf(request).type === "comma_draft"
        ? (until: string) => void inboxActions.snooze(entry, questions.itemOf(request), until)
        : state.inboxBar.onLater,
    error: request && questions ? questions.errorOf(request) : null,
    dismiss: async () => {
      if (questions?.ref && request && canAnswer(questions.ref) && state.canSubmit())
        dismissInThread(questions.ref, request, questions.itemOf(request));
    },
    /** Accepts an invite as it stands on screen. Words can never do that, so nothing typed goes along. */
    accept: (label: string) => {
      // A thread's own copy of the question comes without its invite.
      const invited = opened?.questions[0];
      if (!invited || !forkAccepts(invited).includes(label)) return;
      if (!questions?.ref || !request || !question || !canAnswer(questions.ref)) return;
      if (isSettling() || hasWords || !state.canSubmit() || questions.isDone(request.requestId))
        return;
      const said = { text: label, attachments: [] };
      sayInThread(questions.ref, request, opened, said, undefined, label);
      // Whatever else was picked is answered with it, and must not go out later.
      const { environmentId, threadId } = questions.ref;
      const key = userInputDraftKey(environmentId, threadId, request.requestId);
      for (const old of picked) pickBesideWords(key, question, old);
      sentAt = performance.now();
    },
    /** Hands the picked times to the bot, which writes the message. */
    offerTimes: (item: ForkInboxQuestionItem, windows: ForkWindows, labels: readonly string[]) => {
      if (!questions?.ref || !request || !entry || !canAnswer(questions.ref)) return;
      if (isSettling() || hasWords || !state.canSubmit() || questions.isDone(request.requestId))
        return;
      inboxActions.offerTimes(entry, item, windows, labels);
      sentAt = performance.now();
    },
    /** Sends a message draft as it is on screen. Only its own button does. */
    sendDraft: (action: ForkCommaDraftAction) => {
      if (!questions?.ref || !request || !canAnswer(questions.ref)) return;
      const item = questions.itemOf(request);
      if (isSettling() || item.type !== "comma_draft" || questions.isDone(request.requestId))
        return;
      sendDraftInThread(questions.ref, request, item, action);
      sentAt = performance.now();
    },
    discardDraft: () => {
      if (!questions?.ref || !request || !canAnswer(questions.ref)) return;
      if (isSettling() || questions.isDone(request.requestId)) return;
      dismissInThread(questions.ref, request, questions.itemOf(request));
      sentAt = performance.now();
    },
    /** Set while nobody can tell whether the draft went out. */
    onRelease:
      questions && request && questions.draftStage(request) === "unconfirmed"
        ? () => {
            inboxSession.release(questions.versionOf(request));
            sentAt = performance.now();
          }
        : undefined,
    /** Only Send sends it. */
    select: (value: string) => {
      if (!questions?.ref || !request || !question || isSettling()) return;
      const { environmentId, threadId } = questions.ref;
      pickBesideWords(
        userInputDraftKey(environmentId, threadId, request.requestId),
        question,
        value,
      );
    },
    /**
     * A pick answers, with the words typed beside it. Words alone go to the agent and leave the
     * question open. False when nothing was sent.
     */
    submit: (taskDone?: boolean) => {
      if (!questions?.ref || !request || !question || !canAnswer(questions.ref)) return false;
      if (isSettling() || (lacks && taskDone === undefined)) return false;
      if (request.responseCapability === "not_resumable" || questions.isDone(request.requestId))
        return false;
      const { ref } = questions;
      const notReady = () => {
        Dialog.alert(
          gt`Attachments are not ready`,
          gt`Wait for uploads to finish, or retry failed uploads.`,
        );
        return false;
      };
      const both = picked.length > 0 && sendsChoice(question);
      const isDraft = questions.itemOf(request).type === "comma_draft";
      // An invite stays with its bot until the answer is in the calendar.
      const pressed =
        !isDraft && both && question.forkFacts?.accepts?.length ? picked[0] : undefined;
      // Whatever is said about a draft goes to its agent, and only its own button sends it.
      if (isDraft && !hasWords && picked.length === 0) return false;
      const said = (isDraft || pressed) && both ? choiceWithWords(picked, words) : words;
      if (taskDone === undefined && (isDraft || pressed || (hasWords && !both && !answersWords))) {
        const key = replyDraftKey(ref, { requestId: request.requestId, questionId: question.id });
        const attachments = uploadedFiles(key, ref.environmentId);
        if (attachments === null || !state.canSubmit()) return attachments === null && notReady();
        sendFromReplyBox(key, (box) =>
          sayInThread(
            ref,
            request,
            questions.itemOf(request),
            { text: said, attachments },
            box,
            pressed,
          ),
        );
        sentAt = performance.now();
        return true;
      }
      const read = state.readAnswers(state.activePendingUserInputDrafts, taskDone);
      const answers =
        both && state.canSubmit() && words.trim()
          ? { [question.id]: choiceWithWords(picked, words) }
          : read;
      if (!answers) return false;
      const prepared = prepareAnswer(ref, request, answers, thread?.modelSelection);
      if (!prepared) return notReady();
      answerInThread(ref, request, prepared);
      sentAt = performance.now();
      return true;
    },
  };
}
