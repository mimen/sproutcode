// fork: agent-messages. What ThreadFeed calls to filter a thread by who is talking.
import { useAtomMount, useAtomValue } from "@effect/atom-react";
import type { LegendListRef } from "@legendapp/list/react-native";
import { useRoute } from "@react-navigation/native";
import type {
  ForkAgentFilter,
  ForkAgentMessage,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type {
  ThreadFeedEntry,
  ThreadFeedFoldDisplay,
  ThreadFeedLatestRun,
} from "@t3tools/client-runtime/work-log/thread-feed";
import type { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { type RefObject, use, useEffect, useMemo, useRef, useState } from "react";

import { scopedThreadKey } from "../../lib/scopedEntities";
import { useStableCallback } from "../../lib/useStableCallback";
import { appAtomRegistry } from "../../state/atom-registry";
import {
  forkAgentFilterAtom,
  forkAgentPeersAtom,
  showAllInThread,
} from "../../state/fork-agent-filter";
import { useTimelineVisibleTurnItems } from "../../state/use-thread-detail";
import {
  createForkAgentArranger,
  createForkAgentReader,
  FORK_EVERYTHING,
  forkFilterHides,
  type ForkFeedRow,
} from "./forkAgentFeedRows";
import type { PendingThreadFeedEntry } from "./pending-thread-feed";
import { ThreadInspectorNavigationContext } from "./thread-inspector-navigation";

/** What the feed's rows are arranged by. Unset in a thread whose agents wrote to nobody. */
export interface ForkAgentFeed {
  readonly threadKey: string;
  readonly filter: ForkAgentFilter;
  readonly messages: readonly ForkAgentMessage[];
  readonly items: readonly OrchestrationV2TurnItem[];
}

interface FeedProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly detailRef: ScopedThreadRef | null;
  readonly feed: ReadonlyArray<ThreadFeedEntry>;
  readonly listRef: RefObject<LegendListRef | null>;
  readonly jumpToMessageId?: MessageId | null;
  readonly historyControls?:
    | {
        readonly hasMoreHistory: boolean;
        readonly loading: boolean;
        readonly error: string | null;
        readonly onLoadEarlier: () => void;
      }
    | undefined;
}

/** The list's props, with the calls that only sent a message taken out of the work log. */
export function useForkAgentFeed<Props extends FeedProps>(
  given: Props,
): Props & { readonly forkAgents?: ForkAgentFeed } {
  const { environmentId, detailRef } = given;
  const threadKey = scopedThreadKey(environmentId, given.threadId);
  const [read] = useState(createForkAgentReader);
  const { feed, messages, peers } = read(given.feed, environmentId);
  const picked = useAtomValue(forkAgentFilterAtom(threadKey));
  // A thread shown inside another one has no header to say or change what it leaves out.
  const inspected = use(ThreadInspectorNavigationContext) !== null;
  const filters = useRoute().name === "Thread" && !inspected;
  const filter = filters && messages.length > 0 ? picked : FORK_EVERYTHING;
  const filtered = filter.show !== "everything";
  useAtomMount(forkAgentPeersAtom(threadKey));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the header is drawn outside the feed, which alone knows the loaded messages
  useEffect(() => {
    if (filters) appAtomRegistry.set(forkAgentPeersAtom(threadKey), peers);
  }, [filters, threadKey, peers]);
  // Everything needs no turn's owner, so it does not read the thread a second time.
  const visible = useTimelineVisibleTurnItems(filtered ? detailRef : null);
  const items = useMemo(() => visible.map(({ item }) => item), [visible]);
  useForkHistoryFill(given, threadKey, filtered, items[0]?.id ?? null);
  return messages.length === 0
    ? given
    : { ...given, feed, forkAgents: { threadKey, filter, messages, items } };
}

/** How long a page's rows get to take their real height before the next one is asked for. */
const SETTLE_MS = 200;

/** A long bot thread can hold little of the user's own, and opening it must not read all of it. */
const MAX_FILL_PAGES = 3;

/**
 * T3 loads earlier history when the user scrolls up, which a filter can leave too few rows for.
 * Each page is asked for once, from where the thread starts now. After a few, the list's own
 * control for earlier history takes over.
 */
function useForkHistoryFill(
  props: FeedProps,
  threadKey: string,
  filtered: boolean,
  startsAt: string | null,
) {
  const { listRef, historyControls } = props;
  const askedFrom = useRef<string | null>(null);
  const filled = useRef({ threadKey, pages: 0 });
  const fill = useStableCallback(() => {
    const state = listRef.current?.getState();
    if (!filtered || props.jumpToMessageId || startsAt === null) return;
    if (!historyControls?.hasMoreHistory || historyControls.loading || historyControls.error)
      return;
    if (!state || state.dataKey !== threadKey || state.scrollLength <= 0) return;
    // A little more than the screen, or there would be nothing to scroll.
    if (state.contentLength > state.scrollLength * 1.25 || askedFrom.current === startsAt) return;
    if (filled.current.threadKey !== threadKey) filled.current = { threadKey, pages: 0 };
    if (filled.current.pages >= MAX_FILL_PAGES) return;
    filled.current.pages += 1;
    askedFrom.current = startsAt;
    historyControls.onLoadEarlier();
  });
  const loading = historyControls?.loading ?? false;
  const more = historyControls?.hasMoreHistory ?? false;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only the native list knows whether the rows a filter left fill the screen
  useEffect(() => {
    if (!filtered) {
      askedFrom.current = null;
      filled.current.pages = 0;
    }
    if (!filtered || !more || loading) return;
    let timer = setTimeout(fill, SETTLE_MS);
    const stop = listRef.current?.getState().listen("totalSize", () => {
      clearTimeout(timer);
      timer = setTimeout(fill, SETTLE_MS);
    });
    return () => {
      clearTimeout(timer);
      stop?.();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A new page that filters down to the same rows moves nothing, and the next one is due all the same.
  }, [filtered, more, loading, startsAt, listRef, fill]);
}

/**
 * The rows the thread's filter shows. All of them, once something it leaves out is asked for, or
 * once the user writes here while it shows only agents.
 */
export function useForkAgentRows(
  rows: ReadonlyArray<PendingThreadFeedEntry>,
  props: {
    readonly feed: ReadonlyArray<ThreadFeedEntry>;
    readonly latestRun: ThreadFeedLatestRun | null;
    readonly toolCallVisibility?: ThreadFeedFoldDisplay["toolCallVisibility"];
    readonly foldBackgroundUpdates?: boolean;
    readonly onOpenAgents?: unknown;
    readonly forkAgents?: ForkAgentFeed | undefined;
    readonly jumpToMessageId?: MessageId | null;
    /** The message the user just sent. */
    readonly anchorMessageId: MessageId | null;
  },
  expandedGroups: Readonly<Record<string, boolean>>,
): ReadonlyArray<ForkFeedRow> {
  const [arrange] = useState(createForkAgentArranger);
  const [all, setAll] = useState(false);
  const { forkAgents, jumpToMessageId, anchorMessageId } = props;
  const [sent, setSent] = useState(anchorMessageId);
  const filter = all || !forkAgents ? FORK_EVERYTHING : forkAgents.filter;
  const threadKey = forkAgents?.threadKey;
  const shown = forkAgents
    ? arrange({
        rows,
        items: forkAgents.items,
        messages: forkAgents.messages,
        filter,
        expandedGroups,
      })
    : rows;
  const wrote = sent !== anchorMessageId && anchorMessageId !== null;
  if (sent !== anchorMessageId) setSent(anchorMessageId);
  // The jump has to find its row in the commit that lands it, before the filter itself can change.
  if (
    forkAgents &&
    ((wrote && filter.show === "agents") ||
      (jumpToMessageId &&
        filter.show !== "everything" &&
        forkFilterHides(jumpToMessageId, shown, {
          feed: props.feed,
          presented: rows,
          latestRun: props.latestRun,
          display: {
            toolCallVisibility: props.toolCallVisibility ?? "showAll",
            foldBackgroundUpdates: props.foldBackgroundUpdates ?? false,
            hasSubagents: props.onOpenAgents !== undefined,
          },
          messages: forkAgents.messages,
        })))
  )
    setAll(true);
  else if (all && (!forkAgents || forkAgents.filter.show === "everything")) setAll(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the header shows the filter, and a render can't change what it reads
  useEffect(() => {
    if (all && threadKey !== undefined) showAllInThread(threadKey);
  }, [all, threadKey]);
  return shown;
}
