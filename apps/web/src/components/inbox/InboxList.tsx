import { useAtomValue } from "@effect/atom-react";
import { forkInboxReturned, forkInboxUnsent } from "@t3tools/client-runtime/state/fork-inbox-atoms";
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
  forkInboxTalkId,
  type ForkInboxUpdateEntry,
  holdForkInboxLines,
  matchesForkInboxSearch,
  withClosedForkInboxEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT, useLocale, useMessages } from "gt-react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  MessageSquareIcon,
} from "lucide-react";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import type { useForkInbox, useInboxBots } from "../../state/forkInbox";
import { Spinner } from "../ui/spinner";
import { inboxSession } from "./inboxSession";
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
  const gt = useGT();
  const locale = useLocale();
  const m = useMessages();
  const returned = useAtomValue(
    inboxSession.stateAtom,
    (state) =>
      forkInboxReturned(state, entry) ??
      (forkInboxUnsent(state).has(forkInboxTalkId(entry)) ? "unsent" : null),
  );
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
        ) : returned ? (
          <span className="text-destructive-foreground">
            {returned === "unsent" ? gt`Not sent` : gt`Not confirmed`}
          </span>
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
export const filterInbox = (open: readonly ForkInboxEntry[], bots: Bots, search: string) =>
  open.filter(
    (entry) =>
      search === "" || matchesForkInboxSearch(entry, bots.name(forkInboxBotKey(entry)), search),
  );

export function InboxList(props: {
  /** Already narrowed by the filter. */
  inbox: ReturnType<typeof useForkInbox>;
  bots: Bots;
  places: ForkInboxPlaces;
  filters: readonly ForkInboxFilter[];
  search: string;
  grouping: ForkInboxGroupBy;
  sort: ForkInboxSort;
  selected: string | null;
  /** The item on screen, when its bot settled it there. */
  settled: ForkInboxEntry | null;
  onSelect: (entry: ForkInboxEntry) => void;
  updates: readonly ForkInboxUpdateEntry[];
  updatesOpen: boolean;
  /** Without an update, opens all of them. */
  onUpdates: (update: ForkInboxUpdateEntry | null) => void;
  onEntryContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  onUpdateContextMenu?:
    | ((update: ForkInboxUpdateEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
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

  const { settled } = props;
  const visible = filterInbox(
    settled ? withClosedForkInboxEntry(inbox.open, settled, nowMs) : inbox.open,
    bots,
    search,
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
  const view = JSON.stringify([grouping, sort, props.filters, search, [...unfolded]]);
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
  const groupIcon = (key: string) => {
    if (grouping === "kind") return <InboxKindIcon category={key} className="size-3.5" />;
    if (grouping === "bot") return <InboxSourceIcon source={key} bots={bots} />;
    const project = grouping === "project" ? places.project(key) : null;
    return project && <ProjectFavicon project={project} className="size-3.5" />;
  };
  const [first, ...more] = props.updates;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {first && search === "" && (
        <div className="shrink-0 border-b border-border/60 px-2 pb-1.5" onKeyDown={walkInboxLines}>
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
