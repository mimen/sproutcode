import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  type Answering,
  answeringConflict,
  answeringId,
  type AnsweringItem,
  closeAnswering,
  dueToOpen,
  followAnswering,
  NOT_ANSWERING,
  openAnswering,
  putAwayIds,
  stepAnswering,
} from "@t3tools/client-runtime/state/fork-answering";
import { asksWords } from "@t3tools/client-runtime/state/fork-answering";
import {
  splitForkShips,
  forkItemTopic,
  withForkTimes,
  withoutForkShips,
} from "@t3tools/client-runtime/state/fork-item";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkItemRequest,
  isForkAnsweredHere,
  isForkShownOpen,
} from "@t3tools/client-runtime/state/fork-shown-requests";
import { forkThreadSecretEntry } from "@t3tools/client-runtime/state/fork-thread-answers";
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { ForkWindows } from "@t3tools/client-runtime/state/fork-calendar";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { resolveActiveThreadRun } from "@t3tools/client-runtime/state/thread-workflows";
import {
  splitQuestions,
  takesReply,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import * as DateTime from "effect/DateTime";
import { createContext, use, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  composerDraftHasUserContent,
  composerTargetKey,
  type ComposerThreadTarget,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { useSettledMinute } from "../../hooks/useSettledMinute";
import { useStableCallback } from "../../hooks/useStableCallback";
import { isEditableFocused } from "../../lib/editableFocus";
import { placeForkRequests } from "../../forkRequestEntries";
import type { PendingUserInput, TimelineEntry } from "../../session-logic";
import { useThreadStructureValue } from "../../state/entities";
import { usePendingUserInputAnswers } from "../../questionAttachments";
import { readForkInboxRow, refreshForkInbox, useForkShown } from "../../state/forkInbox";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { isInboxSettling, spendInboxClicks } from "../inbox/inboxClicks";
import { inboxSession } from "../inbox/inboxSession";
import { hasActiveVoiceInput } from "../../speech/voiceInputSession";
import type { ChatComposerHandle } from "./ChatComposer";
import { COMPOSER_TYPING_IDLE_MS } from "./composerTypingGuard";
import { showInChat, useForkChatPlace } from "./forkChatPlace";
import { isOnCard } from "./forkComposerRequests";
import { closeQuestion, isQuestionClosed } from "./forkClosedQuestions";
import { focusAccessField, forgetWriting, noteTyping } from "./forkAccessFocus";
import { asksForAccess } from "./ForkAccessQuestion";
import {
  type ForkDraftItem,
  selectForkClosedSecrets,
  selectForkPendingCards,
} from "./forkInboxCredentials";
import { snoozedDraftUntil, snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import {
  drawReportedItem,
  type ForkReadItem,
  isReportedQuestion,
  NO_READ_ITEMS,
  readReportedItem,
  useForkReadItems,
} from "./forkOpenedItems";
import {
  carryReply,
  moveReplyToDraft,
  moveReplyToMessage,
  pickOption,
  requestHoldsText,
  scopeToRequest,
  useAnswering,
  writeReply,
} from "./forkQuestionDrafts";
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
  /** A secure card, which is drawn on the composer and keeps what is typed to itself. */
  readonly secret: SecretRequestItem | null;
  /** Where it is in the chat. Null for one the composer shows, which is not there. */
  readonly itemId: string | null;
}

const NO_INPUTS: PendingUserInput[] = [];
const NOTHING_SHOWN: NonNullable<ThreadStructure["thread"]["forkShown"]> = [];

/** A key that puts something in a field, unlike Escape, an arrow or a shortcut. */
const writes = ({ key, ctrlKey, metaKey }: KeyboardEvent) =>
  !ctrlKey &&
  !metaKey &&
  (key.length === 1 || ["Backspace", "Delete", "Process", "Dead", "Unidentified"].includes(key));

/** What came back to the user that has opened by itself, so that closing it keeps it closed. */
const openedNews = new Set<string>();

/** What an entry whose question is not read yet is answered on, by its category. */
const CARD_KINDS: ReadonlySet<string> = new Set(["task"]);

export function useForkQuestions(
  input: {
    readonly environmentId: EnvironmentId;
    readonly activeThreadId: ThreadId | null;
    readonly serverProjection: Pick<ThreadStructure, "thread" | "runtimeRequests" | "runs"> | null;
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
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const loaded = projection !== null && projection.thread.id === threadRef?.threadId;
  const shown = useForkShown(
    loaded ? threadRef : null,
    (loaded && projection.thread.forkShown) || NOTHING_SHOWN,
  );
  const { inline: asked, forms } = splitQuestions(requests);
  const { returned, closed } = useAtomValue(inboxSession.stateAtom);
  const isClosedHere = (owner: ScopedThreadRef, key: string) =>
    [...closed].some((one) => one.startsWith(`${forkInboxEntryId({ ...owner, key })}\n`));
  const reported = useForkReadItems((all) =>
    threadKey === null ? NO_READ_ITEMS : (all[threadKey] ?? NO_READ_ITEMS),
  ).filter(
    ({ request: { requestId } }) =>
      threadRef !== null &&
      !projection?.runtimeRequests.some(({ id }) => id === requestId) &&
      // Gone from the list once its bot drops it, and a moment before the thread has its answer.
      (readForkInboxRow({ ...threadRef, key: requestId }) !== null ||
        isClosedHere(threadRef, requestId)),
  );
  const openShown = shown.filter(
    (one) =>
      isForkShownOpen(one) &&
      (one.entry !== null ||
        (one.request !== null &&
          isClosedHere({ environmentId, threadId: one.ref.threadId }, one.request.requestId))),
  );
  // Read apart from the projection, whose outline leaves rows out. A draft has no detail to read.
  const cards = useThreadStructureValue(loaded ? threadRef : null, selectForkPendingCards);
  const drafts = cards.filter(
    (card): card is ForkDraftItem =>
      card.type === "comma_draft" && card.forkSettledAs === undefined,
  );
  const secrets = cards.filter((card) => card.type === "secret_request");
  const closedSecrets = useThreadStructureValue(
    loaded ? threadRef : null,
    selectForkClosedSecrets,
  ).split("\n");
  const requested = [
    ...asked,
    ...drafts.map((draft) =>
      forkItemRequest(draft, DateTime.formatIso(draft.startedAt ?? draft.updatedAt)),
    ),
    ...reported.map(({ request }) => request),
    ...openShown.flatMap(({ request }) => request ?? []),
  ];
  // The pull request's card has the button that ships it, so nothing else here offers that.
  const inline = requested.map(withoutForkShips).map(withForkTimes);
  const state = useAnswering((all): Answering<PendingUserInput> =>
    threadKey === null ? NOT_ANSWERING : (all[threadKey] ?? NOT_ANSWERING),
  );
  const answers = useForkThreadAnswers({
    threadRef,
    loaded,
    inline,
    drafts,
    shown,
    attached: state.isShelved ? null : state.request,
    savedModel: projection?.thread.modelSelection,
  });
  /** What the user is done with for now, whether it is on its way or with the agent. */
  const isDone = (key: string) =>
    answers.isGone(key) ||
    inline.some((request) => request.requestId === key && answers.isLeaving(request));
  const isOver = (key: string) =>
    isDone(key) ||
    closedSecrets.includes(key) ||
    projection?.runtimeRequests.some(({ id, status }) => id === key && status !== "pending") ===
      true;
  const sleepsAt = (request: PendingUserInput, at: number) =>
    snoozedQuestionUntil(request.questions[0], at) ??
    snoozedDraftUntil(
      drafts.find((draft) => String(draft.id) === request.requestId),
      at,
    );
  const isAsleep = (secret: SecretRequestItem, at: number) =>
    Date.parse(secret.forkSnoozedUntil ?? "") > at;
  // The whole chat hangs on this, so it renders again when one wakes and not once a minute.
  const nowMs = useSettledMinute((at) =>
    [
      ...inline.flatMap((request) => (sleepsAt(request, at) ? [request.requestId] : [])),
      ...secrets.flatMap((secret) => (isAsleep(secret, at) ? [secret.id] : [])),
    ].join(),
  );
  const awake = inline.filter((request) => !isDone(request.requestId) && !sleepsAt(request, nowMs));

  const inbox = useForkThreadInbox({
    threadRef,
    shown: shown.map(({ entry }) => entry),
    isOver,
  });
  const listed = new Set(inbox.open.map(({ key }) => key));
  const items = [
    ...inbox.open,
    // Asked since the list was read.
    ...awake.flatMap((request) => {
      const entry =
        listed.has(request.requestId) || answers.isShown(request.requestId)
          ? null
          : answers.entryOf(request);
      return entry ? [entry] : [];
    }),
    ...secrets.flatMap((item) =>
      !threadRef || listed.has(item.id) || isAsleep(item, nowMs)
        ? []
        : [
            forkThreadSecretEntry(
              threadRef,
              item,
              DateTime.formatIso(item.startedAt ?? item.updatedAt),
              readForkInboxRow({ ...threadRef, key: item.id }),
            ),
          ],
    ),
  ].map((entry): ForkRequestItem => {
    const request = awake.find(({ requestId }) => requestId === entry.key) ?? null;
    const card = cards.find(({ id }) => id === entry.key);
    const question = request?.questions[0];
    const secret = card?.type === "secret_request" ? card : null;
    return {
      key: entry.key,
      entry,
      request,
      secret,
      onComposer: question
        ? !isOnCard(question)
        : secret !== null ||
          ((isReportedQuestion(entry) || entry.answeredIn !== undefined) &&
            !CARD_KINDS.has(entry.category)),
      topic: request ? forkItemTopic(request) : "",
      news: request ? answers.newsOf(request) : entry.talk?.news,
      itemId: question
        ? isOnCard(question)
          ? `item:${entry.key}`
          : null
        : secret
          ? null
          : (card?.id ?? null),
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
  /** Goes to what is in the chat, and reads what is not in the thread yet, and the one after it. */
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
  /** The draft its agent wrote in place of this one, which has another id. */
  const replacementOf = (requestId: string) =>
    inline.find((request) => {
      const item = answers.itemOf(request);
      return (
        item.type === "comma_draft" && item.forkReplaces?.some((id) => String(id) === requestId)
      );
    });
  const follow = useStableCallback(() => {
    const before = read();
    const anew =
      before.request && !items.some(({ key }) => key === before.key) && !isDone(before.key!)
        ? replacementOf(before.request.requestId)
        : undefined;
    const current =
      anew && !holdsWords(before.request)
        ? openAnswering(before, { key: anew.requestId, request: anew })
        : before;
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
  const visited = useRef<string | null>(null);
  const weighed = useRef(new Set<string>());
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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- what was open is let go when the user leaves, and whether it opens again is decided when they come back
  useLayoutEffect(
    () => () => {
      visited.current = null;
      weighed.current.clear();
      forgetWriting(view.document);
      if (threadKey !== null) useAnswering.setState({ [threadKey]: undefined });
    },
    [threadKey, view],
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
  const live =
    state.request &&
    (inline.find(({ requestId }) => requestId === state.key) ??
      replacementOf(state.request.requestId));
  const over = shown.find(({ request }) => request?.requestId === state.key)?.item;
  const status = projection?.runtimeRequests.find(({ id }) => id === state.key)?.status;
  const conflict = answeringConflict(state.request, {
    live,
    isDone: state.request !== null && isDone(state.request.requestId),
    isResolved: over ? over.status === "completed" : status === "resolved",
  });

  /** Requests of other threads that are over and still hold words typed here. */
  const unsent = usePendingUserInputAnswers((all) =>
    threadRef
      ? shown
          .flatMap(({ request, ref }) =>
            request &&
            !inline.includes(request) &&
            (requestHoldsText(threadRef, request) ||
              [request.requestId, ref.requestId].some((id) =>
                Object.values(
                  all[userInputDraftKey(environmentId, threadRef.threadId, id)] ?? {},
                ).some((draft) => draft.customAnswer?.trim()),
              ))
              ? [request.requestId]
              : [],
          )
          .join("\n")
      : "",
  ).split("\n");
  /** Those the chat draws: open, answered here, or with words that did not go out. */
  const drawn = shown.flatMap((one): ForkReadItem[] => {
    const { item, request, ref } = one;
    if (!threadRef || !item || !request) return [];
    const isDrawn = openShown.includes(one)
      ? answers.doneAs(request) !== "dismiss"
      : isForkAnsweredHere(one, threadRef) || unsent.includes(request.requestId);
    return isDrawn ? [readOf(item, request, ref.at)] : [];
  });

  const focus = () => input.composerRef.current?.focusAtEnd();
  const open = (item: ForkRequestItem) => {
    if (isAccess(item)) {
      // What is typed next can be a password, so the reply box never gets the cursor here.
      flushSync(() => set(openAnswering(read(), item)));
      show(item.key);
      focusAccessField(view.document);
      return;
    }
    set(openAnswering(read(), item));
    show(item.key);
    if (!isBlocked) focus();
  };
  const close = () => {
    const isOpen = read().key !== null;
    set(closeAnswering(read()));
    return isOpen;
  };
  /** The user put the card away, so nothing on it opens by itself again. */
  const keepClosed = () => {
    if (threadRef) putAwayIds(threadRef, read().request, awake).forEach(closeQuestion);
    for (const { secret } of items) if (secret) closeQuestion(secretId(secret));
  };

  /** Another page leads to a request by its place in the chat, where an open one is not. */
  const place = useForkChatPlace((state) => state.place);
  const sought =
    threadKey !== null && place && scopedThreadKey(place.threadRef) === threadKey
      ? items.find(
          ({ key, request, secret, itemId }) =>
            (request || secret) &&
            !itemId &&
            (place.itemId === key || place.itemId === `item:${key}`),
        )
      : undefined;
  const openSought = useStableCallback(() => {
    useForkChatPlace.setState({ place: null });
    if (sought) open(sought);
  });
  const isSought = sought !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a link on another page was followed, and what it leads to is known only once this thread is loaded
  useEffect(() => {
    if (isSought) openSought();
  }, [isSought, openSought]);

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

  /** What came back to the user: an agent's answer, or their own words or answer that did not go out. */
  const news = items.flatMap((item) => {
    const { request } = item;
    if (!request || !item.onComposer) return [];
    const unsent = answers.exchangeOf(request).unsent.at(-1);
    const why =
      item.news ?? answers.errorOf(request) ?? (unsent?.phase === "failed" ? "failed" : undefined);
    if (!why) return [];
    return [{ item, id: [threadKey, item.key, request.questions[0]?.id, why, unsent?.id].join() }];
  });
  /** What the thread asks or shows. What a bot only reported waits until the user goes to it. */
  const asks = items.flatMap((item) =>
    threadRef && item.request && item.onComposer && !isReportedQuestion(item.entry)
      ? [{ item, id: answeringId(threadRef, item.request) }]
      : [],
  );
  /** Access the agent cannot go on without, so it does not wait for its turn to end. */
  const access = items.flatMap((item) => {
    const { request, secret } = item;
    if (!threadRef || !isAccess(item) || isReportedQuestion(item.entry)) return [];
    if (secret?.forkAccess?.waiting) return [];
    return [{ item, id: secret ? secretId(secret) : answeringId(threadRef, request!) }];
  });
  /** The turn that ended last. Null while the agent works. */
  const endedTurn =
    projection && resolveActiveThreadRun(projection) === null
      ? (projection.runs.at(-1)?.id ?? "")
      : null;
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
  /**
   * Opens what came back, or else a question that is still open once its agent is done. What it finds
   * the user busy for waits for the next turn to end, or for the user to come back to the thread.
   */
  const openByItself = useStableCallback(() => {
    if (view.document.visibilityState === "hidden") return;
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
    if (!first || isBusy()) return;
    openedNews.add(first.id);
    set(openAnswering(read(), first.item));
    // It moves what is under the pointer. The focus stays where it is, and so do the keys.
    spendInboxClicks(view);
    show(first.item.key);
  });
  const dueKey = [endedTurn, ...[...news, ...asks, ...access].map(({ id }) => id)].join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an agent is done whenever it is done, and a window nobody sees waits until it is looked at
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!writes(event) && event.key !== "Enter") return;
      noteTyping(event, view.document);
      if (writes(event)) lastKeyAt.current = performance.now();
    };
    const onClick = ({ target }: MouseEvent) => {
      if (
        target instanceof Element &&
        target.closest("[data-chat-composer-main-surface] [type=submit]")
      )
        forgetWriting(view.document);
    };
    view.addEventListener("keydown", onKey, true);
    view.addEventListener("click", onClick, true);
    view.document.addEventListener("visibilitychange", openByItself);
    return () => {
      view.removeEventListener("keydown", onKey, true);
      view.removeEventListener("click", onClick, true);
      view.document.removeEventListener("visibilitychange", openByItself);
    };
  }, [view, openByItself]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the server says when a turn ends or an agent answers, and whether something may open depends on what is typed in stores this view does not subscribe to
  useEffect(() => {
    if (loaded) openByItself();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the key is each turn that ended and everything that can open
  }, [loaded, threadKey, dueKey, openByItself]);

  /** The model picked in the composer, for the run an answer starts. */
  const readPick = () => {
    const draft = useComposerDraftStore.getState().getComposerDraft(messageTarget);
    return typeof messageTarget !== "string" &&
      draft?.modelSelectionExplicit &&
      draft.activeProvider
      ? draft.modelSelectionByProvider[draft.activeProvider]
      : undefined;
  };
  const submit = (
    request: PendingUserInput,
    resolved: ProviderUserInputAnswers,
    task: ForkTaskClick | undefined,
  ) => {
    // The next request can hold a choice from before, which a second press would send.
    if (isInboxSettling(view)) return true;
    guard.onSend();
    const isOurs = answers.submit(request, resolved, task, readPick());
    if (isOurs) spendInboxClicks(view, true);
    return isOurs;
  };

  return {
    threadRef,
    inline,
    awake,
    forms,
    answers,
    /** What only this device draws in the chat: a bot's items, and requests of other threads. */
    reported: [
      // Nobody asked an open one here, so the chat has no place for it until it is over.
      ...reported.filter(
        ({ item, request }) =>
          item.status !== "waiting" ||
          answers.doneAs(request) !== null ||
          isOnCard(request.questions[0]!),
      ),
      ...drawn,
    ],
    /** Everything the thread asks, and what of it is put off. */
    items,
    snoozed: inbox.snoozed,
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
      if (isShelved) keepClosed();
      set({ ...read(), isShelved });
      focus();
    }),
    /** Back to the chat. True when a request was open. */
    leave: useStableCallback(() => {
      if (read().key === null || isBlocked) return false;
      keepClosed();
      close();
      focus();
      return true;
    }),
    onReply: useStableCallback((request: PendingUserInput) => {
      const item = items.find(({ key }) => key === request.requestId);
      if (item) open(item);
    }),
    /** Picks on the composer. Only Send sends it. */
    onPick: useStableCallback((request: PendingUserInput, questionId: string, value: string) => {
      const question = request.questions.find(({ id }) => id === questionId);
      if (threadRef && question && !isInboxSettling(view))
        pickOption(threadRef, request.requestId, question, value);
      // The cursor goes to where the words are missing.
      if (question && asksWords(question, [value])) focus();
    }),
    submit,
    /** The ways to ship what it asks about, which are none of its answers. */
    shipsOf: ({ requestId }: PendingUserInput) => {
      const question = requested.find((one) => one.requestId === requestId)?.questions[0];
      return question ? splitForkShips(question).ships : [];
    },
    /** Sends exactly that way to ship, and never with words still in the composer. */
    ship: useStableCallback((request: PendingUserInput, label: string) => {
      if (isInboxSettling(view) || holdsWords(request)) return;
      answers.ship(request, label, readPick());
      spendInboxClicks(view, true);
    }),
    /** Sends the draft, and never with words still in the composer. */
    sendDraft: useStableCallback((request: PendingUserInput, action: ForkCommaDraftAction) => {
      if (isInboxSettling(view) || holdsWords(request)) return;
      guard.onSend();
      answers.sendDraft(request, action);
      spendInboxClicks(view, true);
    }),
    /** Accepts the invite as it stands on screen, and never with words still in the composer. */
    accept: useStableCallback((request: PendingUserInput, label: string) => {
      if (isInboxSettling(view) || holdsWords(request)) return;
      guard.onSend();
      answers.accept(request, label);
      spendInboxClicks(view, true);
    }),
    /** Hands the picked times to the bot, which writes the message. */
    offerTimes: useStableCallback(
      (request: PendingUserInput, windows: ForkWindows, labels: readonly string[]) => {
        if (isInboxSettling(view) || holdsWords(request)) return;
        guard.onSend();
        answers.offerTimes(request, windows, labels);
        spendInboxClicks(view, true);
      },
    ),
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
      if (live.requestId === state.request.requestId)
        carryReply(threadRef, live.requestId, state.request.questions[0]!.id, question);
      else moveReplyToDraft(threadRef, state.request, live);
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
      (
        change: (questionId: string, value: string) => void,
        /** Tells the composer that the words are its own, or it moves the cursor to their end. */
        writePrompt: (value: string) => void,
      ) =>
      (questionId: string, value: string) => {
        const question = attached?.questions.find(({ id }) => id === questionId);
        if (!threadRef || !attached || !question) return change(questionId, value);
        guard.onDraftChange();
        writePrompt(value);
        writeReply(threadRef, attached.requestId, question, value);
        // Emptying a reply that can no longer be sent lets go of it.
        if (conflict) follow();
      },
  };
}

/** A password, a code or a sign-in. It is done on its card alone, and has no words to type. */
const isAccess = ({ request, secret }: Pick<ForkRequestItem, "request" | "secret">) =>
  secret !== null || (request !== null && asksForAccess(request.questions[0]!));

const takesComposer = (request: PendingUserInput) => {
  const question = request.questions[0]!;
  return takesReply(request) || (!isOnCard(question) && !asksForAccess(question));
};

/** Each step of a sign-in is another one, which the user has not put away yet. */
const secretId = ({ threadId, id, forkRevision }: SecretRequestItem) =>
  JSON.stringify(["secret", threadId, id, forkRevision]);

export type ForkQuestions = ReturnType<typeof useForkQuestions> & {
  readonly cwd: string | undefined;
  readonly canOperate: boolean;
  readonly supportsAttachments: boolean;
  readonly onAnswer: (request: PendingUserInput, task?: ForkTaskClick) => void;
  readonly onDismiss: (requestId: RuntimeRequestId) => unknown;
};

export const ForkQuestionsContext = createContext<ForkQuestions | null>(null);

const readByItem = new WeakMap<ForkReadItem["item"], ForkReadItem>();
/** The same object for the same read, or the chat would be placed anew each time. */
function readOf(item: ForkReadItem["item"], request: PendingUserInput, openedAt: string) {
  const known = readByItem.get(item);
  if (known?.openedAt === openedAt) return known;
  const read: ForkReadItem = { item, request, openedAt };
  readByItem.set(item, read);
  return read;
}

/** The chat in the order things happened, with what only this device draws in it. */
export const useForkRequestEntries = (entries: readonly TimelineEntry[]) => {
  const questions = use(ForkQuestionsContext);
  return placeForkRequests(entries, questions?.reported, questions?.answers.pressed);
};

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
