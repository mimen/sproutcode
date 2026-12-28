import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  runningGroupSize,
  runningLevel,
  type RunningLevel,
} from "@t3tools/client-runtime/state/fork-running";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { isForkBotChatting } from "@t3tools/contracts/forkBots";
import { Link, useLocation, useParams } from "@tanstack/react-router";
import { part, plural, useGT } from "gt-react";
import { BotIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import {
  useHasBots,
  useMachineStrained,
  useRunningCount,
  useRunningGroups,
} from "../../state/forkRunning";
import { useForkBotsPrefetch } from "../../state/forkBots";
import { useQuietThreadShellSelector } from "../../state/entities";
import { SidebarMenuButton } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { RunningRootIcon, useRunningRootName } from "./RunningRoot";

const MAX_DOTS = 24;
const DOT: Record<RunningLevel | "strained", string> = {
  usual: "bg-sidebar-muted-foreground/45",
  high: "bg-info",
  surge: "bg-warning",
  strained: "bg-error",
};

/** One dot per running agent, eight to a row, so a second row already means a busy moment. */
function RunningDots({ count }: { count: number }) {
  const level = runningLevel(count);
  const strained = useMachineStrained() && level !== "usual";
  return (
    <>
      {count > MAX_DOTS ? (
        <span
          className={cn(
            "shrink-0 text-xs font-medium tabular-nums",
            strained ? "text-error-foreground" : "text-warning-foreground",
          )}
        >
          {count}
        </span>
      ) : null}
      <span aria-hidden className="flex max-w-13.5 shrink-0 flex-wrap justify-end gap-0.5">
        {Array.from({ length: Math.min(count, MAX_DOTS) }, (_, index) => (
          <span
            key={index}
            className={cn("size-1.25 rounded-full", DOT[strained ? "strained" : level])}
          />
        ))}
      </span>
    </>
  );
}

function RunningSummary() {
  const groups = useRunningGroups();
  const nameOf = useRunningRootName(groups);
  const gt = useGT();
  const count = groups.reduce((sum, group) => sum + runningGroupSize(group), 0);
  return (
    <div className="flex w-60 flex-col gap-2 p-1.5 text-sm">
      <span className="font-medium tabular-nums">{gt`${{ count }} running`}</span>
      {groups.slice(0, 5).map((group) => (
        <span
          key={`${group.root.environmentId}:${group.root.id}`}
          className="flex items-center gap-2"
        >
          <RunningRootIcon root={group.root} />
          <span className="min-w-0 flex-1 truncate">{nameOf(group.root)}</span>
          <span className="tabular-nums text-muted-foreground">{runningGroupSize(group)}</span>
        </span>
      ))}
    </div>
  );
}

/** Marks the item while the open thread is a bot with no row of its own in the sidebar. */
function useOnUnlistedBot() {
  const { environmentId, threadId } = useParams({ strict: false }) as {
    environmentId?: EnvironmentId;
    threadId?: ThreadId;
  };
  return useQuietThreadShellSelector(
    environmentId && threadId ? scopeThreadRef(environmentId, threadId) : null,
    (thread) => thread != null && thread.botId !== null && !isForkBotChatting(thread),
  );
}

export function BotsSidebarItem({ onNavigate }: { onNavigate: () => void }) {
  const gt = useGT();
  const count = useRunningCount();
  const path = useLocation({ select: (location) => location.pathname });
  const onUnlistedBot = useOnUnlistedBot();
  // Every thread menu offers bots, so their files load before the first one opens.
  useForkBotsPrefetch();
  if (!useHasBots()) return null;
  const item = (
    <SidebarMenuButton
      data-testid="sidebar-bots"
      isActive={path === "/bots" || onUnlistedBot}
      render={<Link to="/bots" onClick={onNavigate} />}
      aria-label={
        count === 0
          ? undefined
          : gt`Bots, ${plural({ count }, { one: "1 agent running", other: part`${{ count }} agents running` })}`
      }
    >
      <BotIcon aria-hidden />
      <span className="min-w-0 flex-1 truncate">{gt({
        context: "sidebar bots section",
      })`Bots`}</span>
      {count > 0 ? <RunningDots count={count} /> : null}
    </SidebarMenuButton>
  );
  if (count === 0) return item;
  return (
    <Tooltip>
      <TooltipTrigger render={<div />}>{item}</TooltipTrigger>
      <TooltipPopup side="right" align="start">
        <RunningSummary />
      </TooltipPopup>
    </Tooltip>
  );
}
