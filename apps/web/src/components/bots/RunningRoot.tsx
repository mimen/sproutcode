import type { RunningGroup } from "@t3tools/client-runtime/state/fork-running";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { MessageSquareIcon } from "lucide-react";

import { useForkBotsLookup } from "../../state/forkBots";
import { SidebarBotIcon } from "../ForkBotIcon";

/** What to call the bot or thread behind a group: a bot's file names it, not its thread. */
export function useRunningRootName(groups: readonly RunningGroup<EnvironmentThreadShell>[]) {
  const lookup = useForkBotsLookup(groups.map(({ root }) => root));
  return (root: EnvironmentThreadShell) => lookup(root)?.name ?? root.title;
}

export function RunningRootIcon({ root }: { root: EnvironmentThreadShell }) {
  return root.botId === null ? (
    <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
  ) : (
    <SidebarBotIcon environmentId={root.environmentId} botId={root.botId} />
  );
}
