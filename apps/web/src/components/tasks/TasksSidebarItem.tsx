import { splitForkTasks } from "@t3tools/client-runtime/state/fork-tasks";
import { Link, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { SquareCheckIcon } from "lucide-react";

import { useNowMs } from "../../state/forkTaskPlan";
import { useForkTasks } from "../../state/forkTasks";
import { SidebarMenuButton } from "../ui/sidebar";

export function TasksSidebarItem({ onNavigate }: { onNavigate: () => void }) {
  const gt = useGT();
  const active = useLocation({ select: ({ pathname }) => pathname === "/bots/tasks" });
  const count = splitForkTasks(useForkTasks().open, useNowMs()).awake.length;
  return (
    <SidebarMenuButton
      isActive={active}
      render={<Link to="/bots/tasks" search={{}} onClick={onNavigate} />}
    >
      <SquareCheckIcon aria-hidden />
      <span className="min-w-0 flex-1 truncate">{gt`Tasks`}</span>
      {count > 0 && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
    </SidebarMenuButton>
  );
}
