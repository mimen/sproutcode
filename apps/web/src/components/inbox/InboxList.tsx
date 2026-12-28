import { useAtomValue } from "@effect/atom-react";
import {
  forkInboxReturned,
  forkInboxUnsent,
  forkInboxUpdateId,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import { forkInboxAgo } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  arrangeForkInbox,
  type ForkInboxFilter,
  type ForkInboxGroupBy,
  type ForkInboxPlaces,
  type ForkInboxSort,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  type BatchMemberRef,
  batchSelectAllState,
  clearBatchSelection,
  clearRecoveredBatchAskDraft,
  EMPTY_BATCH_ASK_DRAFT,
  EMPTY_BATCH_SELECTION,
  forkInboxBatchLines,
  type ForkInboxBatchSelection,
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxPullRequestLiveState,
  type ForkInboxRequestBatch,
  forkInboxTalkId,
  type ForkInboxUpdateBatch,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
  matchesForkInboxSearch,
  reconcileBatchSelection,
  requestBatchAskTargets,
  requestBatchMemberRefs,
  restoreBatchAskDraft,
  selectedBatchEntries,
  selectedBatchUpdates,
  toggleBatchItemSelection,
  toggleBatchSelectAll,
  updateBatchAskTargets,
  updateBatchMemberRefs,
  withClosedForkInboxEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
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
import { type KeyboardEvent, type MouseEvent, type ReactNode, useRef, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import type { useForkInbox, useInboxBots } from "../../state/forkInbox";
import { formatShortTimestamp } from "../../timestampFormat";
import { Spinner } from "../ui/spinner";
import {
  type InboxBatchAskDraft,
  InboxBatchBar,
  InboxBatchEntryRow,
  InboxBatchHeader,
  InboxBatchUpdateRow,
} from "./InboxBatch";
import { inboxSession } from "./inboxSession";
import { InboxNews } from "./InboxTalk";
import { InboxDue, InboxKindIcon, InboxQuick, InboxWaiting, useInboxKinds } from "./InboxFacts";
import { InboxLines } from "./InboxLines";
import { InboxSource, InboxSourceIcon } from "./InboxSource";
import type { InboxActions } from "./useInboxActions";
import { useInboxBatchPullRequests } from "./useInboxBatchPullRequests";

type Bots = ReturnType<typeof useInboxBots>;
type Line = ForkInboxStreamLine<ForkInboxEntry>;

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
  /** News asks nothing, so it is not as strong as a request. */
  quiet?: boolean;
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
          <span
            dir="auto"
            className={cn(
              "line-clamp-2 min-w-0 flex-1 wrap-anywhere",
              !props.quiet && "font-medium",
            )}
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

/** An update: whose it is, what happened, and when. */
export function InboxUpdateLine(props: {
  update: ForkInboxUpdateEntry;
  bots: Bots;
  nowMs: number;
  selected: boolean;
  closed?: boolean | undefined;
  /** Under the request it belongs to. */
  beside?: boolean | undefined;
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
      icon={<InboxSourceIcon source={forkInboxBotKey(update)} bots={props.bots} />}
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
      source={update.talk?.news && !props.closed ? <InboxNews news={update.talk.news} /> : null}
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
  selected: string | null;
  /** The item on screen, when its bot settled it there. */
  settled: ForkInboxEntry | null;
  onSelect: (entry: ForkInboxEntry) => void;
  /** Where each update goes, for what the filter and the search leave. */
  placed: ForkInboxPlaced;
  onUpdate: (update: ForkInboxUpdateEntry) => void;
  actions?: InboxActions | undefined;
  /** Optional live PR override for deterministic browser tests. */
  prLiveOverride?: ReadonlyMap<string, ForkInboxPullRequestLiveState> | undefined;
  onEntryContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  onUpdateContextMenu?:
    | ((update: ForkInboxUpdateEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
}) {
  const { inbox, bots, places, search, grouping, sort, actions } = props;
  const { nowMs } = inbox;
  const gt = useGT();
  const kinds = useInboxKinds();
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [expandedBatches, setExpandedBatches] = useState<ReadonlySet<string>>(new Set());
  const [batchSelection, setBatchSelection] =
    useState<ForkInboxBatchSelection>(EMPTY_BATCH_SELECTION);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [askDrafts, setAskDrafts] = useState<Readonly<Record<string, InboxBatchAskDraft>>>({});
  const recoverySeqRef = useRef(0);
  const [resting, setResting] = useState(false);
  const [held, setHeld] = useState<{ readonly view: string; readonly lines: readonly Line[] }>({
    view: "",
    lines: [],
  });

  // Clear batch selection whenever filters, grouping, sort, or search change so actions never fire on hidden cards.
  const scopeKey = JSON.stringify([grouping, sort, props.filters, search]);
  const [lastScopeKey, setLastScopeKey] = useState(scopeKey);
  let effectiveSelection = batchSelection;
  if (lastScopeKey !== scopeKey) {
    setLastScopeKey(scopeKey);
    effectiveSelection = EMPTY_BATCH_SELECTION;
    if (batchSelection !== EMPTY_BATCH_SELECTION) setBatchSelection(EMPTY_BATCH_SELECTION);
    if (activeBatchId !== null) setActiveBatchId(null);
  }

  const { settled } = props;
  const visible = filterInbox(
    settled ? withClosedForkInboxEntry(inbox.open, settled, nowMs) : inbox.open,
    bots,
    search,
  );
  const requests = forkInboxBatchLines(
    arrangeForkInbox(visible, { group: grouping, sort, places, nowMs }),
    {
      nowMs,
      closed: settled ? forkInboxEntryId(settled) : undefined,
      unfolded,
      expandedBatches,
      // A fold keeps one bot from filling a mixed list. It must not hide what the user asked to
      // see, break an order by age, or fold a bot under its own heading.
      fold: search === "" && props.filters.length === 0 && grouping !== "bot" && sort === "due",
    },
  );
  const { placed } = props;
  const fresh = forkInboxStream(requests, placed, {
    byDue: grouping === "priority",
    expandedBatches,
  });

  // Reconcile frozen (entryId, versionId) selections against visible batches:
  // new arrivals stay unchecked, changed cards drop out and require reselection.
  const visibleBatchMap = new Map<
    string,
    ForkInboxRequestBatch<ForkInboxEntry> | ForkInboxUpdateBatch
  >();
  const visibleBatchMembers = new Map<string, readonly BatchMemberRef[]>();
  const expandedPrEntries: ForkInboxEntry[] = [];
  for (const line of fresh) {
    if (line.type === "batch-header") {
      visibleBatchMap.set(line.batch.id, line.batch);
      visibleBatchMembers.set(line.batch.id, requestBatchMemberRefs(line.batch.entries));
      if (line.open && line.batch.kind === "pr") expandedPrEntries.push(...line.batch.entries);
    } else if (line.type === "update-batch-header") {
      visibleBatchMap.set(line.batch.id, line.batch);
      visibleBatchMembers.set(line.batch.id, updateBatchMemberRefs(line.batch.updates));
    }
  }
  const reconciledSelection = reconcileBatchSelection(effectiveSelection, visibleBatchMembers);
  if (reconciledSelection !== effectiveSelection) {
    setBatchSelection(reconciledSelection);
  }

  const { liveByEntryId, revalidatePullRequest } = useInboxBatchPullRequests(
    expandedPrEntries,
    props.prLiveOverride,
  );

  // A view the user just changed is drawn at once; anything else waits for the pointer to leave.
  const view = JSON.stringify([
    grouping,
    sort,
    props.filters,
    search,
    [...unfolded],
    [...expandedBatches],
  ]);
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
    if (grouping === "kind") return kinds(key).many;
    if (grouping === "bot") return bots.name(key);
    if (grouping === "project") return places.label({ level: "project", key });
    return key === "today" ? gt`Today` : key === "week" ? gt`This week` : gt`Whenever`;
  };
  const groupIcon = (key: string) => {
    if (key === FORK_GOOD_TO_KNOW) return null;
    if (grouping === "kind") return <InboxKindIcon category={key} className="size-3.5" />;
    if (grouping === "bot") return <InboxSourceIcon source={key} bots={bots} />;
    const project = grouping === "project" ? places.project(key) : null;
    return project && <ProjectFavicon project={project} className="size-3.5" />;
  };

  const toggleBatchOpen = (batchId: string) => {
    const collapsing = expandedBatches.has(batchId);
    setExpandedBatches((open) => {
      const next = new Set(open);
      if (!next.delete(batchId)) next.add(batchId);
      return next;
    });
    if (collapsing) {
      setBatchSelection((current) => clearBatchSelection(current, batchId));
      setActiveBatchId((current) => (current === batchId ? null : current));
    }
  };

  const onCheckItem = (batchId: string, itemId: string, versionId: string) => {
    const singleGroupBase = reconciledSelection[batchId]
      ? { [batchId]: reconciledSelection[batchId] }
      : {};
    const next = toggleBatchItemSelection(singleGroupBase, batchId, itemId, versionId);
    setBatchSelection(next);
    setActiveBatchId(next[batchId] ? batchId : null);
  };

  const onToggleAll = (batchId: string, members: readonly BatchMemberRef[]) => {
    const singleGroupBase = reconciledSelection[batchId]
      ? { [batchId]: reconciledSelection[batchId] }
      : {};
    const next = toggleBatchSelectAll(singleGroupBase, batchId, members);
    setBatchSelection(next);
    setActiveBatchId(next[batchId] ? batchId : null);
  };

  const barBatchId =
    activeBatchId && reconciledSelection[activeBatchId] && expandedBatches.has(activeBatchId)
      ? activeBatchId
      : null;
  const barBatch = barBatchId ? (visibleBatchMap.get(barBatchId) ?? null) : null;
  const barSelectedEntries =
    barBatch && barBatch.kind !== "updates"
      ? selectedBatchEntries(reconciledSelection, barBatch)
      : [];
  const barSelectedUpdates =
    barBatch && barBatch.kind === "updates"
      ? selectedBatchUpdates(reconciledSelection, barBatch)
      : [];

  const captureUndo = (batchId: string, restoreAsk?: InboxBatchAskDraft) => {
    const picked = reconciledSelection[batchId];
    const recoveryId = restoreAsk ? `${batchId}:${++recoverySeqRef.current}` : undefined;
    setBatchSelection((current) => clearBatchSelection(current, batchId));
    setActiveBatchId((current) => (current === batchId ? null : current));
    if (restoreAsk) {
      setAskDrafts((current) => ({ ...current, [batchId]: EMPTY_BATCH_ASK_DRAFT }));
    }
    return {
      onUndo: () => {
        setExpandedBatches((open) => new Set([...open, batchId]));
        if (picked) {
          setBatchSelection({ [batchId]: picked });
          setActiveBatchId(batchId);
        }
        if (restoreAsk) {
          setAskDrafts((current) => ({
            ...current,
            [batchId]: restoreBatchAskDraft(current[batchId], restoreAsk),
          }));
        }
      },
      onFailed:
        restoreAsk && recoveryId
          ? () => {
              setAskDrafts((current) => ({
                ...current,
                [batchId]: restoreBatchAskDraft(current[batchId], restoreAsk, recoveryId),
              }));
            }
          : undefined,
      onRecovered:
        restoreAsk && recoveryId
          ? () => {
              setAskDrafts((current) => ({
                ...current,
                [batchId]: clearRecoveredBatchAskDraft(
                  current[batchId],
                  recoveryId,
                  restoreAsk.text,
                ),
              }));
            }
          : undefined,
    };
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
        <InboxLines
          lines={lines}
          selected={props.selected}
          extra={[reconciledSelection, liveByEntryId, expandedBatches]}
          typeOf={(line) => line.type}
        >
          {(line) =>
            line.type === "group" ? (
              <InboxHeading
                label={groupLabel(line.key)}
                count={line.count}
                nested={line.depth === 1}
                icon={groupIcon(line.key)}
              />
            ) : line.type === "batch-header" ? (
              (() => {
                const members = requestBatchMemberRefs(line.batch.entries);
                const selectAll = batchSelectAllState(reconciledSelection, line.batch.id, members);
                return (
                  <InboxBatchHeader
                    batch={line.batch}
                    bots={bots}
                    open={line.open}
                    selectAllState={selectAll.state}
                    selectedCount={selectAll.selectedCount}
                    onToggleOpen={() => toggleBatchOpen(line.batch.id)}
                    onToggleSelectAll={() => onToggleAll(line.batch.id, members)}
                  />
                );
              })()
            ) : line.type === "batch-entry" ? (
              <InboxBatchEntryRow
                entry={line.entry}
                batchKind={line.batchKind}
                bots={bots}
                checked={
                  reconciledSelection[line.batchId]?.[forkInboxEntryId(line.entry)] ===
                  forkInboxVersionId(line.entry)
                }
                selected={line.id === props.selected}
                closed={line.closed}
                prLive={liveByEntryId.get(forkInboxEntryId(line.entry))}
                onToggleCheck={() =>
                  onCheckItem(
                    line.batchId,
                    forkInboxEntryId(line.entry),
                    forkInboxVersionId(line.entry),
                  )
                }
                onSelect={props.onSelect}
                onContextMenu={props.onEntryContextMenu}
              />
            ) : line.type === "update-batch-header" ? (
              (() => {
                const members = updateBatchMemberRefs(line.batch.updates);
                const selectAll = batchSelectAllState(reconciledSelection, line.batch.id, members);
                return (
                  <InboxBatchHeader
                    batch={line.batch}
                    bots={bots}
                    open={line.open}
                    selectAllState={selectAll.state}
                    selectedCount={selectAll.selectedCount}
                    onToggleOpen={() => toggleBatchOpen(line.batch.id)}
                    onToggleSelectAll={() => onToggleAll(line.batch.id, members)}
                  />
                );
              })()
            ) : line.type === "update-batch-entry" ? (
              <InboxBatchUpdateRow
                update={line.update}
                bots={bots}
                checked={
                  reconciledSelection[line.batchId]?.[forkInboxUpdateTalkId(line.update)] ===
                  forkInboxUpdateId(line.update)
                }
                selected={line.id === props.selected}
                closed={line.closed}
                onToggleCheck={() =>
                  onCheckItem(
                    line.batchId,
                    forkInboxUpdateTalkId(line.update),
                    forkInboxUpdateId(line.update),
                  )
                }
                onSelect={props.onUpdate}
                onContextMenu={props.onUpdateContextMenu}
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
                onSelect={props.onUpdate}
                onContextMenu={props.onUpdateContextMenu}
              />
            ) : line.type === "entry" ? (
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
            ) : null
          }
        </InboxLines>
      </div>
      {barBatch && (
        <InboxBatchBar
          batch={barBatch}
          selectedEntries={barSelectedEntries}
          selectedUpdates={barSelectedUpdates}
          bots={bots}
          nowMs={nowMs}
          prLiveByEntryId={liveByEntryId}
          askDraft={askDrafts[barBatch.id] ?? EMPTY_BATCH_ASK_DRAFT}
          onAskDraftChange={(draft) =>
            setAskDrafts((current) => ({ ...current, [barBatch.id]: draft }))
          }
          onClear={() => {
            setBatchSelection((current) => clearBatchSelection(current, barBatch.id));
            setActiveBatchId((current) => (current === barBatch.id ? null : current));
          }}
          onAnswer={(optionLabel) => {
            if (!actions) return;
            const { onUndo } = captureUndo(barBatch.id);
            actions.batchAnswer({
              entries: barSelectedEntries,
              optionLabel,
              summary: gt`${{ count: String(barSelectedEntries.length) }} · ${{ option: optionLabel }}`,
              formatPartial: (ok, fail) =>
                gt`${{ ok: String(ok) }} done, ${{ fail: String(fail) }} failed`,
              onUndo,
            });
          }}
          onShipPullRequests={(shipLabel) => {
            if (!actions) return;
            const { onUndo } = captureUndo(barBatch.id);
            actions.batchShipPullRequests({
              entries: barSelectedEntries,
              shipLabel,
              summary: gt`Shipping ${{ count: String(barSelectedEntries.length) }} PRs`,
              formatPartial: (ok, fail) =>
                gt`${{ ok: String(ok) }} shipped, ${{ fail: String(fail) }} failed`,
              revalidatePullRequest,
              onUndo,
            });
          }}
          onSnooze={(snoozedUntil) => {
            if (!actions) return;
            const { onUndo } = captureUndo(barBatch.id);
            actions.batchSnooze({
              entries: barSelectedEntries,
              snoozedUntil,
              summary: gt`${{ count: String(barSelectedEntries.length) }} snoozed`,
              formatPartial: (ok, fail) =>
                gt`${{ ok: String(ok) }} snoozed, ${{ fail: String(fail) }} failed`,
              onUndo,
            });
          }}
          onDismiss={() => {
            if (!actions) return;
            const { onUndo } = captureUndo(barBatch.id);
            actions.batchDismiss({
              entries: barSelectedEntries,
              summary: gt`${{ count: String(barSelectedEntries.length) }} dismissed`,
              formatPartial: (ok, fail) =>
                gt`${{ ok: String(ok) }} dismissed, ${{ fail: String(fail) }} failed`,
              onUndo,
            });
          }}
          onMarkUpdatesRead={() => {
            if (!actions) return;
            const { onUndo } = captureUndo(barBatch.id);
            actions.batchAcknowledgeUpdates({
              updates: barSelectedUpdates,
              summary: gt`${{ count: String(barSelectedUpdates.length) }} read`,
              formatPartial: (ok, fail) =>
                gt`${{ ok: String(ok) }} read, ${{ fail: String(fail) }} failed`,
              onUndo,
            });
          }}
          onUpdatesLess={() => {
            if (!actions) return;
            const { onUndo } = captureUndo(barBatch.id);
            actions.batchRateUpdatesLess({
              updates: barSelectedUpdates,
              summary: gt`${{ count: String(barSelectedUpdates.length) }} less like this`,
              formatPartial: (ok, fail) =>
                gt`${{ ok: String(ok) }} updated, ${{ fail: String(fail) }} failed`,
              onUndo,
            });
          }}
          onAskSubmit={(text) => {
            if (!actions) return;
            const priorDraft = askDrafts[barBatch.id] ?? EMPTY_BATCH_ASK_DRAFT;
            const { onUndo, onFailed, onRecovered } = captureUndo(barBatch.id, {
              ...priorDraft,
              open: true,
              text,
            });
            const targets =
              barBatch.kind === "updates"
                ? updateBatchAskTargets(barSelectedUpdates)
                : requestBatchAskTargets(barSelectedEntries);
            actions.batchAsk({
              targets,
              text,
              replaceKey: `ask:${barBatch.id}`,
              summary: gt`Sending to ${{ count: String(targets.length) }}`,
              formatPartial: (ok, fail) =>
                gt`${{ ok: String(ok) }} sent, ${{ fail: String(fail) }} failed`,
              onUndo,
              onFailed,
              onRecovered,
            });
          }}
        />
      )}
    </div>
  );
}

const sameLines = (left: readonly Line[], right: readonly Line[]) =>
  left.length === right.length &&
  left.every((line, index) => {
    const other = right[index]!;
    if (line.id !== other.id || line.type !== other.type) return false;
    if (line.type === "entry" || line.type === "batch-entry") {
      const o = other as typeof line;
      return line.entry === o.entry && line.closed === o.closed;
    }
    if (line.type === "update") {
      const o = other as typeof line;
      return line.update === o.update && line.beside === o.beside && line.closed === o.closed;
    }
    if (line.type === "update-batch-entry") {
      const o = other as typeof line;
      return line.update === o.update && line.closed === o.closed;
    }
    if (
      line.type === "group" ||
      line.type === "fold" ||
      line.type === "batch-header" ||
      line.type === "update-batch-header"
    ) {
      const o = other as typeof line;
      return (
        line.count === o.count && ("open" in line ? line.open === (o as typeof line).open : true)
      );
    }
    return true;
  });
