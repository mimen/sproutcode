// fork: agent-messages. Which messages a thread shows, and the exchange with one agent on its own.
import {
  forkAgentMessagesIn,
  type ForkAgentFilter,
  type ForkAgentMessage,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useLocation, useRouter } from "@tanstack/react-router";
import type { LegendListRef } from "@legendapp/list/react";
import { createContext, type RefObject, use, useEffect, useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useStableCallback } from "../../hooks/useStableCallback";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { resolveStorage } from "../../lib/storage";
import type { TimelineEntry } from "../../session-logic";
import { useQuietThreadVisibleTurnItemsValue } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import {
  arrangeForkAgentRows,
  readForkAgentThread,
  rowHolds,
  stretchHolding,
} from "./forkAgentTimeline";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import type { MessagesTimelineHistoryControls } from "./MessagesTimeline";

const EVERYTHING: ForkAgentFilter = { show: "everything" };
const JUST_ME: ForkAgentFilter = { show: "me" };
const NO_STRETCHES: ReadonlySet<string> = new Set();

interface ThreadChoice {
  /** Goes before the device's choice while this thread is open. */
  readonly filter: Exclude<ForkAgentFilter, { show: "me" }> | null;
  readonly openStretches: ReadonlySet<string>;
}
const NO_CHOICE: ThreadChoice = { filter: null, openStretches: NO_STRETCHES };

interface Choices {
  /** Remembered on this device, for every thread. */
  readonly justMe: boolean;
  readonly threads: Readonly<Record<string, ThreadChoice | undefined>>;
}
const useForkAgentChoice = create<Choices>()(
  persist((): Choices => ({ justMe: false, threads: {} }), {
    name: "t3code:fork-agent-messages:v1",
    storage: createJSONStorage(() =>
      resolveStorage(typeof window === "undefined" ? undefined : window.localStorage),
    ),
    partialize: ({ justMe }) => ({ justMe }),
  }),
);

const choose = (threadKey: string, change: (choice: ThreadChoice) => ThreadChoice) =>
  useForkAgentChoice.setState(({ threads }) => ({
    threads: { ...threads, [threadKey]: change(threads[threadKey] ?? NO_CHOICE) },
  }));

const setThreadFilter = (threadKey: string, filter: ThreadChoice["filter"]) =>
  choose(threadKey, (choice) => ({ ...choice, filter }));

export function setForkAgentFilter(threadKey: string, filter: ForkAgentFilter) {
  if (filter.show !== "agents") useForkAgentChoice.setState({ justMe: filter.show === "me" });
  setThreadFilter(threadKey, filter.show === "agents" ? filter : null);
}

export const toggleForkStretch = (threadKey: string, id: string) =>
  choose(threadKey, (choice) => {
    const openStretches = new Set(choice.openStretches);
    if (!openStretches.delete(id)) openStretches.add(id);
    return { ...choice, openStretches };
  });

export function useForkAgentFilter(threadKey: string): ForkAgentFilter {
  const justMe = useForkAgentChoice((state) => state.justMe);
  const chosen = useForkAgentChoice((state) => state.threads[threadKey]?.filter ?? null);
  return chosen ?? (justMe ? JUST_ME : EVERYTHING);
}

/** The loaded messages between agents of a thread, which a streaming reply does not change. */
const messageSelectors = new Map<
  EnvironmentId,
  (rows: ReadonlyArray<ThreadStructureVisibleTurnItem>) => ReadonlyArray<ForkAgentMessage>
>();
export function useForkAgentMessages(ref: ScopedThreadRef): ReadonlyArray<ForkAgentMessage> {
  let select = messageSelectors.get(ref.environmentId);
  if (!select) {
    select = (rows) =>
      forkAgentMessagesIn(
        rows.flatMap(({ item }) =>
          item.type === "user_message" || item.type === "dynamic_tool" ? [item] : [],
        ),
        ref.environmentId,
      );
    messageSelectors.set(ref.environmentId, select);
  }
  return useQuietThreadVisibleTurnItemsValue(ref, select);
}

interface Conversation {
  readonly thread: string;
  readonly peer: string;
  /** The message it was opened from. */
  readonly item: string;
}
declare module "@tanstack/react-router" {
  interface HistoryState {
    forkAgentConversation?: Conversation;
  }
}

/**
 * The exchange with one agent is an entry in the browser's history, so Back closes it, and going to
 * another thread leaves it behind. A pop-out's thread is not the page's location, so it has none.
 */
export function useForkAgentConversation(ref: ScopedThreadRef | null) {
  const router = useRouter();
  const inPopout = useOwnerWindow() !== window;
  const threadKey = ref && !inPopout ? scopedThreadKey(ref) : null;
  const asked = useLocation({ select: (location) => location.state.forkAgentConversation });
  const conversation = threadKey !== null && asked?.thread === threadKey ? asked : null;
  const to = (state: { forkAgentConversation?: Conversation }, replace: boolean) =>
    ref &&
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(ref),
      hash: true,
      search: true,
      state: ({ forkAgentConversation: _, ...rest }) => ({ ...rest, ...state }),
      replace,
      resetScroll: false,
    });
  const open = useStableCallback((peer: string, item: string) => {
    if (threadKey !== null)
      to({ forkAgentConversation: { thread: threadKey, peer, item } }, conversation !== null);
  });
  const leaving = useRef<Conversation | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward brings the same history entry back, which can then be left again
  useEffect(() => {
    if (conversation === null) leaving.current = null;
  }, [conversation]);
  const leave = useStableCallback(() => {
    // Back takes a moment, and a second Escape must not go back twice.
    if (conversation === null || leaving.current === conversation) return;
    leaving.current = conversation;
    if (router.history.canGoBack()) router.history.back();
    else to({}, true);
  });
  return { conversation, open: threadKey === null ? null : open, leave };
}

interface ForkAgentView {
  readonly threadKey: string;
  readonly filter: ForkAgentFilter;
  readonly openStretches: ReadonlySet<string>;
  /** Null where there is no room for it: an agent's name then opens its thread. */
  readonly openConversation: ((peer: string, item: string) => void) | null;
}
/** Null in a timeline without the header's control, which shows everything. */
export const ForkAgentViewContext = createContext<ForkAgentView | null>(null);

export function useForkAgentView(
  threadKey: string | null,
  openConversation: ForkAgentView["openConversation"],
): ForkAgentView | null {
  const filter = useForkAgentFilter(threadKey ?? "");
  const openStretches = useForkAgentChoice(
    (state) => state.threads[threadKey ?? ""]?.openStretches ?? NO_STRETCHES,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the chosen agent and the opened stretches belong to this visit of the thread, and live outside the tree for the header
  useEffect(() => {
    if (threadKey === null) return;
    return () => {
      useForkAgentChoice.setState(({ threads }) => ({
        threads: { ...threads, [threadKey]: undefined },
      }));
    };
  }, [threadKey]);
  return threadKey === null ? null : { threadKey, filter, openStretches, openConversation };
}

type Reveal = (id: string) => "shown" | "revealed" | "absent";
/** By thread, for the jumps to a row that start outside the rows themselves. */
const revealers = new Map<string, Reveal>();
export const revealForkAgentRow = (threadKey: string, id: string) => revealers.get(threadKey)?.(id);

export function useForkAgentRows(
  rows: MessagesTimelineRow[],
  entries: ReadonlyArray<TimelineEntry>,
  environmentId: EnvironmentId,
) {
  const view = use(ForkAgentViewContext);
  const thread = readForkAgentThread(entries, environmentId);
  const filter = view?.filter ?? EVERYTHING;
  const openStretches = view?.openStretches ?? NO_STRETCHES;
  const shown = arrangeForkAgentRows({ rows, entries, thread, filter, openStretches });
  /** Changes what the thread shows when that is all that hides the row of a message or a call. */
  const reveal: Reveal = useStableCallback((id) => {
    if (shown.some((row) => rowHolds(row, id))) return "shown";
    if (view === null || filter.show === "everything" || thread.messages.length === 0)
      return "absent";
    const all = arrangeForkAgentRows({ rows, entries, thread, filter: EVERYTHING, openStretches });
    if (!all.some((row) => rowHolds(row, id))) return "absent";
    const stretch = filter.show === "me" ? stretchHolding({ rows, entries, thread }, id) : null;
    if (stretch === null) setThreadFilter(view.threadKey, { show: "everything" });
    else toggleForkStretch(view.threadKey, stretch);
    return "revealed";
  });
  const threadKey = view?.threadKey;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lends the Inbox jumps and a bot's reply the one list that can show the row they want
  useLayoutEffect(() => {
    if (threadKey === undefined) return;
    revealers.set(threadKey, reveal);
    return () => void revealers.delete(threadKey);
  }, [threadKey, reveal]);
  return {
    rows: shown,
    reveal,
    /** Names the filter when it leaves rows out, so that a loaded page may add nothing to see. */
    leavesOut:
      shown === rows || filter.show === "everything"
        ? null
        : filter.show === "agents"
          ? `agents:${filter.only ?? ""}`
          : "me",
  };
}

type Agents = ReturnType<typeof useForkAgentRows>;

/** Brings `id` out of hiding once for each `key`, as soon as it is loaded. */
function useReveal(agents: Agents, key: string | null, id: string | null) {
  const done = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- find and citations ask for a row that the filter, which the header shares, can leave out
  useLayoutEffect(() => {
    if (key === null || id === null) done.current = null;
    else if (done.current !== key && agents.reveal(id) !== "absent") done.current = key;
  }, [agents, key, id]);
}

export function useForkAgentTargets(
  agents: Agents,
  find: { readonly entryId: string; readonly navigationId: number } | null,
  citation: { readonly key: string; readonly citation: { readonly messageId: string } } | null,
  sentMessageId: string | null,
) {
  useReveal(agents, find && `${find.navigationId}:${find.entryId}`, find?.entryId ?? null);
  useReveal(agents, citation?.key ?? null, citation?.citation.messageId ?? null);
  const view = use(ForkAgentViewContext);
  // Agents would leave out what the user sends from there, so sending goes back to the usual view.
  const onSend = useStableCallback(() => {
    if (view?.filter.show === "agents") setThreadFilter(view.threadKey, null);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the filter lives outside the tree, and sending is known here only by the message the list moves to
  useLayoutEffect(() => {
    if (sentMessageId !== null) onSend();
  }, [sentMessageId, onSend]);
}

const FILL_CHECK_MS = 150;
const FILL_CHECKS = 10;
/** As on the phone. Just me is on for every thread, and must not read all of a long one's history. */
const MAX_FILL_PAGES = 3;

/**
 * A filter can leave too little to scroll, and only scrolling loads earlier turns. This asks for a
 * few pages while the view is at its top, and then leaves it to the list's own "Load earlier turns".
 */
export function useForkHistoryFill(
  { leavesOut }: Agents,
  listRef: RefObject<LegendListRef | null>,
  history: MessagesTimelineHistoryControls | undefined,
  /** While something else decides where the list is. */
  isHeld: boolean,
) {
  const threadKey = use(ForkAgentViewContext)?.threadKey;
  const scope = leavesOut === null ? null : `${threadKey}\n${leavesOut}`;
  const filled = useRef({ scope, pages: 0 });
  const load = useStableCallback(() => {
    const scroller: HTMLElement | null | undefined = listRef.current?.getScrollableNode();
    if (!history || isHeld || !scroller || scroller.scrollTop > 1) return false;
    filled.current.pages += 1;
    history.onLoadEarlier();
    return true;
  });
  const canLoad = history?.hasMoreHistory === true && !history.loading && history.error === null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- whether the rows fill the list is known only once they are laid out
  useEffect(() => {
    if (filled.current.scope !== scope) filled.current = { scope, pages: 0 };
    if (scope === null || !canLoad || filled.current.pages >= MAX_FILL_PAGES) return;
    let checks = 0;
    const timer = setInterval(() => {
      checks += 1;
      if (load() || checks === FILL_CHECKS) clearInterval(timer);
    }, FILL_CHECK_MS);
    return () => clearInterval(timer);
  }, [scope, canLoad, load]);
}
