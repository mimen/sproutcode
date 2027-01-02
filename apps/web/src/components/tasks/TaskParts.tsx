import { forkTaskKindColor } from "@t3tools/client-runtime/state/fork-inbox-folders";
import {
  type ForkTaskEntry,
  forkTaskKey,
  ofForkTaskKind,
} from "@t3tools/client-runtime/state/fork-tasks";
import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkTaskAmountLabel,
  forkTaskDayLabel,
  forkTaskDue,
  forkTaskMinutesLabel,
  forkTaskPaymentLine,
  forkTaskWaitingLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskKind } from "@t3tools/contracts/forkTasks";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useGT, useLocale, useMessages } from "gt-react";
import {
  CarFrontIcon,
  CreditCardIcon,
  CheckIcon,
  HammerIcon,
  HourglassIcon,
  LaptopIcon,
  MapPinIcon,
  MessageCircleMoreIcon,
  MessagesSquareIcon,
  SquareCheckIcon,
  UserIcon,
} from "lucide-react";

import { type ReactNode, useState } from "react";

import { kindTone } from "../inbox/InboxPlaceIcon";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { PaymentIcon } from "../inbox/InboxServiceIcon";
import { InboxSource } from "../inbox/InboxSource";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useTaskCheck } from "./useTaskAnswer";

export type Bots = ReturnType<typeof useInboxBots>;

/** The kind the page is narrowed to, for every link that stays on it. */
export function useTaskKind() {
  const kind = useSearch({ from: "/_chat/bots/tasks", select: (search) => search.kind });
  return kind === undefined ? {} : { kind };
}

export const TASK_CARD = "overflow-hidden rounded-xl border bg-card shadow-xs";
const KIND_ICONS: Record<ForkTaskKind, ReactNode> = {
  conversation: <MessagesSquareIcon />,
  computer: <LaptopIcon />,
  errand: <CarFrontIcon />,
  hands: <HammerIcon />,
  payment: <CreditCardIcon />,
};
export const TaskKindIcon = ({ kind }: { kind: string }) => (
  <span aria-hidden className="[&_svg]:size-4" style={kindTone(forkTaskKindColor(kind))}>
    {ofForkTaskKind(KIND_ICONS, kind, <SquareCheckIcon />)}
  </span>
);

/** Whether the minute shown now is past a task's last day, and how that day reads. */
export function useTaskDay() {
  const locale = useLocale();
  const m = useMessages();
  // The minute tick is a UTC time with its `Z` cut off.
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  return {
    label: (day: string) => forkTaskDayLabel(day, nowMs, locale),
    due: (day: string) => forkTaskDue(day, nowMs, locale, m),
  };
}

function TaskDeadline({ date }: { date: string }) {
  const gt = useGT();
  const { late, label } = useTaskDay().due(date);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 tabular-nums",
        late ? "text-destructive-foreground" : "text-foreground/80",
      )}
    >
      <HourglassIcon aria-label={gt`Deadline`} className="size-3" />
      {label}
    </span>
  );
}

/** Who picks up or where it is: what decides whether it can be done from here. */
function TaskWhere({ task }: { task: ForkTaskEntry }) {
  const gt = useGT();
  const m = useMessages();
  const who = task.contact?.name ?? task.person;
  const where = task.place?.name;
  if (task.state === "preparing")
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <Spinner className="size-3.5 shrink-0" />
        <span className="truncate">{gt`Still being prepared`}</span>
      </span>
    );
  const waiting = forkTaskWaitingLabel(task, m);
  if (waiting)
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <MessageCircleMoreIcon aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{waiting}</span>
      </span>
    );
  if (task.payment) {
    const { text, careful } = forkTaskPaymentLine(task.payment, m);
    return (
      <span dir="auto" className={cn("min-w-0 truncate", careful && "text-warning-foreground")}>
        {text}
      </span>
    );
  }
  const [Icon, name] =
    where && task.kind !== "conversation" ? [MapPinIcon, where] : [UserIcon, who];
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

function TaskCheck(props: {
  task: ForkTaskEntry;
  action: ReturnType<typeof useTaskCheck>;
  /** It is also the task on screen, which is over then. */
  selected: boolean;
}) {
  const { task, action, selected } = props;
  const navigate = useNavigate();
  const kind = useTaskKind();
  const gt = useGT();
  const [checked, setChecked] = useState(false);
  const label = task.outcomes?.[0]?.label;
  const check = async () => {
    if (action.opens)
      return void navigate({ to: "/bots/tasks", search: { ...kind, task: forkTaskKey(task) } });
    setChecked(true);
    if (!(await action.check())) return setChecked(false);
    if (selected) void navigate({ to: "/bots/tasks", search: kind });
  };
  const circle = (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={
        label === undefined
          ? gt`Mark done: ${{ title: task.title }}`
          : gt`${{ outcome: label }}: ${{ title: task.title }}`
      }
      disabled={action.disabled}
      onClick={() => void check()}
      className="group/check flex cursor-pointer self-start ps-3 pe-2.5 pt-2.75 pb-2.5 outline-none disabled:cursor-default"
    >
      <span
        className={cn(
          "flex size-4.5 items-center justify-center rounded-full border group-focus-visible/check:ring-2 group-focus-visible/check:ring-ring group-focus-visible/check:ring-inset",
          checked
            ? "border-success-foreground bg-success-foreground text-background"
            : "border-muted-foreground/60 text-transparent group-disabled/check:opacity-50 group-enabled/check:group-hover/check:border-success-foreground group-enabled/check:group-hover/check:text-success-foreground",
        )}
      >
        <CheckIcon aria-hidden className="size-3" strokeWidth={3} />
      </span>
    </button>
  );
  // Done needs no words. Any other outcome does, before it is picked.
  return label === undefined ? (
    circle
  ) : (
    <Tooltip>
      <TooltipTrigger render={circle} />
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

/** What a task is, how long, where, whose and by when. */
function TaskWords({ task, bots }: { task: ForkTaskEntry; bots: Bots }) {
  const m = useMessages();
  const locale = useLocale();
  return (
    <>
      <span className="flex items-start gap-3">
        <span
          dir="auto"
          className={cn(
            "line-clamp-2 min-w-0 flex-1 leading-5 font-medium text-pretty",
            (task.state === "preparing" || task.waitingSince) && "text-muted-foreground",
          )}
        >
          {task.payment?.payee ?? task.title}
        </span>
        <span
          className={cn(
            "shrink-0 tabular-nums",
            task.payment ? "font-medium" : "text-xs text-muted-foreground",
            "leading-5",
          )}
        >
          {task.payment
            ? forkTaskAmountLabel(task.payment, locale)
            : forkTaskMinutesLabel(task.minutes, m)}
        </span>
      </span>
      <span className="flex flex-col gap-1 text-xs leading-4.5 text-muted-foreground">
        {task.payment ? (
          <span className="flex items-center gap-3">
            <span className="flex min-w-0 flex-1">
              <TaskWhere task={task} />
            </span>
            {task.deadline && <TaskDeadline date={task.deadline.date} />}
            <PaymentIcon method={task.payment.method} link={task.links?.[0]?.url} />
          </span>
        ) : (
          <TaskWhere task={task} />
        )}
        {!task.payment && (
          <span className="flex items-center gap-3">
            <span className="min-w-0 flex-1">
              <InboxSource source={forkInboxBotKey(task)} bots={bots} />
            </span>
            {task.deadline && <TaskDeadline date={task.deadline.date} />}
          </span>
        )}
      </span>
    </>
  );
}

/** A task as the list shows it, with nothing to press. */
export const TaskSummary = (props: { task: ForkTaskEntry; bots: Bots; className?: string }) => (
  <div className={cn("flex min-w-0 flex-1 flex-col gap-1 py-2.5 text-sm", props.className)}>
    <TaskWords task={props.task} bots={props.bots} />
  </div>
);

export function TaskRow(props: {
  task: ForkTaskEntry;
  bots: Bots;
  selected?: boolean;
  /** Only here because of the others in its group. */
  faded?: boolean;
}) {
  const { task, bots, selected = false } = props;
  const action = useTaskCheck(task, bots.name(forkInboxBotKey(task)));
  const kind = useTaskKind();
  return (
    <div
      className={cn(
        "flex text-sm",
        props.faded && "opacity-50",
        selected ? "bg-primary/8 dark:bg-primary/20" : "hover:bg-accent/50",
      )}
    >
      <TaskCheck task={task} action={action} selected={selected} />
      <Link
        to="/bots/tasks"
        search={{ ...kind, task: forkTaskKey(task) }}
        aria-current={selected || undefined}
        className="flex min-w-0 flex-1 flex-col gap-1 py-2.5 pe-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <TaskWords task={task} bots={bots} />
        {action.error && (
          <span role="alert" className="text-xs text-destructive-foreground">
            {action.error}
          </span>
        )}
      </Link>
    </div>
  );
}
