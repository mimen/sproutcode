import { useCalendarWords } from "../inbox/InboxCalendar";
import { forkTaskGroupOf, forkTaskRouteUrl } from "@t3tools/client-runtime/state/fork-task-plan";
import {
  forkTaskStatusLabel,
  forkTaskTimeLabel,
  forkTaskTimeNote,
} from "@t3tools/client-runtime/state/fork-task-plan-text";
import { forkTaskMinutesLabel } from "@t3tools/client-runtime/state/fork-task-text";
import {
  type ForkTaskEntry,
  type ForkTaskGroup,
  type ForkTaskGroupStatus,
  forkTaskKey,
} from "@t3tools/client-runtime/state/fork-tasks";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  CalendarCheckIcon,
  CalendarDaysIcon,
  CalendarIcon,
  CalendarXIcon,
  CarFrontIcon,
  ExternalLinkIcon,
  HistoryIcon,
  MapIcon,
  TriangleAlertIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "../../lib/utils";
import {
  type ForkTaskPlanned,
  useForkTaskPlan,
  useForkTaskPlanAct,
  useNowMs,
} from "../../state/forkTaskPlan";
import { useForkTasks } from "../../state/forkTasks";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { type Bots, TASK_CARD, TaskRow, useTaskKind } from "./TaskParts";

/** fork: tasks. When the user does a task, on the list and on the task itself. */

const SCHEDULED = {
  icon: CalendarCheckIcon,
  tone: "font-medium text-primary dark:text-info-foreground",
  edge: "border-primary/35 dark:border-info-foreground/35",
  head: "bg-primary/6 dark:bg-primary/16",
};
const QUIET = { tone: "text-muted-foreground", edge: "", head: "" };
/** Said in words, drawn with its own icon and edge, and only then colored. */
const LOOKS: Record<
  ForkTaskGroupStatus,
  { icon: typeof CalendarIcon; tone: string; edge: string; head: string }
> = {
  suggested: {
    ...QUIET,
    icon: CalendarIcon,
    edge: "border-dashed border-foreground/25 shadow-none dark:border-white/25",
  },
  booking: SCHEDULED,
  scheduled: SCHEDULED,
  passed: { ...QUIET, icon: HistoryIcon },
  failed: { ...QUIET, icon: TriangleAlertIcon, tone: "text-warning-foreground" },
};

/** Opens the week to choose a time, for a whole group or one task. */
function ChooseTime({ at, ...props }: { at: string } & ComponentProps<typeof Button>) {
  const kind = useTaskKind();
  return <Button {...props} render={<Link to="/bots/tasks" search={{ ...kind, when: at }} />} />;
}

/** When it is and how sure that is, with what can be done to it. */
function TimeHead({ group, closes = true }: { group: ForkTaskGroup; closes?: boolean }) {
  const gt = useGT();
  const m = useMessages();
  const words = useCalendarWords();
  const kind = useTaskKind();
  const nowMs = useNowMs();
  const { block, status, key, tasks } = group;
  const { icon: Icon, tone, head } = LOOKS[status];
  const offline = tasks.some((task) => task.offline);
  const { act, error, disabled } = useForkTaskPlanAct(block.environmentId, offline);
  const ref = { blockId: block.id, version: block.version };
  const note = error ?? forkTaskTimeNote(group);
  return (
    <header className={cn("py-2 ps-3 pe-1.5", head)}>
      <div className={cn("flex h-6 items-center gap-1.5 text-xs", tone)}>
        <Icon aria-hidden className="size-3.5" />
        <span className="flex-1">{forkTaskStatusLabel(status, m)}</span>
        {status === "booking" || status === "scheduled" ? (
          <Menu>
            <MenuTrigger render={<Button size="xs" variant="ghost-muted" disabled={disabled} />}>
              {gt({ context: "verb, change a scheduled time" })`Change`}
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem render={<Link to="/bots/tasks" search={{ ...kind, when: key }} />}>
                <CalendarDaysIcon />
                {gt`Another time`}
              </MenuItem>
              {block.eventUrl && (
                <MenuItem
                  render={<a href={block.eventUrl} target="_blank" rel="noopener noreferrer" />}
                >
                  <ExternalLinkIcon />
                  {gt`Open in calendar`}
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem onClick={() => void act({ type: "clear", ...ref })}>
                <CalendarXIcon />
                {gt`Clear the time`}
              </MenuItem>
            </MenuPopup>
          </Menu>
        ) : closes ? (
          <Button
            size="icon-xs"
            variant="ghost-muted"
            disabled={disabled}
            aria-label={status === "suggested" ? gt`Ignore this suggestion` : gt`Clear the time`}
            onClick={() => void act({ type: status === "passed" ? "clear" : "ignore", ...ref })}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
      <p
        className={cn(
          "text-sm leading-5 tabular-nums",
          status === "passed" || status === "failed" ? "text-muted-foreground" : "font-medium",
        )}
      >
        {forkTaskTimeLabel(block, block.timeZone, nowMs, words)}
      </p>
      {note && (
        <p
          dir="auto"
          role={error ? "alert" : undefined}
          className={cn(
            "pe-1.5 pt-0.5 text-xs leading-4.5 text-pretty whitespace-pre-line",
            error ? "text-destructive-foreground" : "text-muted-foreground",
          )}
        >
          {note}
        </p>
      )}
    </header>
  );
}

/** What moves it along: nothing once it is scheduled. */
function TimeButton({ group }: { group: ForkTaskGroup }) {
  const gt = useGT();
  if (group.status === "booking" || group.status === "scheduled") return null;
  return (
    <ChooseTime at={group.key} size="sm" variant="outline">
      <CalendarDaysIcon />
      {group.status === "suggested"
        ? gt({ context: "verb, pick when to do tasks" })`Schedule`
        : gt`New time`}
    </ChooseTime>
  );
}

function Travel({ group }: { group: ForkTaskGroup }) {
  const gt = useGT();
  const m = useMessages();
  const route = forkTaskRouteUrl(group.tasks);
  const { travel } = group.block;
  if (!travel && !route) return null;
  return (
    <div className="flex h-9 items-center gap-1.5 border-t border-border/60 ps-3 pe-1.5 text-xs text-muted-foreground tabular-nums">
      {travel ? (
        <>
          <CarFrontIcon aria-hidden className="size-3.5" />
          {gt`${{ time: forkTaskMinutesLabel(travel, m) }} on the way`}
        </>
      ) : null}
      <span className="flex-1" />
      {route && (
        <Button
          size="xs"
          variant="ghost-muted"
          render={<a href={route} target="_blank" rel="noopener noreferrer" />}
        >
          <MapIcon />
          {gt`Route`}
        </Button>
      )}
    </div>
  );
}

/** Tasks that share a time, in the order to do them. */
export function TaskGroupCard(props: {
  group: ForkTaskGroup;
  bots: Bots;
  selected?: string | undefined;
  matches: (task: ForkTaskEntry) => boolean;
}) {
  const m = useMessages();
  const { group } = props;
  const button = <TimeButton group={group} />;
  return (
    <section
      aria-label={forkTaskStatusLabel(group.status, m)}
      data-task-group={group.status}
      className={cn(TASK_CARD, "mb-3", LOOKS[group.status].edge)}
    >
      <TimeHead group={group} />
      <Travel group={group} />
      <div className="divide-y divide-border/60 border-t border-border/60">
        {group.tasks.map((task) => (
          <TaskRow
            key={forkTaskKey(task)}
            task={task}
            bots={props.bots}
            selected={forkTaskKey(task) === props.selected}
            faded={!props.matches(task)}
          />
        ))}
      </div>
      {group.status !== "booking" && group.status !== "scheduled" && (
        <footer className="border-t border-border/60 p-2">{button}</footer>
      )}
    </section>
  );
}

/** The time of an open task, or the way to one. Nothing where no bot plans the user's time. */
export function TaskTimeCard(props: { task: ForkTaskEntry; className?: string }) {
  const gt = useGT();
  const { open } = useForkTasks();
  const { plans, groups } = useForkTaskPlan(open);
  const { task } = props;
  const group = forkTaskGroupOf(groups, task);
  if (group)
    return (
      <section
        aria-label={gt`When`}
        className={cn(
          TASK_CARD,
          "flex items-center gap-2 pe-2 max-sm:flex-wrap",
          LOOKS[group.status].edge,
          LOOKS[group.status].head,
          props.className,
        )}
      >
        <div className="min-w-0 flex-1 [&>header]:bg-transparent">
          <TimeHead group={group} closes={false} />
        </div>
        <span className="max-sm:ps-2 max-sm:pb-2">
          <TimeButton group={group} />
        </span>
      </section>
    );
  if (!plans.has(task.environmentId) || task.offline) return null;
  return (
    <div className={props.className}>
      <ChooseTime at={forkTaskKey(task)} size="sm" variant="outline">
        <CalendarDaysIcon />
        {gt`Choose a time`}
      </ChooseTime>
    </div>
  );
}

/** What was just done to a time, for as long as the page offers to take it back. */
export function JustPlanned({ planned }: { planned: ForkTaskPlanned }): ReactNode {
  const gt = useGT();
  const words = useCalendarWords();
  const nowMs = useNowMs();
  const { block, environmentId } = planned;
  const { act, error, disabled } = useForkTaskPlanAct(environmentId);
  return (
    <span role="status" className="flex min-w-0 items-center gap-2 text-xs">
      <span className="shrink-0 font-medium">
        {block.state === "booking"
          ? gt`Scheduled`
          : block.state === "ignored"
            ? gt`Suggestion ignored`
            : gt`Time cleared`}
      </span>
      <span className="min-w-0 truncate text-muted-foreground tabular-nums max-sm:hidden">
        {error ?? forkTaskTimeLabel(block, block.timeZone, nowMs, words)}
      </span>
      <Button
        size="xs"
        variant="outline"
        disabled={disabled}
        onClick={() => void act({ type: "undo", blockId: block.id, version: block.version })}
      >
        <Undo2Icon />
        {gt`Undo`}
      </Button>
    </span>
  );
}
