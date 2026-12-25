import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { useForkInboxCounts } from "../../state/fork-inbox-list";
import type { ThreadListShelfSpacerItem } from "../threads/thread-list-shelf-anchor";
import type { ThreadListRowItem } from "../threads/threadList";
import {
  type ForkBotsTabItem,
  forkBotsTabItemsEqual,
  isForkBotsTabItem,
  useForkBotsTab,
} from "./ForkBotsTabList";
import { ForkNeedsYouHeader, type ForkNeedsYouItem, type useForkThreadList } from "./ForkNeedsYou";

type Listed = { readonly type: string };
type BotsInput = Parameters<typeof useForkBotsTab>[0];

/** The rows only the fork puts in Chats: its bots, and the heading over what waits on the user. */
export type ForkHomeItem = ForkBotsTabItem | ForkNeedsYouItem;

const isNeedsYou = (item: Listed): item is ForkNeedsYouItem => item.type === "list-fork-needs-you";
export const isForkHomeItem = (item: Listed): item is ForkHomeItem =>
  isForkBotsTabItem(item) || isNeedsYou(item);

export const forkHomeItemsEqual = (previous: Listed, item: Listed) =>
  isNeedsYou(previous) && isNeedsYou(item)
    ? previous.count === item.count && previous.expanded === item.expanded
    : forkBotsTabItemsEqual(previous, item);

/** fork: bots-tab, bots, inbox. Upstream's list with the fork's rows in it, or the bots tab's own. */
export function useForkHomeList(
  home: Pick<BotsInput, "threads" | "bulkActions" | "onPinThread" | "onUnpinThread"> & {
    readonly selectedEnvironmentId: BotsInput["environmentId"];
  },
  list: Pick<BotsInput, "now" | "queuedThreadKeys" | "resolvedSnoozePresets"> & {
    readonly needsYou: ReturnType<typeof useForkThreadList>["needsYou"];
    readonly threadListItems: ReadonlyArray<ThreadListRowItem>;
  },
  shown: {
    readonly selectedThreadKey: string | null;
    readonly scopedProjectGroup: unknown;
    readonly hasSearchQuery: boolean;
    readonly sidebarSurface: boolean;
  },
  selectThread: (thread: EnvironmentThreadShell) => void,
  insertSpacer: (
    items: ReadonlyArray<ThreadListRowItem>,
  ) => ReadonlyArray<ThreadListRowItem | ThreadListShelfSpacerItem>,
) {
  const { needsYou, threadListItems } = list;
  const spaced = insertSpacer(threadListItems);
  const inboxCount = useForkInboxCounts();
  const pane = shown.sidebarSurface ? "sidebar" : "screen";
  const { items, threadItems, inlineItems, header, renderItem, frame, extraData } = useForkBotsTab({
    routeThreadKey: shown.selectedThreadKey,
    waitingElsewhere: needsYou.waiting,
    projectFiltered: shown.scopedProjectGroup !== null,
    inboxCount,
    threads: home.threads,
    environmentId: home.selectedEnvironmentId,
    searching: shown.hasSearchQuery,
    now: list.now,
    queuedThreadKeys: list.queuedThreadKeys,
    resolvedSnoozePresets: list.resolvedSnoozePresets,
    pane,
    onSelectThread: selectThread,
    onPinThread: home.onPinThread,
    onUnpinThread: home.onUnpinThread,
    bulkActions: home.bulkActions,
  });
  const homeListItems: ReadonlyArray<ThreadListRowItem | ThreadListShelfSpacerItem | ForkHomeItem> =
    items ??
    (inlineItems || needsYou.header.length > 0
      ? [...(inlineItems ?? []), ...needsYou.header, ...spaced]
      : spaced);
  return {
    homeListItems,
    selectableItems: threadItems ?? threadListItems,
    hasShelves: items !== null || spaced !== threadListItems,
    inboxCount,
    header,
    frame,
    extraData,
    renderItem: (item: ForkHomeItem) =>
      isNeedsYou(item) ? (
        <ForkNeedsYouHeader item={item} pane={pane} onToggle={needsYou.toggle} />
      ) : (
        renderItem(item)
      ),
  };
}
