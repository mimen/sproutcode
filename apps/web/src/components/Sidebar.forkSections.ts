import {
  forkNoProjectLayout,
  forkShownProject,
  type SidebarRowLayout,
} from "@t3tools/client-runtime/thread-row-layout";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { isForkBotChatting } from "@t3tools/contracts/forkBots";
import type { ComponentProps } from "react";

import { useForkBotMenu } from "../state/forkBotMenu";
import { useForkInboxCounts } from "./Sidebar.forkInbox";
import { useNeedsYou } from "./Sidebar.forkNeedsYou";
import { type HeldRow, listsInNeedsYou } from "./Sidebar.forkNeedsYou.logic";
import type { SidebarListItem, SidebarSection } from "./Sidebar.logic";
import type { SortableThreadRow } from "./sidebar/SidebarThreadRow";

type Threads = readonly EnvironmentThreadShell[];
type RowProps = ComponentProps<typeof SortableThreadRow>;

const keyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** Messaging a bot lists it like any thread, until its chat is settled. The rest are on the Bots page. */
const listed = (threads: Threads) =>
  threads.filter((thread) => !thread.botId || isForkBotChatting(thread));
/** A bot stopped on the user shows in Needs you whether or not they ever messaged it, unless deprioritized. */
const listedOrWaiting = (threads: Threads, heldRow: HeldRow) => {
  const needsYou = listsInNeedsYou(heldRow);
  return threads.filter(
    (thread) =>
      !thread.botId || isForkBotChatting(thread) || (!thread.botDeprioritized && needsYou(thread)),
  );
};

/** Upstream has no Needs you, so it keeps a row renamed there among the open threads. */
export const heldInUpstream = (heldRow: HeldRow) =>
  heldRow && {
    key: heldRow.key,
    section: heldRow.section === "needs" ? ("active" as const) : heldRow.section,
  };

/** Upstream's sections with Needs you on top, whose threads leave the ones they would sit in. */
export function useSections<
  Partition extends {
    readonly pinnedThreads: Threads;
    readonly activeThreads: Threads;
    readonly workingThreads: Threads;
    readonly snoozedThreads: Threads;
    readonly settledThreads: Threads;
  },
>(partition: Partition, routeThreadKey: string | null, heldRow: HeldRow) {
  const needsYou = useNeedsYou(
    {
      pinnedThreads: listedOrWaiting(partition.pinnedThreads, heldRow),
      activeThreads: listedOrWaiting(partition.activeThreads, heldRow),
      workingThreads: listedOrWaiting(partition.workingThreads, heldRow),
    },
    routeThreadKey,
    heldRow,
  );
  const counts = useForkInboxCounts();
  const forkItems: SidebarListItem[] = [];
  if (needsYou.threads.length > 0) {
    forkItems.push({ kind: "marker", marker: "needs-header" });
    for (const thread of needsYou.visible)
      forkItems.push({ kind: "thread", key: keyOf(thread), section: "needs" });
  }
  return {
    ...partition,
    pinnedThreads: needsYou.pinnedThreads,
    activeThreads: needsYou.activeThreads,
    workingThreads: needsYou.workingThreads,
    snoozedThreads: listed(partition.snoozedThreads),
    settledThreads: listed(partition.settledThreads),
    needsYou,
    forkInbox: {
      counts,
      total: Array.from(counts.values()).reduce((sum, entry) => sum + entry.count, 0),
    },
    /** Everything the list shows above Pinned. */
    forkItems,
    /** Changes when opening the section moves the rows below it. */
    forkLayoutKey: String(needsYou.expanded),
    forkOrdered: needsYou.visible,
    /** Which section each thread lists in. A later list wins, upstream's included. */
    forkSectionLists: [[needsYou.threads, "needs"]] as ReadonlyArray<
      readonly [Threads, SidebarSection]
    >,
  };
}

type Sections = Pick<ReturnType<typeof useSections>, "needsYou" | "forkInbox">;

// One layout object for every such row, however often the sidebar renders, so memoized rows keep still.
const noProjectLayouts = new WeakMap<SidebarRowLayout, SidebarRowLayout>();
function noProjectLayout(layout: SidebarRowLayout) {
  const known = noProjectLayouts.get(layout) ?? forkNoProjectLayout(layout);
  noProjectLayouts.set(layout, known);
  return known;
}

/** What a row draws differently in the fork: the last word on the props upstream worked out. */
function rowProps({
  forkInbox,
  projectByKey,
  rowLayout,
}: Pick<Sections, "forkInbox"> & {
  readonly projectByKey: ReadonlyMap<string, Parameters<typeof forkShownProject>[0]>;
  readonly rowLayout: SidebarRowLayout;
}) {
  return (thread: EnvironmentThreadShell, section: SidebarSection): Partial<RowProps> => {
    const project = projectByKey.get(`${thread.environmentId}:${thread.projectId}`);
    return {
      inbox: forkInbox.counts.get(keyOf(thread)),
      ...(forkShownProject(project) ? {} : { layout: noProjectLayout(rowLayout) }),
      ...(section === "needs"
        ? {
            variant: "card" as const,
            sortableDisabled: true,
            navigationParent: "shelf:needs",
          }
        : {}),
    };
  };
}

/**
 * What the sidebar's rows and their handlers read. It is a hook so React Compiler treats its results
 * as fixed: a plain call here would keep the row handlers from being cached, and every row would
 * render again with the sidebar.
 */
export function useRows(
  row: Parameters<typeof rowProps>[0] & Sections,
  listed: { readonly threads: Threads; readonly dropping: boolean },
) {
  const withForkBotMenu = useForkBotMenu();
  const { needsYou, forkInbox, projectByKey, rowLayout } = row;
  // While a drop settles, the sidebar searches only its own lists, which leave the fork's out.
  const searchableThreads: Threads = listed.dropping
    ? [...needsYou.threads, ...listed.threads]
    : listed.threads;
  return {
    withForkBotMenu,
    searchableThreads,
    forkRow: rowProps({ forkInbox, projectByKey, rowLayout }),
  };
}
