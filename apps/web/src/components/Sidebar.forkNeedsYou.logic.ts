import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { isWaitingOnUser } from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import type { SidebarListItem, SidebarSection } from "./Sidebar.logic";

/** The row being renamed, which stays in the section its rename began in. */
export type HeldRow = { readonly key: string; readonly section: SidebarSection } | null;

/** Whether a thread lists in Needs you: it waits on the user, or its rename began there. */
export const listsInNeedsYou =
  (heldRow: HeldRow) =>
  (
    thread: Pick<EnvironmentThreadShell, "environmentId" | "id"> &
      Parameters<typeof isWaitingOnUser>[0],
  ) =>
    heldRow?.key === scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
      ? heldRow.section === "needs"
      : isWaitingOnUser(thread);

/** The drag projection rebuilds from the Pinned header down; Needs you above it stays put. */
export function needsYouBlock(items: readonly SidebarListItem[]): SidebarListItem[] {
  const pinnedAt = items.findIndex(
    (item) => item.kind === "marker" && item.marker === "pinned-header",
  );
  return pinnedAt === -1 ? [] : items.slice(0, pinnedAt);
}

/** The list a drag works on: nothing above the Pinned header takes a drop. */
export const belowNeedsYou = (items: readonly SidebarListItem[]) =>
  items.slice(needsYouBlock(items).length);

/**
 * Whether a row dropped on that item would land in Needs you. The list's first heading is not in
 * it: a drop there goes to the top of Pinned.
 */
export function dropsAboveThreads(
  items: readonly SidebarListItem[],
  isOver: (item: SidebarListItem) => boolean,
): boolean {
  const pinnedAt = needsYouBlock(items).length;
  return pinnedAt > 0 && items.slice(1, pinnedAt + 1).some(isOver);
}
