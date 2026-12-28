import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  type Answering,
  type AnsweringItem,
  closeAnswering,
  followAnswering,
  isSameQuestion,
  NOT_ANSWERING,
  openAnswering,
  sendsOnPick,
  stepAnswering,
} from "@t3tools/client-runtime/state/fork-answering";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  forkInboxLabel,
  splitQuestions,
  takesReply,
} from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import { createContext, use, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  composerDraftHasUserContent,
  composerTargetKey,
  type ComposerThreadTarget,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { useNowMinute } from "../../hooks/useNowMinute";
import { getClientSettings } from "../../hooks/useSettings";
import { useStableCallback } from "../../hooks/useStableCallback";
import { isEditableFocused } from "../../lib/editableFocus";
import { placeForkRequests } from "../../forkRequestEntries";
import type { PendingUserInput, TimelineEntry } from "../../session-logic";
import { useThreadStructureValue } from "../../state/entities";
import { readForkInboxRow, refreshForkInbox } from "../../state/forkInbox";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { isInboxSettling, spendInboxClicks } from "../inbox/inboxClicks";
import { inboxSession } from "../inbox/inboxSession";
import { hasActiveVoiceInput } from "../../speech/voiceInputSession";
import type { ChatComposerHandle } from "./ChatComposer";
import { COMPOSER_TYPING_IDLE_MS } from "./composerTypingGuard";
import { showInChat } from "./forkChatPlace";
import { selectForkPendingCards } from "./forkInboxCredentials";
import { snoozedDraftUntil, snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import {
  drawReportedItem,
  isReportedQuestion,
  NO_READ_ITEMS,
  readReportedItem,
  useForkReadItems,
} from "./forkOpenedItems";
import {
  carryReply,
  moveReplyToMessage,
  pickOption,
  readPicked,
  requestHoldsText,
  scopeToRequest,
  useAnswering,
  writeReply,
} from "./forkQuestionDrafts";
import { isAnsweredOnCard } from "./forkRequestPlace";
import type { ForkTaskClick } from "./forkThreadTask";
import { useForkThreadInbox } from "./forkThreadInbox";
import { pendingDraftWork } from "./pendingDraftWork";
import { hasPendingKeys } from "./pendingKeys";
import { countPreparingComposerImages } from "./preparingComposerImages";
import { useComposerTypingGuard } from "./useComposerTypingGuard";
import { useForkThreadAnswers } from "./useForkThreadAnswers";

/** One line of what the thread asks, in the order of the Inbox. */
export interface ForkRequestItem extends AnsweringItem<PendingUserInput> {
  readonly entry: ForkInboxEntry;
  readonly topic: string;
  /** What the agent did with the user's words, until the user looks. */
  readonly news: string | undefined;
  /** Where it is in the chat, when it is there. */
  readonly itemId: string | null;
}

type Conflict = { readonly kind: "revised" | "answered" | "closed" };

const NO_INPUTS: PendingUserInput[] = [];

/** How long a pick in the chat shows on the composer before it goes out, as one made there does. */
const PICK_DELAY_MS = 200;

/** A key that puts something in a field, unlike Escape, an arrow or a shortcut. */
const writes = ({ key, ctrlKey, metaKey }: KeyboardEvent) =>
  !ctrlKey &&
  !metaKey &&
  (key.length === 1 || ["Backspace", "Delete", "Process", "Dead", "Unidentified"].includes(key));

/** What agents answered that has opened by itself, so that closing it keeps it closed. */
const openedNews = new Set<string>();

/** What an entry whose question is not read yet is answered on, by its category. */
const CARD_KINDS: ReadonlySet<string> = new Set(["task", "access", "date"]);

export function useForkQuestions(
  input: {
    readonly environmentId: EnvironmentId;
    readonly activeThreadId: ThreadId | null;
    readonly serverProjection: Pick<ThreadStructure, "thread" | "runtimeRequests"> | null;
    readonly composerDraftTarget: ComposerThreadTarget;
    readonly composerRef: RefObject<ChatComposerHandle | null>;
  },
  requests: readonly PendingUserInput[],
  approvals: readonly { readonly requestId: string }[],
) {
  const { environmentId, activeThreadId, serverProjection: projection } = input;
  const messageTarget = input.composerDraftTarget;
  const threadRef: ScopedThreadRef | null = activeThreadId && {
    environmentId,
    threadId: activeThreadId,
  };
  const view = useOwnerWindow();
  const now = useNowMinute() + "Z";
  const nowMs = Date.parse(now);
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const { inline: asked, forms } = splitQuestions(requests);
  const { returned, closed } = useAtomValue(inboxSession.stateAtom);
  const reported = useForkReadItems((all) =>
    threadKey === null ? NO_READ_ITEMS : (all[threadKey] ?? NO_READ_ITEMS),
  ).filter(
    ({ item }) =>
      threadRef !== null &&
      !projection?.runtimeRequests.some(({ id }) => id === item.requestId) &&
      // Gone from the list once its bot drops it, and a moment before the thread has its answer.
      (readForkInboxRow({ ...threadRef, key: item.requestId }) !== null ||
        [...closed].some((one) =>
          one.startsWith(`${forkInboxEntryId({ ...threadRef, key: item.requestId })}\n`),
        )),
  );
  const inline = [...asked, ...reported.map(({ request }) => request)];
  const state = useAnswering((all): Answering<PendingUserInput> =>
    threadKey === null ? NOT_ANSWERING : (all[threadKey] ?? NOT_ANSWERING),
  );
  const loaded = projection !== null && projection.thread.id === threadRef?.threadId;
  const answers = useForkThreadAnswers({
    threadRef,
    loaded,
    inline,
    attached: state.isShelved ? null : state.request,
    savedModel: projection?.thread.modelSelection,
  });
  /** What the user is done with for now, whether it is on its way or with the agent. */
  const isDone = (key: string) =>
    answers.isGone(key) ||
    inline.some((request) => request.requestId === key && answers.isLeaving(request));
  const isOver = (key: string) =>
    isDone(key) ||
    projection?.runtimeRequests.some(({ id, status }) => id === key && status !== "pending") ===
      true;
  const awake = inline.filter(
    (request) => !isDone(request.requestId) && !snoozedQuestionUntil(request.questions[0], nowMs),
  );
  // Read apart from the projection, whose outline leaves rows out. A draft has no detail to read.
  const cards = useThreadStructureValue(loaded ? threadRef : null, selectForkPendingCards).filter(
    (card) => card.type !== "comma_draft" || !snoozedDraftUntil(card, nowMs),
  );

  const inbox = useForkThreadInbox({ threadRef, isOver });
  const listed = new Set(inbox.open.map(({ key }) => key));
  const items = [
    ...inbox.open,
    // Asked since the list was read.
    ...awake.flatMap((request) => {
      const entry = listed.has(request.requestId) ? null : answers.entryOf(request);
      return entry ? [entry] : [];
    }),
  ].map((entry): ForkRequestItem => {
    const request = awake.find(({ requestId }) => requestId === entry.key) ?? null;
    const card = cards.find(({ id }) => id === entry.key);
    const question = request?.questions[0];
    return {
      key: entry.key,
      entry,
      request,
      onComposer: question
        ? !isAnsweredOnCard(question)
        : isReportedQuestion(entry) && !CARD_KINDS.has(entry.category),
      topic: (request && forkInboxLabel(request)) ?? "",
      news: request ? answers.newsOf(request) : entry.talk?.news,
      itemId: question ? `item:${entry.key}` : (card?.id ?? null),
    };
  });

  const set = (next: Answering<PendingUserInput>) => {
    if (threadKey !== null && next !== read()) useAnswering.setState({ [threadKey]: next });
  };
  const read = (): Answering<PendingUserInput> =>
    (threadKey === null ? undefined : useAnswering.getState()[threadKey]) ?? NOT_ANSWERING;
  const holdsWords = (request: PendingUserInput | null) =>
    threadRef !== null &&
    request !== null &&
    !isDone(request.requestId) &&
    requestHoldsText(threadRef, request);
  const goTo = (key: string) => {
    const item = items.find((one) => one.key === key);
    if (threadRef && item?.itemId) showInChat(threadRef, item.itemId);
  };
  /** Goes to what was opened, and reads the one after it, which the user may go to next. */
  const show = (key: string) => {
    const item = items.find((one) => one.key === key);
    if (item && isReportedQuestion(item.entry))
      void readReportedItem(item.entry).then((isRead) => {
        // The panel links to the Inbox instead. One that is gone leaves the list, and closes with it.
        if (!isRead) return void refreshForkInbox(item.entry.environmentId);
        drawReportedItem(item.entry);
        goTo(key);
      });
    else goTo(key);
    const next = items[items.findIndex((one) => one.key === key) + 1];
    if (next && isReportedQuestion(next.entry)) void readReportedItem(next.entry);
  };
  const follow = useStableCallback(() => {
    const current = read();
    const next = followAnswering(current, {
      items,
      isDone,
      holdsWords: holdsWords(current.request),
    });
    const item = items.find(({ key }) => key === next.key);
    // A bot's item is read when it is opened, so the open one can get its question later.
    set(
      next.key !== null && next.request === null && item?.request
        ? { ...next, request: item.request }
        : next,
    );
    if (next.key === null || next.key === current.key) return;
    show(next.key);
  });
  /** The timer of a pick made in the chat. */
  const sending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visited = useRef<string | null>(null);
  const weighedNews = useRef(new Set<string>());
  const itemsKey = JSON.stringify([
    threadKey,
    items.map(({ key, request, onComposer }) => [key, request?.questions[0]?.id, onComposer]),
    state.key !== null && isDone(state.key),
  ]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- requests change and close on the server and in the Inbox, and what is typed at that moment lives in stores this view does not subscribe to
  useLayoutEffect(() => {
    if (loaded) follow();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the key is everything that can change about the open requests
  }, [loaded, itemsKey, follow]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a thread opens on its chat unless an agent answered in it, so what was open is let go when the user leaves
  useLayoutEffect(
    () => () => {
      visited.current = null;
      weighedNews.current.clear();
      if (sending.current !== null) clearTimeout(sending.current);
      if (threadKey !== null) useAnswering.setState({ [threadKey]: undefined });
    },
    [threadKey],
  );

  /** Something that blocks the run comes first. The request is back once it is dealt with. */
  const blocking = [...approvals, ...forms].map(({ requestId }) => requestId);
  const guard = useComposerTypingGuard(`${threadKey}\nreply`, blocking);
  const isAnswering = state.request !== null && !state.isShelved;
  // Not in the middle of a word, whose rest would go into another box.
  const isBlocked = blocking.some((id) => !isAnswering || !guard.heldRequestIds.has(id));
  const attached =
    state.request && !state.isShelved && !isBlocked && takesComposer(state.request)
      ? state.request
      : null;
  const live = state.request && inline.find(({ requestId }) => requestId === state.key);
  const status = projection?.runtimeRequests.find(({ id }) => id === state.key)?.status;
  const conflict: Conflict | null =
    !state.request || isDone(state.request.requestId)
      ? null
      : !live
        ? { kind: status === "resolved" ? "answered" : "closed" }
        : isSameQuestion(live, state.request)
          ? null
          : { kind: "revised" };

  const focus = () => input.composerRef.current?.focusAtEnd();
  const open = (item: ForkRequestItem) => {
    set(openAnswering(read(), item));
    show(item.key);
    if (!isBlocked) focus();
  };
  const close = () => {
    const isOpen = read().key !== null;
    set(closeAnswering(read()));
    return isOpen;
  };

  // An undo from before this chat opened must not move it.
  const reopened = useRef(returned);
  const reopen = useStableCallback((version: string) => {
    const request = inline.find((one) => answers.versionOf(one) === version);
    if (!request) return;
    set(openAnswering(read(), { key: request.requestId, request }));
    goTo(request.requestId);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Undo is pressed on a line or a key that knows no thread, and what it brought back opens where it was
  useEffect(() => {
    if (returned === reopened.current) return;
    reopened.current = returned;
    if (returned !== null) reopen(returned);
  }, [returned, reopen]);

  /** What agents did with the user's words, one entry for each time. */
  const news = items.flatMap((item) => {
    const { request } = item;
    if (!item.news || !request || !item.onComposer) return [];
    const said = answers.exchangeOf(request).latest.at(-1)?.id;
    return [{ item, id: [threadKey, item.key, request.questions[0]?.id, item.news, said].join() }];
  });
  const lastKeyAt = useRef(Number.NEGATIVE_INFINITY);
  /** Anything that opening a request would get in the way of. */
  const isBusy = () => {
    const box = composerTargetKey(messageTarget);
    return (
      read().key !== null ||
      blocking.length > 0 ||
      composerDraftHasUserContent(
        useComposerDraftStore.getState().getComposerDraft(messageTarget),
      ) ||
      countPreparingComposerImages(box) > 0 ||
      hasPendingKeys(box) ||
      pendingDraftWork.has(box) ||
      hasActiveVoiceInput(box) ||
      (performance.now() - lastKeyAt.current < COMPOSER_TYPING_IDLE_MS &&
        isEditableFocused(view.document.activeElement))
    );
  };
  /** Opens what an agent answered. What it finds the user busy for keeps its marker instead. */
  const openNews = useStableCallback(() => {
    if (view.document.visibilityState === "hidden") return;
    const isReturn = visited.current !== threadKey;
    visited.current = threadKey;
    const fresh = news.filter(({ id }) => !weighedNews.current.has(id) && !openedNews.has(id));
    for (const { id } of fresh) weighedNews.current.add(id);
    const first = fresh[0];
    if (!first || isBusy()) return;
    openedNews.add(first.id);
    set(openAnswering(read(), first.item));
    // It moves what is under the pointer. The focus stays where it is.
    spendInboxClicks(view, true);
    // Someone reading further up is not pulled away.
    if (isReturn) show(first.item.key);
  });
  const newsKey = news.map(({ id }) => id).join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an agent answers whenever it is done, and a window nobody sees waits until it is looked at
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (writes(event)) lastKeyAt.current = performance.now();
    };
    view.addEventListener("keydown", onKey, true);
    view.document.addEventListener("visibilitychange", openNews);
    return () => {
      view.removeEventListener("keydown", onKey, true);
      view.document.removeEventListener("visibilitychange", openNews);
    };
  }, [view, openNews]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the answer comes from the server, and whether it may open depends on what is typed in stores this view does not subscribe to
  useEffect(() => {
    if (loaded) openNews();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the key is each time an agent answered
  }, [loaded, threadKey, newsKey, openNews]);

  const isWholeAnswer = (request: PendingUserInput) => {
    const question = request.questions[0]!;
    return (
      attached?.requestId === request.requestId &&
      sendsOnPick(question, {
        holdsWords: holdsWords(request),
        onCard: isAnsweredOnCard(question),
      })
    );
  };
  const submit = (
    request: PendingUserInput,
    resolved: ProviderUserInputAnswers,
    task: ForkTaskClick | undefined,
  ) => {
    // The next request can hold a choice from before, which a second press would send.
    if (isInboxSettling(view)) return true;
    const draft = useComposerDraftStore.getState().getComposerDraft(messageTarget);
    const pick =
      typeof messageTarget !== "string" && draft?.modelSelectionExplicit && draft.activeProvider
        ? draft.modelSelectionByProvider[draft.activeProvider]
        : undefined;
    guard.onSend();
    const isOurs = answers.submit(request, resolved, task, pick);
    if (isOurs) spendInboxClicks(view, true);
    return isOurs;
  };

  /** Picks on the composer. True when that is the whole answer, which then goes out. */
  const pick = (
    request: PendingUserInput,
    questionId: string,
    value: string,
    /** Pressed where nothing shows what is picked, so it never lets go of it. */
    keeps: boolean,
  ) => {
    const question = request.questions.find(({ id }) => id === questionId);
    if (!threadRef || !question || isInboxSettling(view)) return false;
    if (!keeps || !readPicked(threadRef, request.requestId, question).includes(value))
      pickOption(threadRef, request.requestId, question, value);
    if (readPicked(threadRef, request.requestId, question).length === 0) return false;
    return getClientSettings().forkSendOnPick && isWholeAnswer(request);
  };
  const pickOpened = useStableCallback((request: PendingUserInput, value: string) =>
    pick(request, request.questions[0]!.id, value, true),
  );
  const sendPicked = useStableCallback((request: PendingUserInput, value?: string) => {
    const question = request.questions[0];
    if (!threadRef || !question || conflict || !isWholeAnswer(request)) return;
    const [picked] = readPicked(threadRef, request.requestId, question);
    if (picked === undefined || (value !== undefined && picked !== value)) return;
    submit(request, { [question.id]: picked }, undefined);
  });

  return {
    threadRef,
    now,
    inline,
    awake,
    forms,
    cards,
    answers,
    /** A bot's items that only this device draws in the chat. */
    reported,
    /** Everything the thread asks, and what of it is put off. */
    items,
    snoozed: inbox.snoozed,
    nowMs,
    /** The one open or shelved. */
    current: items.find(({ key }) => key === state.key) ?? null,
    request: state.request,
    isShelved: state.isShelved,
    /** Something that blocks the run has the composer. */
    isBlocked,
    /** The question the composer's text and send button are for. */
    attached,
    guard,
    /** What upstream's composer takes: that question, or else the forms that block the run. */
    inputs: attached ? [attached] : forms.length > 0 ? forms : NO_INPUTS,
    conflict,
    onOpen: useStableCallback(open),
    /** The first request, for the composer's button and its key. False with none. */
    openFirst: useStableCallback(() => {
      const first = items[0];
      if (first) open(first);
      return first !== undefined;
    }),
    onStep: useStableCallback((by: 1 | -1) => {
      const next = stepAnswering(read(), items, by);
      const item = next && items.find(({ key }) => key === next.key);
      if (item) open(item);
    }),
    onShelve: useStableCallback((isShelved: boolean) => {
      set({ ...read(), isShelved });
      focus();
    }),
    /** Back to the chat. True when a request was open. */
    leave: useStableCallback(() => {
      if (read().key === null || isBlocked) return false;
      close();
      focus();
      return true;
    }),
    onReply: useStableCallback((request: PendingUserInput) => {
      const item = items.find(({ key }) => key === request.requestId);
      if (item) open(item);
    }),
    onPick: useStableCallback((request: PendingUserInput, questionId: string, value: string) =>
      pick(request, questionId, value, false),
    ),
    /** A moment after the pick, unless something was typed or came up in between. */
    onSendPicked: useStableCallback((request: PendingUserInput) => sendPicked(request)),
    /** An option pressed in the chat: opens its request on the composer, and picks it there. */
    onPickInChat: useStableCallback((request: PendingUserInput, value: string) => {
      const item = items.find(({ key }) => key === request.requestId);
      const live = item?.request;
      if (!item?.onComposer || !live || isBlocked || isInboxSettling(view)) return;
      flushSync(() => open(item));
      if (sending.current !== null) clearTimeout(sending.current);
      sending.current = pickOpened(live, value)
        ? setTimeout(() => sendPicked(live, value), PICK_DELAY_MS)
        : null;
    }),
    submit,
    dismiss: (requestId: RuntimeRequestId) => {
      const isOurs = answers.dismiss(requestId);
      if (isOurs) spendInboxClicks(view, true);
      return isOurs;
    },
    /** Puts words that did not go out back in the box. */
    onEditReply: useStableCallback((request: PendingUserInput, words: string) => {
      if (!threadRef) return;
      writeReply(threadRef, request.requestId, request.questions[0]!, words);
      const item = items.find(({ key }) => key === request.requestId);
      if (item) open(item);
    }),
    holdsReply: () => attached !== null,
    /** Hands the composer back for something only a message can carry. What was typed stays. */
    release: useStableCallback(() => {
      if (attached) flushSync(() => set({ ...read(), isShelved: true }));
    }),
    onUseNewVersion: useStableCallback(() => {
      const question = live?.questions[0];
      if (!threadRef || !state.request || !live || !question) return;
      carryReply(threadRef, live.requestId, state.request.questions[0]!.id, question);
      set(openAnswering(read(), { key: live.requestId, request: live }));
      focus();
    }),
    onMoveToMessage: useStableCallback((requestId: RuntimeRequestId) => {
      if (!threadRef) return;
      moveReplyToMessage(threadRef, requestId);
      if (read().key === requestId) close();
      focus();
    }),
    /** What is typed while a question is open is a reply to it. */
    replyChanges:
      (change: (questionId: string, value: string) => void) =>
      (questionId: string, value: string) => {
        const question = attached?.questions.find(({ id }) => id === questionId);
        if (!threadRef || !attached || !question) return change(questionId, value);
        guard.onDraftChange();
        writeReply(threadRef, attached.requestId, question, value);
        // Emptying a reply that can no longer be sent lets go of it.
        if (conflict) follow();
      },
  };
}

/** A sign-in is done on its card alone, and has no words to type. */
const takesComposer = (request: PendingUserInput) =>
  takesReply(request) || !isAnsweredOnCard(request.questions[0]!);

export type ForkQuestions = ReturnType<typeof useForkQuestions> & {
  readonly cwd: string | undefined;
  readonly canOperate: boolean;
  readonly supportsAttachments: boolean;
  readonly onAnswer: (request: PendingUserInput, task?: ForkTaskClick) => void;
  readonly onDismiss: (requestId: RuntimeRequestId) => unknown;
};

export const ForkQuestionsContext = createContext<ForkQuestions | null>(null);

/** The chat with each decision where it was made, and what only this device draws in it. */
export const useForkRequestEntries = (entries: readonly TimelineEntry[]) =>
  placeForkRequests(entries, use(ForkQuestionsContext)?.reported);

/** A callback that hands the composer back first, for something only a message can carry. */
export const useReleasingReply = <Args extends ReadonlyArray<unknown>, Result>(
  forkQuestions: Pick<ReturnType<typeof useForkQuestions>, "release">,
  callback: (...args: Args) => Result,
) =>
  useStableCallback((...args: Args) => {
    forkQuestions.release();
    return callback(...args);
  });

/** Answering from a card of its own, with the composer's handler pointed at that card. */
export const useForkCardAnswer = <Scope extends Parameters<typeof scopeToRequest>[0]>(
  draftScope: Scope,
  advance: (
    taskClick: ForkTaskClick | undefined,
    scope: ReturnType<typeof scopeToRequest<Scope>>,
  ) => void,
) =>
  useStableCallback((request: PendingUserInput, taskClick?: ForkTaskClick) =>
    advance(taskClick, scopeToRequest(draftScope, request)),
  );
