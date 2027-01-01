import { type ForkTaskEntry, forkTaskKey } from "@t3tools/client-runtime/state/fork-tasks";
import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkTaskDayLabel,
  forkTaskMinutesLabel,
  isForkTaskDayOver,
} from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskKind } from "@t3tools/contracts/forkTasks";
import { Link } from "@tanstack/react-router";
import { useGT, useLocale, useMessages } from "gt-react";
import {
  CarFrontIcon,
  HammerIcon,
  HourglassIcon,
  LaptopIcon,
  MapPinIcon,
  PhoneIcon,
  UserIcon,
} from "lucide-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { InboxSource } from "../inbox/InboxSource";
import { Spinner } from "../ui/spinner";

export type Bots = ReturnType<typeof useInboxBots>;

export const TASK_CARD = "overflow-hidden rounded-xl border bg-card shadow-xs";
export const TASK_ICONS: Record<ForkTaskKind, typeof PhoneIcon> = {
  call: PhoneIcon,
  computer: LaptopIcon,
  errand: CarFrontIcon,
  hands: HammerIcon,
};

/** Whether the minute shown now is past a task's last day, and how that day reads. */
export function useTaskDay() {
  const locale = useLocale();
  // The minute tick is a UTC time with its `Z` cut off.
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  return {
    label: (day: string) => forkTaskDayLabel(day, nowMs, locale),
    isOver: (day: string) => isForkTaskDayOver(day, nowMs),
  };
}

function TaskDeadline({ date }: { date: string }) {
  const gt = useGT();
  const day = useTaskDay();
  const over = day.isOver(date);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 tabular-nums",
        over ? "text-destructive-foreground" : "text-foreground/80",
      )}
    >
      <HourglassIcon aria-label={gt`Deadline`} className="size-3" />
      {over ? gt`Was due ${{ date: day.label(date) }}` : day.label(date)}
    </span>
  );
}

/** Who picks up or where it is: what decides whether it can be done from here. */
function TaskWhere({ task }: { task: ForkTaskEntry }) {
  const gt = useGT();
  const who = task.contact?.name ?? task.person;
  const where = task.place?.name;
  if (task.state === "preparing")
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <Spinner className="size-3.5 shrink-0" />
        <span className="truncate">{gt`Still being prepared`}</span>
      </span>
    );
  const [Icon, name] = where && task.kind !== "call" ? [MapPinIcon, where] : [UserIcon, who];
  if (!name) return null;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span dir="auto" className="truncate">
        {name}
      </span>
    </span>
  );
}

export function TaskRow(props: { task: ForkTaskEntry; bots: Bots; selected?: boolean }) {
  const { task, bots, selected = false } = props;
  const m = useMessages();
  return (
    <Link
      to="/bots/tasks"
      search={{ task: forkTaskKey(task) }}
      aria-current={selected || undefined}
      className={cn(
        "flex w-full flex-col gap-1 px-3 py-2.5 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        selected ? "bg-primary/8 dark:bg-primary/20" : "hover:bg-accent/50",
      )}
    >
      <span className="flex items-start gap-3">
        <span
          dir="auto"
          className={cn(
            "line-clamp-2 min-w-0 flex-1 leading-5 font-medium text-pretty",
            task.state === "preparing" && "text-muted-foreground",
          )}
        >
          {task.title}
        </span>
        <span className="shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">
          {forkTaskMinutesLabel(task.minutes, m)}
        </span>
      </span>
      <span className="flex flex-col gap-1 text-xs leading-4.5 text-muted-foreground">
        <TaskWhere task={task} />
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <InboxSource source={forkInboxBotKey(task)} bots={bots} />
          </span>
          {task.deadline && <TaskDeadline date={task.deadline.date} />}
        </span>
      </span>
    </Link>
  );
}
