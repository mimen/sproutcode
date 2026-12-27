import { forkInboxAgo } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  arrangeForkInbox,
  type ForkInboxFilter,
  type ForkInboxGroupBy,
  type ForkInboxPlaces,
  type ForkInboxSort,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxLine,
  forkInboxLines,
  type ForkInboxUpdateEntry,
  holdForkInboxLines,
  matchesForkInboxSearch,
  withClosedForkInboxEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT, useLocale, useMessages } from "gt-react";
import {
  ArrowDownWideNarrowIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  LayersIcon,
  MessageSquareIcon,
} from "lucide-react";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import type { useForkInbox, useInboxBots } from "../../state/forkInbox";
import { Button } from "../ui/button";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { InboxNews } from "./InboxTalk";
import { InboxDue, InboxKindIcon, InboxQuick, InboxWaiting, useInboxKinds } from "./InboxFacts";
import { InboxLines } from "./InboxLines";
import { InboxSource, InboxSourceIcon } from "./InboxSource";

type Bots = ReturnType<typeof useInboxBots>;
type Line = ForkInboxLine<ForkInboxEntry>;

const LINE = "flex w-full items-start gap-2.5 rounded-lg px-2.5 text-start";
const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40";

/** One line of the Inbox, the same for what is open, put off, or closed. */
export function InboxLine(props: {
  icon: ReactNode;
  title: string;
  /** What a report says, between its title and its source. */
  takeaway?: string;
  /** Whose it is: an `InboxSource`. */
  source?: ReactNode;
  selected?: boolean;
  closed?: boolean;
  end?: ReactNode;
  below?: ReactNode;
  onClick: () => void;
  onContextMenu?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
}) {
  return (
    <button
      type="button"
      data-inbox-line
      aria-current={props.selected || undefined}
      onClick={props.onClick}
      onContextMenu={props.onContextMenu}
      className={cn(
        LINE,
        FOCUS,
        "py-1.5 text-sm",
        props.selected
          ? "bg-primary/8 ring-1 ring-primary/15 ring-inset dark:bg-primary/20 dark:ring-primary/40"
          : "hover:bg-accent/50",
        props.closed && "opacity-60",
      )}
    >
      <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground">
        {props.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-2">
          <span dir="auto" className="line-clamp-2 min-w-0 flex-1 font-medium wrap-anywhere">
            {props.title}
          </span>
          {props.end && (
            <span className="flex h-5 max-w-28 shrink-0 items-center text-xs">{props.end}</span>
          )}
        </span>
        {props.takeaway && (
          <span dir="auto" className="mt-0.5 line-clamp-2 text-xs wrap-anywhere">
            {props.takeaway}
          </span>
        )}
        {(props.source || props.below) && (
          <span className="mt-0.5 flex h-4 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1">{props.source}</span>
            {props.below}
          </span>
        )}
      </span>
    </button>
  );
}

export function InboxEntryLine(props: {
  entry: ForkInboxEntry;
  bots: Bots;
  nowMs: number;
  selected: boolean;
  closed?: boolean | undefined;
  /** Its bot has it, or is about to. */
  working?: boolean;
  /** Its heading names the source already, so the line says how old it is. */
  aged?: boolean;
  onSelect: (entry: ForkInboxEntry) => void;
  onContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
}) {
  const { entry, nowMs } = props;
  const locale = useLocale();
  const m = useMessages();
  return (
    <InboxLine
      icon={<InboxKindIcon category={entry.category} via={entry.via} />}
      title={entry.title}
      source={
        props.aged ? (
          forkInboxAgo(entry.createdAt, { nowMs, locale, m })
        ) : (
          <InboxSource source={forkInboxBotKey(entry)} bots={props.bots} />
        )
      }
      selected={props.selected}
      closed={props.closed === true}
      end={
        props.closed ? (
          <CircleCheckIcon className="size-3.5 text-success-foreground" />
        ) : props.working || entry.talk?.waitingSince ? (
          <Spinner size="sm" tone="muted" />
        ) : entry.talk?.news ? (
          <InboxNews news={entry.talk.news} />
        ) : entry.due ? (
          <InboxDue due={entry.due} nowMs={nowMs} />
        ) : entry.waiting ? (
          <InboxWaiting waiting={entry.waiting} />
        ) : null
      }
      below={entry.quick && !props.closed ? <InboxQuick /> : null}
      onClick={() => props.onSelect(entry)}
      onContextMenu={
        props.closed || !props.onContextMenu
          ? undefined
          : (event) => props.onContextMenu!(entry, event)
      }
    />
  );
}

export function InboxHeading(props: {
  label: string;
  count: number;
  icon?: ReactNode;
  /** Under the heading before it. */
  nested?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex h-7 items-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground",
        props.nested && "ps-9",
      )}
    >
      {props.icon}
      <span dir="auto" className="min-w-0 flex-1 truncate">
        {props.label}
      </span>
      <span className="tabular-nums">{props.count}</span>
    </div>
  );
}

/** Folds the rest of a group away, or back. */
export function InboxFoldLine(props: { open: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-inbox-line
      aria-expanded={props.open}
      className={cn(
        LINE,
        FOCUS,
        "h-7 items-center text-xs text-muted-foreground hover:bg-accent/50",
      )}
      onClick={props.onClick}
    >
      <span className="w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      <ChevronDownIcon className={cn("size-3", props.open && "rotate-180")} />
    </button>
  );
}

/** Up and Down walk the lines, as in any other list. */
export function walkInboxLines(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const lines = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-inbox-line]")];
  const at = lines.indexOf(event.target as HTMLElement);
  const next = lines[at + (event.key === "ArrowDown" ? 1 : -1)];
  if (at < 0 || !next) return;
  event.preventDefault();
  next.focus();
}

/** The open entries the list shows with these filters, before they are grouped. */
export const filterInbox = (
  open: readonly ForkInboxEntry[],
  bots: Bots,
  { quickOnly, search }: { quickOnly: boolean; search: string },
) =>
  open.filter(
    (entry) =>
      (!quickOnly || entry.quick) &&
      (search === "" || matchesForkInboxSearch(entry, bots.name(forkInboxBotKey(entry)), search)),
  );

/** Group or Sort. Its choice shows only when it is not the usual one. */
function OrderMenu<T extends string>(props: {
  name: string;
  icon: ReactNode;
  choices: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { choices, value } = props;
  const label = choices.find(([id]) => id === value)![1];
  const usual = value === choices[0]![0];
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size="xs"
            variant={usual ? "ghost-muted" : "ghost"}
            aria-label={`${props.name}: ${label}`}
          />
        }
      >
        {usual && props.icon}
        {props.name}
        {!usual && <span className="text-muted-foreground">{label}</span>}
        <ChevronDownIcon className="size-3 opacity-70" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuRadioGroup value={value} onValueChange={(next) => props.onChange(next as T)}>
          {choices.map(([id, text]) => (
            <MenuRadioItem key={id} value={id} closeOnClick>
              <span className="flex items-center justify-between gap-3">
                {text}
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

export function InboxList(props: {
  /** Already narrowed by the filter. */
  inbox: ReturnType<typeof useForkInbox>;
  bots: Bots;
  places: ForkInboxPlaces;
  filters: readonly ForkInboxFilter[];
  search: string;
  quickOnly: boolean;
  onQuickOnly: (quick: boolean) => void;
  grouping: ForkInboxGroupBy;
  onGrouping: (grouping: ForkInboxGroupBy) => void;
  sort: ForkInboxSort;
  onSort: (sort: ForkInboxSort) => void;
  selected: string | null;
  /** The item on screen, when its bot settled it there. */
  settled: ForkInboxEntry | null;
  onSelect: (entry: ForkInboxEntry) => void;
  updates: readonly ForkInboxUpdateEntry[];
  updatesOpen: boolean;
  /** Without an update, opens all of them. */
  onUpdates: (update: ForkInboxUpdateEntry | null) => void;
  onWake: (entry: ForkInboxEntry) => void;
  onTakeBack: (entry: ForkInboxEntry) => void;
  onEntryContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  onUpdateContextMenu?:
    | ((update: ForkInboxUpdateEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  /** What could not be read, under the list. */
  notice: ReactNode;
  /** The Reports section, at the bottom, or on top once nothing is open. */
  reports?: ReactNode;
}) {
  const { inbox, bots, places, search, grouping, sort } = props;
  const { nowMs } = inbox;
  const gt = useGT();
  const kinds = useInboxKinds();
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [resting, setResting] = useState(false);
  const [held, setHeld] = useState<{ readonly view: string; readonly lines: readonly Line[] }>({
    view: "",
    lines: [],
  });

  const quick = inbox.open.filter((entry) => entry.quick);
  const { settled } = props;
  const visible = filterInbox(
    settled ? withClosedForkInboxEntry(inbox.open, settled, nowMs) : inbox.open,
    bots,
    { quickOnly: props.quickOnly, search },
  );
  const fresh = forkInboxLines(
    arrangeForkInbox(visible, { group: grouping, sort, places, nowMs }),
    {
      nowMs,
      closed: settled ? forkInboxEntryId(settled) : undefined,
      unfolded,
      // A fold keeps one bot from filling a mixed list. It must not hide what the user asked to
      // see, break an order by age, or fold a bot under its own heading.
      fold: search === "" && props.filters.length === 0 && grouping !== "bot" && sort === "due",
    },
  );
  // A view the user just changed is drawn at once; anything else waits for the pointer to leave.
  const view = JSON.stringify([
    grouping,
    sort,
    props.filters,
    props.quickOnly,
    search,
    [...unfolded],
  ]);
  const holds = resting && held.view === view;
  const lines = holds ? holdForkInboxLines(held.lines, inbox.open) : fresh;
  if (!holds && (held.view !== view || !sameLines(held.lines, fresh)))
    setHeld({ view, lines: fresh });

  const groupLabel = (key: string) => {
    if (grouping === "kind") return kinds(key).many;
    if (grouping === "bot") return bots.name(key);
    if (grouping === "project") return places.label({ level: "project", key });
    return key === "today" ? gt`Today` : key === "week" ? gt`This week` : gt`Whenever`;
  };
  const groupings = [
    ["priority", gt`Due date`],
    ["kind", gt`Kind`],
    ["bot", gt`Bot or thread`],
    ["project", gt`Project`],
    ["none", gt({ context: "no grouping" })`None`],
  ] as const;
  const sorts = [
    ["due", gt`Due date`],
    ["newest", gt`Newest`],
    ["oldest", gt`Oldest`],
  ] as const;
  const groupIcon = (key: string) => {
    if (grouping === "kind") return <InboxKindIcon category={key} className="size-3.5" />;
    if (grouping === "bot") return <InboxSourceIcon source={key} bots={bots} />;
    const project = grouping === "project" ? places.project(key) : null;
    return project && <ProjectFavicon project={project} className="size-3.5" />;
  };
  const [first, ...more] = props.updates;
  const nothingOpen = inbox.open.length === 0 && props.updates.length === 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {nothingOpen && props.reports}
      <div className="flex shrink-0 flex-wrap items-center gap-1 px-3 pt-3 pb-2">
        <ToggleGroup
          aria-label={gt`Filter inbox`}
          value={[props.quickOnly ? "quick" : "all"]}
          onValueChange={([next]) => {
            if (next === "all" || next === "quick") props.onQuickOnly(next === "quick");
          }}
        >
          <ToggleGroupItem value="all">
            {gt({ context: "every inbox item" })`All`}
            <span className="tabular-nums text-muted-foreground">{inbox.open.length}</span>
          </ToggleGroupItem>
          {(quick.length > 0 || props.quickOnly) && (
            <ToggleGroupItem value="quick">
              <InboxQuick />
              {gt`Quick`}
              <span className="tabular-nums text-muted-foreground">{quick.length}</span>
            </ToggleGroupItem>
          )}
        </ToggleGroup>
        <span className="ms-auto flex items-center">
          <OrderMenu
            name={gt({ context: "verb, arrange the list under headings" })`Group`}
            icon={<LayersIcon />}
            choices={groupings}
            value={grouping}
            onChange={props.onGrouping}
          />
          <OrderMenu
            name={gt({ context: "verb, order the list" })`Sort`}
            icon={<ArrowDownWideNarrowIcon />}
            choices={sorts}
            value={sort}
            onChange={props.onSort}
          />
        </span>
      </div>
      {first && search === "" && !props.quickOnly && (
        <div className="shrink-0 border-b px-2 pb-1.5" onKeyDown={walkInboxLines}>
          <InboxLine
            icon={<MessageSquareIcon className="size-4" />}
            title={first.text}
            source={<InboxSource source={forkInboxBotKey(first)} bots={bots} />}
            selected={props.updatesOpen && more.length === 0}
            onClick={() => props.onUpdates(first)}
            onContextMenu={
              props.onUpdateContextMenu
                ? (event) => props.onUpdateContextMenu!(first, event)
                : undefined
            }
          />
          {more.length > 0 && (
            <button
              type="button"
              data-inbox-line
              aria-current={props.updatesOpen || undefined}
              onClick={() => props.onUpdates(null)}
              className={cn(
                LINE,
                FOCUS,
                "h-8 items-center text-sm",
                props.updatesOpen ? "bg-accent" : "hover:bg-accent/50",
              )}
            >
              <MessageSquareIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{gt`More updates`}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{more.length}</span>
              <ChevronRightIcon className="size-3 text-muted-foreground" />
            </button>
          )}
        </div>
      )}
      <div
        data-testid="inbox-list"
        className="min-h-0 flex-1"
        onPointerEnter={(event) => event.pointerType === "mouse" && setResting(true)}
        onPointerLeave={() => setResting(false)}
        onKeyDown={walkInboxLines}
      >
        {lines.length === 0 && (inbox.open.length > 0 || props.filters.length > 0) && (
          <p role="status" className="px-4.5 pt-3 text-sm text-muted-foreground">
            {gt`No requests match`}
          </p>
        )}
        <InboxLines lines={lines} selected={props.selected} typeOf={(line) => line.type}>
          {(line) =>
            line.type === "group" ? (
              <InboxHeading
                label={groupLabel(line.key)}
                count={line.count}
                nested={line.depth === 1}
                icon={groupIcon(line.key)}
              />
            ) : line.type === "fold" ? (
              <InboxFoldLine
                open={line.open}
                label={
                  line.open
                    ? gt`Show fewer from ${{ bot: bots.name(line.bot) }}`
                    : gt`${{ count: line.count }} more from ${{ bot: bots.name(line.bot) }}`
                }
                onClick={() =>
                  setUnfolded((open) => {
                    const next = new Set(open);
                    if (!next.delete(line.id)) next.add(line.id);
                    return next;
                  })
                }
              />
            ) : (
              <InboxEntryLine
                entry={line.entry}
                bots={bots}
                nowMs={nowMs}
                selected={line.id === props.selected}
                closed={line.closed}
                aged={grouping === "bot"}
                onSelect={props.onSelect}
                onContextMenu={props.onEntryContextMenu}
              />
            )
          }
        </InboxLines>
      </div>
      {props.notice}
      {(inbox.bots.length > 0 || inbox.snoozed.length > 0 || inbox.waiting.length > 0) && (
        <div className="shrink-0 border-t px-2 py-1.5">
          <PutAside
            label={gt`Waiting on agents`}
            entries={inbox.bots}
            working
            onContextMenu={props.onEntryContextMenu}
            {...{ bots, nowMs, selected: props.selected, onSelect: props.onSelect }}
          />
          <PutAside
            label={gt({ context: "sidebar section" })`Snoozed`}
            entries={inbox.snoozed}
            action={gt({ context: "verb, end a snooze now" })`Wake`}
            onAction={props.onWake}
            onContextMenu={props.onEntryContextMenu}
            {...{ bots, nowMs, selected: props.selected, onSelect: props.onSelect }}
          />
          <PutAside
            label={gt`Waiting on others`}
            entries={inbox.waiting}
            action={gt`Take back`}
            onAction={props.onTakeBack}
            onContextMenu={props.onEntryContextMenu}
            {...{ bots, nowMs, selected: props.selected, onSelect: props.onSelect }}
          />
        </div>
      )}
      {!nothingOpen && props.reports}
    </div>
  );
}

const sameLines = (left: readonly Line[], right: readonly Line[]) =>
  left.length === right.length &&
  left.every((line, index) => {
    const other = right[index]!;
    return (
      line.id === other.id &&
      line.type === other.type &&
      (line.type !== "entry" ||
        (line.entry === (other as typeof line).entry &&
          line.closed === (other as typeof line).closed)) &&
      (line.type === "entry" || line.count === (other as typeof line).count)
    );
  });

/** What is out of the list for now: a count that opens. */
function PutAside(props: {
  label: string;
  entries: readonly ForkInboxEntry[];
  working?: boolean;
  action?: string;
  onAction?: (entry: ForkInboxEntry) => void;
  onContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  bots: Bots;
  nowMs: number;
  selected: string | null;
  onSelect: (entry: ForkInboxEntry) => void;
}) {
  const [open, setOpen] = useState(false);
  if (props.entries.length === 0) return null;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          FOCUS,
          "flex h-7 w-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent/50",
        )}
      >
        <ChevronRightIcon className={cn("size-3", open && "rotate-90")} />
        <span className="flex-1 text-start">{props.label}</span>
        <span className="tabular-nums">{props.entries.length}</span>
      </button>
      {open && (
        <div className="-mx-2 max-h-52 overflow-y-auto px-2" onKeyDown={walkInboxLines}>
          {props.entries.map((entry) => (
            <div key={forkInboxEntryId(entry)} className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <InboxEntryLine
                  entry={entry}
                  bots={props.bots}
                  working={props.working === true}
                  nowMs={props.nowMs}
                  selected={forkInboxEntryId(entry) === props.selected}
                  onSelect={props.onSelect}
                  onContextMenu={props.onContextMenu}
                />
              </div>
              {props.onAction && (
                <Button size="xs" variant="ghost-muted" onClick={() => props.onAction!(entry)}>
                  {props.action}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
