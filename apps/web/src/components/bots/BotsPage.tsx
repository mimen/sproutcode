import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  type BotInboxCount,
  botDirectory,
  botDirectoryRows,
  countInboxByThread,
  forkBotSessionTargets,
  splitDeprioritizedBots,
} from "@t3tools/client-runtime/state/fork-bots-section";
import {
  type RunningGroup,
  runningGroupSize,
  runningStartedAt,
} from "@t3tools/client-runtime/state/fork-running";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { forkBotItemDueMs, type ForkBot } from "@t3tools/contracts/forkBots";
import { textDirection } from "@t3tools/shared/textDirection";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  BellIcon,
  BellOffIcon,
  BotIcon,
  ChevronRightIcon,
  EllipsisIcon,
  SearchIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { isElectron } from "~/env";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import {
  availableBotSessions,
  confirmForkBotSessions,
  useForkBotNextRuns,
  useForkBotsLookup,
  useSetForkBotDeprioritized,
  useStartForkBotSessions,
} from "../../state/forkBots";
import { useForkInbox } from "../../state/forkInbox";
import { useBotThreads, useRunningGroups } from "../../state/forkRunning";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ForkBotIcon } from "../ForkBotIcon";
import { useForkInboxCounts } from "../Sidebar.forkInbox";
import { ScheduledRelativeLabel } from "../settings/ScheduledRelativeLabel";
import { BotInboxBadge } from "../sidebar/ForkInboxBadge";
import { ForkRailBranch } from "../sidebar/ForkBotRail";
import {
  RelativeTimeLabel,
  resolveSidebarThreadStatus,
  TopStatusIcon,
} from "../sidebar/SidebarThreadRow";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { RunningRootIcon, useRunningRootName } from "./RunningRoot";

type Thread = EnvironmentThreadShell;
const keyOf = (thread: Pick<Thread, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

const ROW =
  "relative flex min-w-0 items-center gap-2 rounded-md px-1.5 text-start hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Every row on this page is a thread, and pressing it goes there. */
function ThreadLink(props: {
  readonly thread: Thread;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const { thread } = props;
  return (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id))}
      className={cn(ROW, props.className)}
    >
      {props.children}
    </Link>
  );
}

function Rail({ last }: { last: boolean }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 text-foreground opacity-20">
      <ForkRailBranch last={last} className="start-3.25" elbowClassName="h-1/2 w-2" />
    </span>
  );
}

const AGENTS_SHOWN = 3;

function RunningGroupRows({ group, name }: { group: RunningGroup<Thread>; name: string }) {
  const gt = useGT();
  const [all, setAll] = useState(false);
  const { root, agents } = group;
  const folds = agents.length > AGENTS_SHOWN + 1;
  const shown = all || !folds ? agents : agents.slice(0, AGENTS_SHOWN);
  const more = agents.length - shown.length;
  return (
    <div data-testid="bots-running-group" className="flex flex-col pb-1">
      <ThreadLink thread={root} className="h-7.5 text-sm">
        <RunningRootIcon root={root} />
        <span dir={textDirection(name)} className="min-w-0 flex-1 truncate font-medium">
          {name}
        </span>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {agents.length > 0 ? (
            runningGroupSize(group)
          ) : (
            <span className="text-xs">
              <RelativeTimeLabel timestamp={runningStartedAt(root)} />
            </span>
          )}
        </span>
      </ThreadLink>
      {shown.map((agent, index) => (
        <div key={keyOf(agent)} className="relative ps-7">
          <Rail last={more === 0 && index === shown.length - 1} />
          <ThreadLink thread={agent} className="h-7 text-sm">
            <span
              dir={textDirection(agent.title)}
              className="min-w-0 flex-1 truncate text-foreground/80"
            >
              {agent.title}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              <RelativeTimeLabel timestamp={runningStartedAt(agent)} />
            </span>
          </ThreadLink>
        </div>
      ))}
      {folds ? (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="h-6 cursor-pointer rounded-md ps-8.5 text-start text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {all ? gt`Show fewer` : gt`${{ count: more }} more`}
        </button>
      ) : null}
    </div>
  );
}

function Heading({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h2 className="flex items-baseline gap-2 px-1.5 pb-2 text-sm font-medium">
      {children}
      {count === undefined ? null : (
        <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
      )}
    </h2>
  );
}

const NEXT_RUNS_SHOWN = 5;

function Activity(props: {
  readonly bots: readonly Thread[];
  readonly nameOf: (thread: Thread) => string;
  readonly statusOf: (thread: Thread) => BotStatus;
  readonly lookup: (thread: Thread) => ForkBot | null;
}) {
  const groups = useRunningGroups();
  const rootName = useRunningRootName(groups);
  const nextRunAt = useForkBotNextRuns(props.bots);
  const total = groups.reduce((sum, group) => sum + runningGroupSize(group), 0);
  const stopped = props.bots.filter((bot) => props.statusOf(bot)?.stopped);
  const upcoming = props.bots
    .flatMap((bot) => {
      const at = nextRunAt(bot);
      return at === null ? [] : [{ bot, at }];
    })
    .toSorted((a, b) => a.at.localeCompare(b.at))
    .slice(0, NEXT_RUNS_SHOWN);
  return (
    <aside className="flex w-76 shrink-0 flex-col gap-5 overflow-y-auto border-e px-3 py-4 max-md:w-full max-md:overflow-visible max-md:border-e-0">
      <section>
        <Heading count={total}>
          <T>Running now</T>
        </Heading>
        {groups.map((group) => (
          <RunningGroupRows key={keyOf(group.root)} group={group} name={rootName(group.root)} />
        ))}
      </section>
      {stopped.length > 0 ? (
        <section>
          <Heading>
            <T>Stopped</T>
          </Heading>
          {stopped.map((bot) => {
            const status = props.statusOf(bot)!;
            return (
              <ThreadLink key={keyOf(bot)} thread={bot} className="h-7.5 text-sm">
                <ForkBotIcon bot={props.lookup(bot)} />
                <span className="min-w-0 flex-1 truncate">{props.nameOf(bot)}</span>
                <span
                  className={cn(
                    "flex shrink-0 items-center gap-1 text-xs font-medium",
                    status.className,
                  )}
                >
                  <TopStatusIcon icon={status.icon} />
                  {status.label}
                </span>
              </ThreadLink>
            );
          })}
        </section>
      ) : null}
      {upcoming.length > 0 ? (
        <section>
          <Heading>
            <T>Next runs</T>
          </Heading>
          {upcoming.map(({ bot, at }) => (
            <ThreadLink key={keyOf(bot)} thread={bot} className="h-7.5 text-sm">
              <ForkBotIcon bot={props.lookup(bot)} />
              <span className="min-w-0 flex-1 truncate">{props.nameOf(bot)}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                <ScheduledRelativeLabel value={at} />
              </span>
            </ThreadLink>
          ))}
        </section>
      ) : null}
    </aside>
  );
}

const STOPPED = new Set(["approval", "input", "action", "request", "failed", "limited"]);

/** The thread's own status mark. A finished run is not news here. */
function useBotStatus() {
  const gt = useGT();
  return (thread: Thread) => {
    const { status, topStatus } = resolveSidebarThreadStatus(
      thread,
      thread.lastVisitedAt ?? undefined,
      null,
      gt,
    );
    return status === "ready" || topStatus === null
      ? null
      : { ...topStatus, stopped: STOPPED.has(status) };
  };
}
type BotStatus = ReturnType<ReturnType<typeof useBotStatus>>;

function BotRow(props: {
  readonly thread: Thread;
  readonly bot: ForkBot | null;
  readonly name: string;
  readonly status: BotStatus;
  /** Agents running under it, itself aside. */
  readonly under: number;
  readonly inbox: BotInboxCount | undefined;
  readonly onToggleDeprioritized: (thread: Thread) => void;
}) {
  const gt = useGT();
  const { status, under } = props;
  const deprioritized = props.thread.botDeprioritized === true;
  const awake = !deprioritized && (status !== null || under > 0);
  return (
    <div className="group flex min-w-0 flex-1 items-center gap-0.5">
      <ThreadLink thread={props.thread} className="h-7.5 flex-1 gap-1.5 text-sm">
        <ForkBotIcon bot={props.bot} className={cn(!awake && "opacity-55")} />
        <span className={cn("min-w-0 truncate", !awake && "text-muted-foreground")}>
          {props.name}
        </span>
        {status ? (
          <span
            role="img"
            aria-label={status.label}
            className={cn("inline-flex shrink-0", status.className)}
          >
            <TopStatusIcon icon={status.icon} />
          </span>
        ) : null}
        {under > 0 ? (
          <span
            role="img"
            aria-label={gt`${{ count: under }} running under it`}
            className="shrink-0 text-xs font-medium tabular-nums text-info-foreground"
          >
            {under}
          </span>
        ) : null}
        <span className="ms-auto flex shrink-0">
          {props.inbox ? <BotInboxBadge {...props.inbox} /> : null}
        </span>
      </ThreadLink>
      <span
        className={cn(
          "shrink-0 transition-opacity",
          deprioritized
            ? "opacity-80 hover:opacity-100"
            : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
        )}
      >
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={
            deprioritized
              ? gt`Restore priority for ${{ name: props.name }}`
              : gt`Deprioritize ${{ name: props.name }}`
          }
          title={deprioritized ? gt`Restore bot priority` : gt`Deprioritize bot`}
          onClick={() => props.onToggleDeprioritized(props.thread)}
        >
          {deprioritized ? <BellIcon className="size-3.5" /> : <BellOffIcon className="size-3.5" />}
        </Button>
      </span>
    </div>
  );
}

function OptionsMenu({ bots }: { bots: readonly Thread[] }) {
  const gt = useGT();
  const navigate = useNavigate();
  const startSessions = useStartForkBotSessions();
  const targets = availableBotSessions(bots, `${useNowMinute()}Z`);
  const startAll = async () => {
    if (!(await confirmForkBotSessions(targets, "fleet"))) return;
    startSessions(targets);
    await navigate({ to: "/bots/questions" });
  };
  return (
    <Menu>
      <MenuTrigger
        aria-label={gt`Bot options`}
        render={<Button variant="ghost-muted" size="icon-xs" />}
      >
        <EllipsisIcon className="size-3.5" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem onClick={() => void navigate({ to: "/bots/map" })}>
          <T>Bot map</T>
        </MenuItem>
        <MenuItem onClick={() => void navigate({ to: "/settings/bots" })}>
          <T>Bot settings</T>
        </MenuItem>
        {targets.length > 0 ? (
          <>
            <MenuSeparator />
            <MenuItem onClick={() => void startAll()}>
              <T>Start /here with every bot</T>
            </MenuItem>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}

/** fork: bots. Every bot by department, beside what runs now and which bot is behind it. */
export function BotsPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [deprioritizedOpen, setDeprioritizedOpen] = useState(false);
  const bots = forkBotSessionTargets(useBotThreads());
  const { active: activeBots, deprioritized: deprioritizedBots } = splitDeprioritizedBots(bots);
  const lookup = useForkBotsLookup(bots);
  const inbox = useForkInboxCounts();
  const fullInbox = useForkInbox();
  const deprioritizedInbox = countInboxByThread(
    fullInbox.deprioritized.open.map(({ environmentId, threadId, due }) => ({
      environmentId,
      threadId,
      due: due ? forkBotItemDueMs(due) : null,
    })),
    fullInbox.nowMs,
  );
  const setDeprioritized = useSetForkBotDeprioritized();
  const statusOf = useBotStatus();
  const under = new Map(
    useRunningGroups().map((group) => [keyOf(group.root), group.agents.length]),
  );
  const nameOf = (thread: Thread) => lookup(thread)?.name ?? thread.title;
  const departments = botDirectory(activeBots, lookup, query);
  const deprioritizedMatches = botDirectory(deprioritizedBots, lookup, query)
    .flatMap(({ members }) => members)
    .toSorted((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const searching = query.trim() !== "";
  const showDeprioritized = searching || deprioritizedOpen;
  const first = searching ? (departments[0]?.members[0] ?? deprioritizedMatches[0]) : undefined;
  const toggleDeprioritized = (thread: Thread) =>
    void setDeprioritized(
      scopeThreadRef(thread.environmentId, thread.id),
      !thread.botDeprioritized,
    );
  const row = (thread: Thread, counts: ReadonlyMap<string, BotInboxCount> = inbox) => (
    <BotRow
      thread={thread}
      bot={lookup(thread)}
      name={nameOf(thread)}
      status={statusOf(thread)}
      under={under.get(keyOf(thread)) ?? 0}
      inbox={counts.get(keyOf(thread))}
      onToggleDeprioritized={toggleDeprioritized}
    />
  );
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <BotIcon aria-hidden className="size-4 shrink-0" />
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium">
            {gt({ context: "sidebar bots section" })`Bots`}
          </h1>
          <span className="flex w-56 min-w-0 items-center gap-2 text-sm">
            <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <Input
              unstyled
              size="sm"
              aria-label={gt`Search bots`}
              placeholder={gt`Search ${{ count: bots.length }} bots`}
              value={query}
              onValueChange={setQuery}
              onKeyDown={(event) => {
                if (event.key === "Escape") setQuery("");
                if (event.key !== "Enter" || event.nativeEvent.isComposing || !first) return;
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(scopeThreadRef(first.environmentId, first.id)),
                });
              }}
            />
          </span>
          <OptionsMenu bots={activeBots} />
        </WorkspacePageHeader>
        <div className="flex min-h-0 flex-1 max-md:flex-col max-md:overflow-y-auto">
          <Activity bots={bots} nameOf={nameOf} statusOf={statusOf} lookup={lookup} />
          <div className="min-w-0 flex-1 overflow-y-auto px-4 py-3 max-md:overflow-visible">
            {departments.length === 0 && deprioritizedMatches.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                <T>No matching bots</T>
              </p>
            ) : (
              <>
                {departments.length > 0 ? (
                  <div className="columns-[12.5rem] gap-4">
                    {departments
                      .toSorted((a, b) => b.members.length - a.members.length)
                      .map(({ name, members }) => (
                        <section key={name} className="mb-5 break-inside-avoid">
                          <DepartmentHeading name={name} members={members} inbox={inbox} />
                          {botDirectoryRows(members, lookup).map(({ thread, children }) => (
                            <div key={keyOf(thread)}>
                              <div className="flex">{row(thread)}</div>
                              {children.map((child, index) => (
                                <div key={keyOf(child)} className="relative flex ps-5">
                                  <Rail last={index === children.length - 1} />
                                  {row(child)}
                                </div>
                              ))}
                            </div>
                          ))}
                        </section>
                      ))}
                  </div>
                ) : null}
                {deprioritizedMatches.length > 0 ? (
                  <section
                    data-testid="bots-deprioritized-section"
                    className={cn(departments.length > 0 && "mt-4 border-t pt-3")}
                  >
                    <button
                      type="button"
                      aria-expanded={showDeprioritized}
                      onClick={() => setDeprioritizedOpen((open) => !open)}
                      className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-1.5 text-sm font-medium text-muted-foreground hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <ChevronRightIcon
                        aria-hidden
                        className={cn("size-3.5 shrink-0", showDeprioritized && "rotate-90")}
                      />
                      <BellOffIcon aria-hidden className="size-3.5 shrink-0" />
                      <span>{gt`Deprioritized`}</span>
                      <span className="font-normal tabular-nums text-muted-foreground">
                        {deprioritizedMatches.length}
                      </span>
                    </button>
                    {showDeprioritized ? (
                      <div className="mt-1 columns-[12.5rem] gap-4">
                        {deprioritizedMatches.map((thread) => (
                          <div key={keyOf(thread)} className="flex break-inside-avoid">
                            {row(thread, deprioritizedInbox)}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </section>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}

function DepartmentHeading(props: {
  readonly name: string;
  readonly members: readonly Thread[];
  readonly inbox: ReadonlyMap<string, BotInboxCount>;
}) {
  const counts = props.members.flatMap((member) => props.inbox.get(keyOf(member)) ?? []);
  return (
    <h2 className="flex h-8 items-center gap-2 px-1.5 text-sm font-medium">
      <span className="min-w-0 flex-1 truncate">{props.name || <T>Other</T>}</span>
      <BotInboxBadge
        count={counts.reduce((sum, { count }) => sum + count, 0)}
        overdue={counts.some(({ overdue }) => overdue)}
      />
    </h2>
  );
}
