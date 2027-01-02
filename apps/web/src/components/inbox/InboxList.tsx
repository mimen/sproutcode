import { useAtomValue } from "@effect/atom-react";
import {
  forkInboxReturned,
  forkInboxUnsent,
  forkInboxUpdateId,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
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
  forkInboxLines,
  type ForkInboxUpdateEntry,
  matchesForkInboxSearch,
  withClosedForkInboxEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxMessageGroupLabel } from "@t3tools/client-runtime/state/fork-inbox-messages";
import { forkInboxBriefingDate } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  FORK_GOOD_TO_KNOW,
  forkInboxStream,
  type ForkInboxStreamLine,
  holdForkInboxStream,
} from "@t3tools/client-runtime/state/fork-inbox-stream";
import {
  type ForkInboxPlaced,
  forkInboxUpdateTalkId,
} from "@t3tools/client-runtime/state/fork-inbox-updates";
import { useGT, useLocale, useMessages } from "gt-react";
import { ChevronDownIcon, CircleCheckIcon } from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  use,
  useState,
} from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import type { useForkInbox, useInboxBots } from "../../state/forkInbox";
import { formatShortTimestamp } from "../../timestampFormat";
import { Spinner } from "../ui/spinner";
import { inboxSession } from "./inboxSession";
import { InboxNews } from "./InboxTalk";
import { InboxDue, InboxKindIcon, InboxQuick, InboxWaiting, useInboxKinds } from "./InboxFacts";
import { InboxPlaceIcon } from "./InboxPlaceIcon";
import { InboxLines } from "./InboxLines";
import { InboxRowContent, InboxRowLogo, useInboxRowView } from "./InboxRowContent";
import { InboxSource, InboxSourceIcon } from "./InboxSource";

type Bots = ReturnType<typeof useInboxBots>;
type Line = ForkInboxStreamLine<ForkInboxEntry>;

const LINE = "flex w-full items-start gap-2.5 rounded-lg px-2.5 text-start";
const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40";

/** Around a list whose rows are all of one kind, which its heading shows. They go without an icon. */
export const InboxOneKind = createContext(false);
/** Around a list with a column for the logos of services. */
export const InboxLogos = createContext(false);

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
  /** News asks nothing, so it is not as strong as a request. */
  quiet?: boolean;
  end?: ReactNode;
  below?: ReactNode;
  /** The two lines of a request, in place of its title and what is around that. */
  children?: ReactNode;
  /** In the room of the icon, also where the lines have none. */
  mark?: ReactNode;
  onClick: () => void;
  onContextMenu?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
}) {
  const oneKind = use(InboxOneKind);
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
        props.children ? "mb-0.5 h-14 py-2 text-sm" : "py-1.5 text-sm",
        props.selected
          ? "bg-primary/8 ring-1 ring-primary/15 ring-inset dark:bg-primary/20 dark:ring-primary/40"
          : "hover:bg-accent/50",
        props.closed && "opacity-60",
      )}
    >
      {(!oneKind || props.mark !== undefined) && (
        <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground">
          {props.mark ?? props.icon}
        </span>
      )}
      {props.children ?? <LineText {...props} />}
    </button>
  );
}

function LineText(
  props: Pick<
    Parameters<typeof InboxLine>[0],
    "title" | "quiet" | "end" | "takeaway" | "source" | "below"
  >,
) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex items-start gap-2">
        <span
          dir="auto"
          className={cn("line-clamp-2 min-w-0 flex-1 wrap-anywhere", !props.quiet && "font-medium")}
        >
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
  );
}

/** What matters most of an open request: that it did not go out, or that its bot has it. */
function useInboxEntryState(entry: ForkInboxEntry, working?: boolean) {
  const gt = useGT();
  const returned = useAtomValue(inboxSession.stateAtom, (state) => forkInboxReturned(state, entry));
  return returned ? (
    <span className="text-destructive-foreground">
      {returned === "unsent" ? gt`Not sent` : gt`Not confirmed`}
    </span>
  ) : working || entry.talk?.waitingSince ? (
    <Spinner size="sm" tone="muted" />
  ) : entry.talk?.news ? (
    <InboxNews news={entry.talk.news} />
  ) : null;
}
const InboxEntryDue = ({ entry, nowMs }: { entry: ForkInboxEntry; nowMs: number }) =>
  entry.due ? (
    <InboxDue due={entry.due} nowMs={nowMs} />
  ) : entry.waiting ? (
    <InboxWaiting waiting={entry.waiting} />
  ) : null;

/** The same, or else when it is due. */
export function InboxEntryState(props: { entry: ForkInboxEntry; nowMs: number }) {
  return useInboxEntryState(props.entry) ?? <InboxEntryDue {...props} />;
}

export function InboxEntryLine(props: {
  entry: ForkInboxEntry;
  bots: Bots;
  nowMs: number;
  selected: boolean;
  closed?: boolean | undefined;
  /** Its bot has it, or is about to. */
  working?: boolean;
  onSelect: (entry: ForkInboxEntry) => void;
  onContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
}) {
  const { entry, nowMs } = props;
  const view = useInboxRowView(entry, { own: use(InboxOneKind), logos: use(InboxLogos), nowMs });
  const state = useInboxEntryState(entry, props.working);
  const hasDue = !props.closed && (entry.due !== undefined || entry.waiting !== undefined);
  return (
    <InboxLine
      icon={<InboxKindIcon of={entry} />}
      mark={view.logo === undefined ? undefined : <InboxRowLogo logo={view.logo} />}
      title={view.title}
      selected={props.selected}
      closed={props.closed === true}
      onClick={() => props.onSelect(entry)}
      onContextMenu={
        props.closed || !props.onContextMenu
          ? undefined
          : (event) => props.onContextMenu!(entry, event)
      }
    >
      <InboxRowContent
        entry={entry}
        view={view}
        source={props.bots.name(forkInboxBotKey(entry))}
        state={
          props.closed ? <CircleCheckIcon className="size-3.5 text-success-foreground" /> : state
        }
        due={hasDue ? <InboxEntryDue entry={entry} nowMs={nowMs} /> : null}
        quick={entry.quick && !props.closed ? <InboxQuick /> : null}
      />
    </InboxLine>
  );
}

/** An update: what happened, when, and whose it is, unless what stands over it says so. */
export function InboxUpdateLine(props: {
  update: ForkInboxUpdateEntry;
  bots: Bots;
  nowMs: number;
  selected: boolean;
  closed?: boolean | undefined;
  /** Under the request it belongs to. */
  beside?: boolean | undefined;
  /** Its heading names the source already. */
  aged?: boolean;
  /** Its bot has it, or is about to. */
  working?: boolean;
  onSelect: (update: ForkInboxUpdateEntry) => void;
  onContextMenu?:
    | ((update: ForkInboxUpdateEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
}) {
  const { update, nowMs } = props;
  const gt = useGT();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const unsent = useAtomValue(
    inboxSession.stateAtom,
    (state) =>
      state.errors.has(forkInboxUpdateId(update)) ||
      forkInboxUnsent(state).has(forkInboxUpdateTalkId(update)),
  );
  const isToday = new Date(update.at).toDateString() === new Date(nowMs).toDateString();
  const line = (
    <InboxLine
      quiet={!update.talk?.news}
      icon={<InboxPlaceIcon place="updates" className="size-4" />}
      title={update.text}
      selected={props.selected}
      closed={props.closed === true}
      end={
        props.closed ? (
          <CircleCheckIcon className="size-3.5 text-success-foreground" />
        ) : unsent ? (
          <span className="text-destructive-foreground">{gt`Not sent`}</span>
        ) : props.working ? (
          <Spinner size="sm" tone="muted" />
        ) : (
          <time dateTime={update.at} className="text-muted-foreground tabular-nums">
            {isToday
              ? formatShortTimestamp(update.at, timestampFormat)
              : forkInboxBriefingDate(update.at, { nowMs, locale })}
          </time>
        )
      }
      source={
        props.aged || props.beside ? null : (
          <InboxSource source={forkInboxBotKey(update)} bots={props.bots} />
        )
      }
      below={update.talk?.news && !props.closed ? <InboxNews news={update.talk.news} /> : null}
      onClick={() => props.onSelect(update)}
      onContextMenu={
        props.closed || !props.onContextMenu
          ? undefined
          : (event) => props.onContextMenu!(update, event)
      }
    />
  );
  if (!props.beside) return line;
  return (
    <div className="relative ps-6.5">
      <span
        aria-hidden
        className="absolute start-[1.0625rem] -top-1.5 h-5.5 w-3 rounded-es-md border-s border-b border-foreground/20"
      />
      {line}
    </div>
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
  const oneKind = use(InboxOneKind);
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
      {!oneKind && <span className="w-4 shrink-0" />}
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

/** The updates a search leaves, by headline or bot. */
export const searchInboxUpdates = (
  updates: readonly ForkInboxUpdateEntry[],
  bots: Bots,
  search: string,
) => {
  const words = search.toLowerCase();
  return words === ""
    ? updates
    : updates.filter((update) =>
        `${update.text}\n${bots.name(forkInboxBotKey(update))}`.toLowerCase().includes(words),
      );
};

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
  /** It holds every kind of request, and not those of one place. */
  mixed: boolean;
  selected: string | null;
  /** The item on screen, when its bot settled it there. */
  settled: ForkInboxEntry | null;
  onSelect: (entry: ForkInboxEntry) => void;
  /** Where each update goes, for what the filter and the search leave. */
  placed: ForkInboxPlaced;
  onUpdate: (update: ForkInboxUpdateEntry) => void;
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
  const m = useMessages();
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
  const requests = forkInboxLines(
    arrangeForkInbox(visible, { group: grouping, sort, places, nowMs }),
    {
      nowMs,
      closed: settled ? forkInboxEntryId(settled) : undefined,
      unfolded,
      // A fold keeps one bot from filling a mixed list. It must not hide what the user asked to
      // see, break an order by age, or fold a bot under its own heading.
      fold:
        props.mixed &&
        search === "" &&
        props.filters.length === 0 &&
        grouping !== "bot" &&
        sort === "due",
    },
  );
  const { placed } = props;
  const fresh = forkInboxStream(requests, placed, { group: grouping });
  // A view the user just changed is drawn at once; anything else waits for the pointer to leave.
  const view = JSON.stringify([grouping, sort, props.filters, search, [...unfolded]]);
  const holds = resting && held.view === view;
  const lines = holds
    ? holdForkInboxStream(held.lines, inbox.open, [
        ...placed.goodToKnow,
        // Read, it only moves on to the quiet ones. That is not the same as dealt with.
        ...placed.quiet.filter(({ lowered }) => !lowered),
        ...[...placed.today, ...placed.later].flatMap(({ updates }) => updates),
      ])
    : fresh;
  if (!holds && (held.view !== view || !sameLines(held.lines, fresh)))
    setHeld({ view, lines: fresh });

  const groupLabel = (key: string) => {
    if (key === FORK_GOOD_TO_KNOW) return gt`Good to know`;
    if (grouping === "kind") return kinds(key);
    if (grouping === "bot") return bots.name(key);
    if (grouping === "project") return places.label({ level: "project", key });
    if (grouping === "turn" || grouping === "topic")
      return forkInboxMessageGroupLabel(key, grouping, m);
    return key === "today" ? gt`Today` : key === "week" ? gt`This week` : gt`Whenever`;
  };
  const groupIcon = (key: string) => {
    if (key === FORK_GOOD_TO_KNOW) return null;
    if (grouping === "kind") return <InboxKindIcon of={{ category: key }} className="size-3.5" />;
    if (grouping === "bot") return <InboxSourceIcon source={key} bots={bots} />;
    const project = grouping === "project" ? places.project(key) : null;
    return project && <ProjectFavicon project={project} className="size-3.5" />;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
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
            ) : line.type === "update" ? (
              <InboxUpdateLine
                update={line.update}
                bots={bots}
                nowMs={nowMs}
                selected={line.id === props.selected}
                closed={line.closed}
                beside={line.beside}
                aged={grouping === "bot"}
                onSelect={props.onUpdate}
                onContextMenu={props.onUpdateContextMenu}
              />
            ) : (
              <InboxEntryLine
                entry={line.entry}
                bots={bots}
                nowMs={nowMs}
                selected={line.id === props.selected}
                closed={line.closed}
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
      (line.type !== "update" ||
        (line.update === (other as typeof line).update &&
          line.beside === (other as typeof line).beside &&
          line.closed === (other as typeof line).closed)) &&
      (line.type === "entry" ||
        line.type === "update" ||
        line.count === (other as typeof line).count)
    );
  });
