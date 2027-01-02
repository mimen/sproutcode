import { forkTaskFolder } from "@t3tools/client-runtime/state/fork-task-folder";
import { forkTaskKindLabel } from "@t3tools/client-runtime/state/fork-task-text";
import { splitForkTasks } from "@t3tools/client-runtime/state/fork-tasks";
import { Link, useLocation } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { SquareCheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useForkTaskPlan, useNowMs } from "../../state/forkTaskPlan";
import { useForkTasks } from "../../state/forkTasks";
import { SidebarFolder, SidebarCount, type useSidebarFolders } from "../inbox/InboxFolders";
import { SidebarMenuButton } from "../ui/sidebar";
import { TaskKindIcon } from "./TaskParts";

export const TASKS_FOLDER = "tasks";

/** What the Tasks page is narrowed to: a kind, nothing, or null on any other page. */
export const useTasksPageKind = (): string | undefined | null =>
  useLocation({
    select: ({ pathname, search }) =>
      pathname === "/bots/tasks" ? (search as { kind?: string }).kind : null,
  });

function TaskRow(props: {
  kind?: string;
  icon: ReactNode;
  label: string;
  isActive: boolean;
  count: number;
  onNavigate: () => void;
}) {
  const { kind } = props;
  return (
    <SidebarMenuButton
      isActive={props.isActive}
      className={kind === undefined ? "pe-8" : "ps-3"}
      render={
        <Link
          to="/bots/tasks"
          search={kind === undefined ? {} : { kind }}
          onClick={props.onNavigate}
        />
      }
    >
      {props.icon}
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      <SidebarCount count={props.count} />
    </SidebarMenuButton>
  );
}

/** Tasks, with a part for each way they are done. */
export function TasksSidebarItem({
  folders,
  onNavigate,
}: {
  folders: ReturnType<typeof useSidebarFolders>;
  onNavigate: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const current = useTasksPageKind();
  const nowMs = useNowMs();
  const { awake } = splitForkTasks(useForkTasks().open, nowMs);
  const { groups } = useForkTaskPlan(awake);
  const { count, parts } = forkTaskFolder(awake, groups, current ?? undefined);
  const open = folders.isOpen(TASKS_FOLDER);
  const label = gt`Tasks`;
  // A kind that is not on the page opens all of it.
  const shown = parts.some(({ kind }) => kind === current) ? current : undefined;
  return (
    <SidebarFolder
      label={label}
      open={open}
      onFold={() => folders.turn(TASKS_FOLDER)}
      row={
        <TaskRow
          icon={<SquareCheckIcon aria-hidden />}
          label={label}
          isActive={current !== null && shown === undefined}
          count={open && parts.length > 0 ? 0 : count}
          onNavigate={onNavigate}
        />
      }
      parts={parts.map((part) => ({
        id: part.kind,
        row: (
          <TaskRow
            kind={part.kind}
            icon={<TaskKindIcon kind={part.kind} />}
            label={forkTaskKindLabel(part.kind, m)}
            isActive={shown === part.kind}
            count={part.count}
            onNavigate={onNavigate}
          />
        ),
      }))}
    />
  );
}
