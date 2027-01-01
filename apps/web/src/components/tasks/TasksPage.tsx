import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  arrangeForkTasks,
  filterForkTasks,
  findForkTaskKind,
  type ForkTaskColumn,
  type ForkTaskEntry,
  forkTaskKey,
  forkTaskNeighbors,
  isForkTaskFiltered,
  forkTaskUndo,
  NO_FORK_TASK_FILTERS,
  splitForkTasks,
} from "@t3tools/client-runtime/state/fork-tasks";
import {
  forkTaskEndedLabel,
  forkTaskKindLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  AlarmClockIcon,
  ArrowLeftIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ServerOffIcon,
  SquareCheckIcon,
  Undo2Icon,
} from "lucide-react";
import type { ReactNode } from "react";

import { isElectron } from "../../env";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { cn } from "../../lib/utils";
import { useInboxBots, useInboxPlaces } from "../../state/forkInbox";
import { useForkTaskPlan, useForkTaskPlanned, useNowMs } from "../../state/forkTaskPlan";
import {
  useForkTaskAct,
  useForkTaskEnded,
  useForkTaskFilters,
  useForkTasks,
} from "../../state/forkTasks";
import { InboxSource } from "../inbox/InboxSource";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { TaskFilters } from "./TaskFilters";
import { type Bots, TASK_CARD, TaskKindIcon, TaskRow, useTaskKind } from "./TaskParts";
import { JustPlanned, TaskGroupCard } from "./TaskTime";
import { TaskView } from "./TaskView";
import { TaskWhenPage } from "./TaskWhenPage";

function TaskColumn(props: {
  column: ForkTaskColumn;
  /** It is the whole page, whose own title says what it is. */
  alone?: boolean;
  bots: Bots;
  selected?: string | undefined;
  matches: (task: ForkTaskEntry) => boolean;
}) {
  const m = useMessages();
  const { kind, groups, tasks, count } = props.column;
  const label = forkTaskKindLabel(kind, m);
  return (
    <section aria-label={label} className={count ? "min-w-0" : "min-w-0 max-sm:hidden"}>
      <h2
        className={
          props.alone
            ? "sr-only"
            : "sticky top-0 z-10 flex h-12 items-center gap-2 bg-background px-1 text-sm font-medium"
        }
      >
        <TaskKindIcon kind={kind} />
        <span className="flex-1">{label}</span>
        <span className="text-xs font-normal text-muted-foreground tabular-nums">{count}</span>
      </h2>
      {groups.map((group) => (
        <TaskGroupCard
          key={group.key}
          group={group}
          bots={props.bots}
          selected={props.selected}
          matches={props.matches}
        />
      ))}
      {tasks.length > 0 && (
        <div className={`${TASK_CARD} divide-y divide-border/60`}>
          {tasks.map((task) => (
            <TaskRow
              key={forkTaskKey(task)}
              task={task}
              bots={props.bots}
              selected={forkTaskKey(task) === props.selected}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** What was just done, for as long as the page offers to take it back. */
function JustEnded({ task }: { task: ForkTaskEntry }) {
  const gt = useGT();
  const m = useMessages();
  const { act, error, disabled } = useForkTaskAct(task);
  return (
    <span role="status" className="flex min-w-0 items-center gap-2 text-xs">
      <span className="shrink-0 font-medium">{forkTaskEndedLabel(task, m)}</span>
      <span dir="auto" className="min-w-0 truncate text-muted-foreground">
        {error ?? task.title}
      </span>
      <Button
        size="xs"
        variant="outline"
        disabled={disabled}
        onClick={() => void act(forkTaskUndo(task))}
      >
        <Undo2Icon />
        {gt`Undo`}
      </Button>
    </span>
  );
}

function RecentRow({ task, bots }: { task: ForkTaskEntry; bots: Bots }) {
  const gt = useGT();
  const m = useMessages();
  const { act, error, disabled } = useForkTaskAct(task);
  return (
    <li className="flex items-center gap-3 px-3 py-2 text-sm">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span dir="auto" className="truncate">
          {task.title}
        </span>
        <span className="flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
          {error ? (
            <span role="alert" className="text-destructive-foreground">
              {error}
            </span>
          ) : (
            <>
              <span className="shrink-0">{forkTaskEndedLabel(task, m)}</span>
              <InboxSource source={forkInboxBotKey(task)} bots={bots} />
            </>
          )}
        </span>
      </span>
      <Button
        size="xs"
        variant="ghost-muted"
        disabled={disabled}
        aria-label={gt`Undo ${{ title: task.title }}`}
        onClick={() => void act(forkTaskUndo(task))}
      >
        <Undo2Icon />
        {gt`Undo`}
      </Button>
    </li>
  );
}

/** One the user put away, with when it is back. */
function SnoozedRow({ task, bots, nowMs }: { task: ForkTaskEntry; bots: Bots; nowMs: number }) {
  const gt = useGT();
  const m = useMessages();
  const kind = useTaskKind();
  const { act, error, disabled } = useForkTaskAct(task);
  return (
    <li className="flex items-center gap-3 px-3 py-2 text-sm">
      <Link
        to="/bots/tasks"
        search={{ ...kind, task: forkTaskKey(task) }}
        className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span dir="auto" className="truncate">
          {task.title}
        </span>
        <span className="flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
          {error ? (
            <span role="alert" className="text-destructive-foreground">
              {error}
            </span>
          ) : (
            <>
              <span className="inline-flex shrink-0 items-center gap-1.5">
                <AlarmClockIcon aria-hidden className="size-3 shrink-0" />
                {snoozeWakeLabel(task.snoozedUntil!, { now: new Date(nowMs).toISOString() }, m)}
              </span>
              <InboxSource source={forkInboxBotKey(task)} bots={bots} />
            </>
          )}
        </span>
      </Link>
      <Button
        size="xs"
        variant="ghost-muted"
        disabled={disabled}
        aria-label={gt`Bring back ${{ title: task.title }}`}
        onClick={() => void act({ type: "snooze", until: null })}
      >
        {gt({ context: "verb, end a task's snooze" })`Bring back`}
      </Button>
    </li>
  );
}

const Page = ({ children }: { children: ReactNode }) => (
  <SidebarInset className="relative h-dvh min-h-0 flex-col overflow-hidden overscroll-y-none">
    {children}
  </SidebarInset>
);

/** fork: tasks. The part of the bots' work that only the user can do. */
export function TasksPage({
  kind: wanted,
  task: selected,
  when,
}: {
  kind?: string | undefined;
  task?: string | undefined;
  when?: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const kind = useTaskKind();
  const navigate = useNavigate();
  const { open, recent, reach, loading, answered } = useForkTasks();
  const bots = useInboxBots();
  const places = useInboxPlaces();
  const [filters, setFilters] = useForkTaskFilters();
  const ended = useForkTaskEnded();
  const nowMs = useNowMs();
  const { awake, snoozed } = splitForkTasks(open, nowMs);
  const { groups } = useForkTaskPlan(awake);
  const shown = filterForkTasks(awake, places, filters);
  const put = filterForkTasks(snoozed, places, filters);
  const narrow = useMediaQuery("(max-width: 1023px)");
  const planned = useForkTaskPlanned();
  const all = arrangeForkTasks(shown, groups);
  const only = findForkTaskKind(all, wanted);
  const columns = only ? [only] : all;
  const count = columns.reduce((sum, column) => sum + column.count, 0);
  /** Whether there is anything here when no filter is on. */
  const any = only
    ? findForkTaskKind(arrangeForkTasks(awake, groups), only.kind)!.count > 0
    : awake.length > 0;
  const isHere = ({ kind }: ForkTaskEntry) => !only || kind === only.kind;
  const finished = recent.filter(isHere);
  const away = put.filter(isHere);
  const title = only ? forkTaskKindLabel(only.kind, m) : gt`Tasks`;
  const matching = new Set(shown.map(forkTaskKey));
  const matches = (task: ForkTaskEntry) => matching.has(forkTaskKey(task));
  const toList = () => void navigate({ to: "/bots/tasks", search: kind });
  const unreached = reach.unreached.map(({ label }) => label).join(", ");
  const notice = unreached && (
    <p className="flex shrink-0 items-center gap-2 border-t px-4 py-2 text-xs text-muted-foreground sm:px-6">
      <ServerOffIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{gt`Could not reach ${{ machines: unreached }}`}</span>
    </p>
  );

  if (when !== undefined)
    return (
      <Page>
        <TaskWhenPage
          key={when}
          at={when}
          open={open}
          groups={groups}
          bots={bots}
          loading={loading}
        />
        {notice}
      </Page>
    );

  if (selected !== undefined) {
    const task = open.find((entry) => forkTaskKey(entry) === selected);
    const { previous, next } = forkTaskNeighbors(columns, selected);
    const step = (label: string, icon: ReactNode, to: ForkTaskEntry | null) => (
      <Button
        size="icon-sm"
        variant="ghost-muted"
        aria-label={label}
        disabled={to === null}
        onClick={() =>
          to &&
          void navigate({
            to: "/bots/tasks",
            search: { ...kind, task: forkTaskKey(to) },
            replace: true,
          })
        }
      >
        {icon}
      </Button>
    );
    const column = columns.find(
      ({ groups: grouped, tasks }) =>
        task !== undefined &&
        [...grouped.flatMap((group) => group.tasks), ...tasks].some(
          (entry) => forkTaskKey(entry) === selected,
        ),
    );
    const isAlone = narrow || !column;
    return (
      <Page>
        <div className="flex min-h-0 flex-1">
          {!isAlone && (
            <aside className="flex w-[19.5rem] shrink-0 flex-col border-e">
              <WorkspacePageHeader electron={isElectron} reserveNativeControls={false}>
                <Button
                  size="sm"
                  variant="ghost-muted"
                  className="-ms-2"
                  render={<Link to="/bots/tasks" search={kind} />}
                >
                  <ArrowLeftIcon className="rtl:rotate-180" />
                  {title}
                </Button>
              </WorkspacePageHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
                <TaskColumn column={column} bots={bots} selected={selected} matches={matches} />
              </div>
            </aside>
          )}
          {task ? (
            <TaskView
              key={selected}
              task={task}
              bots={bots}
              alone={isAlone}
              onBack={isAlone ? toList : undefined}
              steps={
                <>
                  {step(
                    gt`Previous task`,
                    <ChevronLeftIcon className="rtl:rotate-180" />,
                    previous,
                  )}
                  {step(gt`Next task`, <ChevronRightIcon className="rtl:rotate-180" />, next)}
                </>
              }
              onEnded={toList}
            />
          ) : loading ? (
            <div className="flex flex-1 items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{gt`This task is no longer open`}</EmptyTitle>
                <EmptyDescription>
                  {gt`It was finished on another device, or its bot took it back.`}
                </EmptyDescription>
              </EmptyHeader>
              <Button variant="outline" onClick={toList}>
                {gt`Back to Tasks`}
              </Button>
            </Empty>
          )}
        </div>
        {notice}
      </Page>
    );
  }

  // One machine out of reach is a footnote. All of them means nothing is known.
  const cutOff = unreached !== "" && !answered;
  const filterable = open.length > 0 || isForkTaskFiltered(filters);
  const filterRow = { tasks: open, places, bots, filters, onChange: setFilters };
  return (
    <Page>
      <WorkspacePageHeader className="border-b">
        <span className="flex items-center gap-2">
          {only ? (
            <TaskKindIcon kind={only.kind} />
          ) : (
            <SquareCheckIcon aria-hidden className="size-4" />
          )}
          <h1 className="text-sm font-medium">{title}</h1>
          {any && <span className="text-sm text-muted-foreground tabular-nums">{count}</span>}
        </span>
        <span className="flex min-w-0 flex-1 justify-end px-3">
          {planned ? (
            <JustPlanned key={`${planned.block.id}${planned.block.version}`} planned={planned} />
          ) : (
            ended && <JustEnded key={forkTaskKey(ended)} task={ended} />
          )}
        </span>
        {filterable && <TaskFilters {...filterRow} className="max-sm:hidden" />}
      </WorkspacePageHeader>
      {filterable && (
        <TaskFilters
          {...filterRow}
          className="h-11 shrink-0 overflow-x-auto border-b px-2 sm:hidden"
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {count > 0 ? (
          <div
            className={cn(
              "grid items-start gap-x-5 gap-y-4 px-4 pb-8 sm:px-6",
              only ? "max-w-172 pt-4" : "sm:grid-cols-2 xl:grid-cols-4",
            )}
          >
            {columns.map((column) => (
              <TaskColumn
                key={column.kind}
                column={column}
                alone={only !== null}
                bots={bots}
                matches={matches}
              />
            ))}
          </div>
        ) : loading ? (
          <div className="flex min-h-48 flex-1 items-center justify-center">
            <Spinner />
          </div>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                {awake.length > 0 ? (
                  <SquareCheckIcon />
                ) : cutOff ? (
                  <ServerOffIcon />
                ) : (
                  <CheckIcon />
                )}
              </EmptyMedia>
              <EmptyTitle>
                {open.length > 0
                  ? gt`No tasks match`
                  : cutOff
                    ? gt`Could not reach ${{ machines: unreached }}`
                    : gt`No tasks`}
              </EmptyTitle>
              {!any && !cutOff && (
                <EmptyDescription>{gt`Bots put work here that only you can do.`}</EmptyDescription>
              )}
            </EmptyHeader>
            {any && (
              <Button variant="outline" onClick={() => setFilters(NO_FORK_TASK_FILTERS)}>
                {gt`Show all tasks`}
              </Button>
            )}
          </Empty>
        )}
        {away.length > 0 && (
          <section aria-label={gt`Snoozed`} className="px-4 pb-4 sm:px-6">
            <h2 className="flex h-12 items-center px-1 text-sm font-medium">{gt`Snoozed`}</h2>
            <ul className={`${TASK_CARD} max-w-160 divide-y divide-border/60`}>
              {away.map((task) => (
                <SnoozedRow key={forkTaskKey(task)} task={task} bots={bots} nowMs={nowMs} />
              ))}
            </ul>
          </section>
        )}
        {finished.length > 0 && (
          <section aria-label={gt`Recently finished`} className="px-4 pb-10 sm:px-6">
            <h2 className="flex h-12 items-center px-1 text-sm font-medium">{gt`Recently finished`}</h2>
            <ul className={`${TASK_CARD} max-w-160 divide-y divide-border/60`}>
              {finished.map((task) => (
                <RecentRow key={forkTaskKey(task)} task={task} bots={bots} />
              ))}
            </ul>
          </section>
        )}
      </div>
      {notice}
    </Page>
  );
}
