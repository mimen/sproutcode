import type { SidebarListItem } from "./Sidebar.logic";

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
