import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { SidebarListItem } from "../Sidebar.logic";

/** Keep only bot threads actually drawn in the sidebar, plus an active folded chat. */
export function forkVisibleBotThreads(
  ordered: readonly EnvironmentThreadShell[],
  listItems: readonly SidebarListItem[],
  routeThreadKey: string | null,
): readonly EnvironmentThreadShell[] {
  const shownKeys = new Set(
    listItems.flatMap((item) => (item.kind === "thread" ? [item.key] : [])),
  );
  return ordered.filter((thread) => {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    return shownKeys.has(key) || key === routeThreadKey;
  });
}
