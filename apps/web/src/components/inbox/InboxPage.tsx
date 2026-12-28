import { useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxLess,
  forkInboxUpdateId,
  forkInboxUpdatesPage,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  arrangeForkInbox,
  filterForkInbox,
  filterForkInboxRows,
  type ForkInboxFilter,
  toggleForkInboxFilter,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  type ForkInboxBriefingEntry,
  forkInboxBriefingHistory,
  forkInboxBriefingId,
  type ForkInboxStop,
  forkInboxStopsAround,
  isForkInboxBriefing,
  matchesForkInboxBriefing,
} from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  followForkInboxEntry,
  forkInboxTalkId,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxBriefingHas,
  forkInboxBriefingOf,
  forkInboxBriefingOpen,
} from "@t3tools/client-runtime/state/fork-inbox-requests";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { CheckIcon, ServerOffIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { environmentCatalog } from "../../connection/catalog";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useClientSettings } from "../../hooks/useSettings";
import { isEditableFocused } from "../../lib/editableFocus";
import { isMacPlatform } from "../../lib/utils";
import {
  inboxThreadRef,
  useForkInbox,
  useForkInboxHistory,
  useForkInboxItem,
  useForkPastReports,
  useInboxBots,
  useInboxPlaces,
} from "../../state/forkInbox";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { InboxFilePane, useInboxFilePanel } from "./InboxFilePane";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { ClosedDraft, ClosedItem, InboxItem, InboxReportLink, SettledDraft } from "./InboxItem";
import { InboxFoot } from "./InboxFoot";
import { InboxHistoryList } from "./InboxHistoryList";
import { filterInbox, InboxList } from "./InboxList";
import { InboxListPane } from "./InboxListPane";
import { InboxListTop } from "./InboxListTop";
import { InboxReaderBlank, InboxReaderColumn } from "./InboxReader";
import { InboxListBack, InboxPastReports, InboxReport, InboxReports } from "./InboxReports";
import { spendInboxClicks } from "./inboxClicks";
import { useInboxDelivery } from "./inboxDelivery";
import { inboxSession } from "./inboxSession";
import { UndoStatus } from "./InboxUndo";
import { InboxUpdates } from "./InboxUpdates";
import { useInboxActions } from "./useInboxActions";
import { useInboxEntryMenu } from "./useInboxEntryMenu";

const groupingSchema = Schema.Literals(["priority", "kind", "bot", "project", "none"]);
const sortSchema = Schema.Literals(["due", "newest", "oldest"]);
type Selection =
  | {
      readonly type: "entry";
      readonly entry: ForkInboxEntry;
      /** The report it was opened from, which comes back once it is closed. */
      readonly from?: ForkInboxBriefingEntry | undefined;
    }
  /** Null shows every update but the one already in the list. */
  | {
      readonly type: "updates";
      readonly only: string | null;
      readonly less: ForkInboxLess | null;
    }
  | { readonly type: "report"; readonly briefing: ForkInboxBriefingEntry }
  /** The last one was dealt with. What comes back waits in the list, still marked as new. */
  | { readonly type: "none" };
/** Whose past reports are shown, which one is open, and where Back leads. */
type PastReports = {
  readonly of: ForkInboxBriefingEntry;
  readonly open: ForkInboxBriefingEntry | null;
  readonly from: "queue" | "history";
};

/** ⌘Z takes back the last answer, and leaving the page sends the ones still waiting. */
export function useInboxUndoKeys() {
  useInboxDelivery();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window listeners for undo, tied to the shared submission buffer while mounted
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (!modifier || event.shiftKey || event.altKey || event.key.toLowerCase() !== "z") return;
      if (event.defaultPrevented || event.repeat || isEditableFocused(event.target)) return;
      if (inboxSession.undoLatest()) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      inboxSession.flush();
    };
  }, []);
}

function RetryMachine({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  return (
    <Button size="sm" onClick={() => void retryNow(environmentId)}>
      {gt`Try again`}
    </Button>
  );
}

/** Fork: one list of everything agents need the user for. */
export function InboxPage({ initial }: { initial?: string | undefined }) {
  const gt = useGT();
  const inbox = useForkInbox();
  const bots = useInboxBots();
  const places = useInboxPlaces();
  const actions = useInboxActions();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const narrow = useMediaQuery("(max-width: 899px)");
  const [view, setView] = useState<"queue" | "history">("queue");
  const [grouping, setGrouping] = useLocalStorage(
    "t3code:inbox:grouping",
    "priority",
    groupingSchema,
  );
  const [sort, setSort] = useLocalStorage("t3code:inbox:sort", "due", sortSchema);
  const [filters, setFilters] = useState<readonly ForkInboxFilter[]>([]);
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [past, setPast] = useState<ForkInboxHistoryEntry | null>(null);
  const [pastReports, setPastReports] = useState<PastReports | null>(null);
  const [opened, setOpened] = useState(initial);
  const returned = useAtomValue(inboxSession.stateAtom, (state) => state.returned);
  const [seenReturn, setSeenReturn] = useState(returned);
  useInboxUndoKeys();

  const all = [...inbox.open, ...inbox.bots, ...inbox.snoozed, ...inbox.waiting];
  const count = inbox.open.length;
  const words = search.trim();
  const shown = filterForkInbox(inbox, places, filters);
  /** Its requests in the order the list shows them. */
  const order = arrangeForkInbox(filterInbox(shown.open, bots, words), {
    group: grouping,
    sort,
    places,
    nowMs: inbox.nowMs,
  }).flatMap(({ entries }) => entries);
  const show = (entry: ForkInboxEntry | undefined, from?: ForkInboxBriefingEntry) => {
    setSelection(entry ? { type: "entry", entry, from } : null);
  };

  const showReport = (briefing: ForkInboxBriefingEntry) => {
    setSelection({ type: "report", briefing });
  };

  // A link from a thread names the entry to open, which may still be loading.
  const linked = opened === undefined ? undefined : all.find((e) => forkInboxEntryId(e) === opened);
  if (linked) {
    setOpened(undefined);
    show(linked);
  }
  // The most urgent one is open to begin with, where there is room beside the list.
  if (!selection && !narrow && opened === undefined && order[0]) show(order[0]);

  const chosen = selection?.type === "entry" ? selection.entry : null;
  const followed = chosen && followForkInboxEntry(all, forkInboxEntryId(chosen), chosen);
  const entry = followed?.entry ?? null;
  if (followed?.remember && followed.remember !== chosen)
    setSelection({ ...selection, type: "entry", entry: followed.remember });
  const detail = useForkInboxItem(view === "queue" ? entry : null);
  const shownItem = detail.data?.item;
  const settled =
    entry &&
    (shownItem?.type === "user_input_request" || shownItem?.type === "comma_draft") &&
    shownItem.forkSettledAs !== undefined
      ? entry
      : null;
  const pastDetail = useForkInboxItem(view === "history" ? past : null);

  /** The next one down opens, a request or a report, and after the last one what is above it. */
  const afterClosing = (closed: ForkInboxStop) => {
    spendInboxClicks();
    const from = selection?.type === "entry" ? selection.from : undefined;
    if (from) return showReport(from);
    if (narrow) return show(undefined);
    const listed = shown.briefings.filter((briefing) =>
      matchesForkInboxBriefing(briefing, bots.name(forkInboxBotKey(briefing)), words),
    );
    const { previous, next } = forkInboxStopsAround(order, listed, closed);
    const to = next ?? previous;
    if (!to) setSelection({ type: "none" });
    else if (isForkInboxBriefing(to)) showReport(to);
    else show(to);
  };
  const closeIfSelected = (closed: ForkInboxEntry) => {
    if (
      selection?.type === "entry" &&
      entry &&
      forkInboxEntryId(closed) === forkInboxEntryId(entry)
    ) {
      afterClosing(closed);
    }
  };
  const entryMenu = useInboxEntryMenu({ bots, actions, onClosed: closeIfSelected });
  const updates =
    selection?.type === "updates"
      ? forkInboxUpdatesPage(shown.updates, selection.only, selection.less)
      : null;
  if (updates?.rows.length === 0) show(narrow ? undefined : order[0]);

  const latestOf = (known: readonly ForkInboxBriefingEntry[], briefing: ForkInboxBriefingEntry) =>
    known.find((other) => forkInboxBriefingId(other) === forkInboxBriefingId(briefing));
  const selected = selection?.type === "report" ? selection.briefing : null;
  // One finished elsewhere, or followed by a newer issue, stays open to read.
  const unread = selected && latestOf(inbox.briefings, selected);
  const report = unread ?? selected;
  const pastRead = useForkPastReports(pastReports && pastReports.of);
  // The newest of the same report is open to begin with, where there is room beside the list.
  const pastReport =
    (pastReports?.open && (latestOf(pastRead.briefings, pastReports.open) ?? pastReports.open)) ??
    (pastReports && !narrow
      ? (pastRead.briefings.find((issue) => issue.report === pastReports.of.report) ??
        pastRead.briefings[0])
      : null) ??
    null;
  const reading = view === "history" ? pastReport : report;
  // What was undone is on screen again. A question answered in a report comes back in the report.
  if (returned !== seenReturn) {
    setSeenReturn(returned);
    const entry = returned && all.find((candidate) => forkInboxVersionId(candidate) === returned);
    const back = inbox.briefings.find((entry) => forkInboxBriefingId(entry) === returned);
    if (entry && !(reading && forkInboxBriefingHas(reading, entry))) show(entry);
    else if (back) showReport(back);
  }
  const showPastReports = (
    of: ForkInboxBriefingEntry,
    from: PastReports["from"],
    open: ForkInboxBriefingEntry | null = null,
  ) => {
    setPastReports({ of, open, from });
    setView("history");
  };
  const openRequest = (asked: ForkInboxEntry) => {
    const from = view === "queue" ? report : null;
    setView("queue");
    show(asked, from ?? undefined);
  };
  /** From a question to the report that names it, wherever that report is by now. */
  const reportLink = (item: typeof detail.data, of: Pick<ForkInboxEntry, "environmentId">) => {
    const named = forkInboxBriefingOf(item, of);
    if (!named) return undefined;
    const open = () => {
      if (!latestOf(inbox.briefings, named)) return showPastReports(named, view, named);
      setView("queue");
      showReport(named);
    };
    return <InboxReportLink report={named.report} onOpen={open} />;
  };
  const finishReport = (briefing: ForkInboxBriefingEntry) => {
    actions.finishBriefing(briefing);
    afterClosing(briefing);
  };

  const paneThread = view === "history" ? (pastReport ?? past) : (report ?? entry);
  const panelThread = useInboxFilePanel(paneThread ? [inboxThreadRef(paneThread)] : []);

  const { pending, unreached } = inbox.reach;
  const onBack = narrow ? () => show(undefined) : undefined;
  const unreachedNames = unreached.map(({ label }) => label).join(", ");
  const notice: ReactNode = (inbox.more > 0 || unreached.length > 0) && (
    <div className="flex shrink-0 flex-col gap-1 border-t px-4 py-2 text-xs text-muted-foreground">
      {inbox.more > 0 && <span>{gt`${{ count: inbox.more }} more are not shown.`}</span>}
      {unreached.length > 0 && (
        <span className="flex items-center gap-2">
          <ServerOffIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {gt`Could not reach ${{ machines: unreachedNames }}`}
          </span>
        </span>
      )}
    </div>
  );

  let pane: ReactNode = null;
  if (view === "history" && pastReports) {
    if (pastReport)
      pane = (
        <InboxReport
          key={forkInboxBriefingId(pastReport)}
          briefing={pastReport}
          openRequests={forkInboxBriefingOpen(pastReport, inbox.open)}
          onOpen={openRequest}
          bots={bots}
          nowMs={inbox.nowMs}
          actions={actions}
          onBack={narrow ? () => setPastReports({ ...pastReports, open: null }) : undefined}
        />
      );
  } else if (view === "history") {
    const item = pastDetail.data?.item;
    if (past && item?.type === "user_input_request")
      pane = (
        <ClosedItem
          entry={past}
          item={item}
          bots={bots}
          actions={actions}
          nowMs={inbox.nowMs}
          report={reportLink(pastDetail.data, past)}
          onBack={narrow ? () => setPast(null) : undefined}
        />
      );
    else if (past && item?.type === "comma_draft" && item.forkSettledAs)
      pane = (
        <SettledDraft
          entry={past}
          item={item}
          bots={bots}
          actions={actions}
          onBack={narrow ? () => setPast(null) : undefined}
        />
      );
    else if (past && item?.type === "comma_draft")
      pane = (
        <ClosedDraft
          entry={past}
          item={item}
          bots={bots}
          actions={actions}
          onBack={narrow ? () => setPast(null) : undefined}
        />
      );
  } else if (report)
    pane = (
      <InboxReport
        key={forkInboxBriefingId(report)}
        briefing={report}
        openRequests={forkInboxBriefingOpen(report, inbox.open)}
        onOpen={openRequest}
        bots={bots}
        nowMs={inbox.nowMs}
        actions={actions}
        onBack={onBack}
        onPast={() => showPastReports(report, "queue")}
        onDone={unread ? () => finishReport(report) : undefined}
      />
    );
  else if (updates)
    pane = (
      <InboxUpdates
        page={updates}
        onLess={(change) =>
          setSelection((current) =>
            current?.type === "updates" ? { ...current, less: change(current.less) } : current,
          )
        }
        bots={bots}
        actions={actions}
        onBack={onBack}
      />
    );
  else if (entry)
    pane = (
      <InboxItem
        key={forkInboxTalkId(entry)}
        entry={entry}
        detail={detail.data}
        bots={bots}
        nowMs={inbox.nowMs}
        actions={actions}
        onBack={onBack}
        onClosed={afterClosing}
        report={reportLink(detail.data, entry)}
        notice={
          followed?.replaced && (
            <p role="status" className="text-sm text-muted-foreground">
              {gt`${{ bot: bots.name(`${entry.environmentId}\n${entry.botId}`) }} changed this while it was open. This is the current version.`}
            </p>
          )
        }
      />
    );

  const state =
    pending && !unreached.length ? (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner size="xs" />
        {gt`Loading inbox…`}
      </p>
    ) : unreached.length > 0 ? (
      <>
        <h2 className="text-xl font-medium tracking-tight">{gt`Could not be reached`}</h2>
        <ul className="w-full max-w-104 divide-y rounded-2xl border bg-card shadow-xs">
          {unreached.map(({ environmentId, label, reachedAt }) => (
            <li key={environmentId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <ServerOffIcon aria-hidden className="size-4 shrink-0" />
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="truncate font-medium">{label}</span>
                {reachedAt !== undefined && (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {gt`Last reached ${{
                      time: formatDayAwareTimestamp(
                        new Date(reachedAt).toISOString(),
                        timestampFormat,
                      ),
                    }}`}
                  </span>
                )}
              </span>
              <RetryMachine environmentId={environmentId} />
            </li>
          ))}
        </ul>
      </>
    ) : (
      <>
        <CheckIcon aria-hidden className="size-6 text-success-foreground" />
        <h2 className="text-xl font-medium tracking-tight">
          {inbox.briefings.length > 0 || inbox.updates.length > 0 || inbox.bots.length > 0
            ? gt`No requests left`
            : gt`Inbox cleared`}
        </h2>
      </>
    );
  if (view === "queue" && pane === null && !narrow) {
    // Nothing open is left, and nothing is open to read.
    if (count === 0) pane = <InboxReaderBlank>{state}</InboxReaderBlank>;
    else if (order.length === 0 || selection?.type === "none")
      pane = (
        <InboxReaderBlank>
          <p className="text-sm text-muted-foreground">
            {order.length === 0 ? gt`No requests match` : gt`Choose a request from the list`}
          </p>
        </InboxReaderBlank>
      );
  }

  const listShown = !narrow || pane === null;
  return (
    <SidebarInset className="relative h-dvh min-h-0 flex-row overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 bg-background">
        {listShown && (
          <InboxListPane resizable={!narrow}>
            <InboxListTop
              alone={narrow}
              history={view === "history"}
              {...{ bots, places, filters, grouping, sort, search }}
              open={inbox.open}
              onToggle={(filter) => setFilters(toggleForkInboxFilter(filters, filter))}
              onClear={() => {
                setFilters([]);
                setGrouping("priority");
                setSort("due");
              }}
              onGrouping={setGrouping}
              onSort={setSort}
              onSearch={setSearch}
            />
            {view === "history" && pastReports ? (
              <InboxPastReports
                {...pastRead}
                bot={bots.name(forkInboxBotKey(pastReports.of))}
                nowMs={inbox.nowMs}
                selected={pastReport && forkInboxBriefingId(pastReport)}
                onSelect={(open) => setPastReports({ ...pastReports, open })}
                onBack={() => {
                  setPastReports(null);
                  setView(pastReports.from);
                }}
              />
            ) : view === "history" ? (
              <>
                <InboxListBack label={gt`History`} onBack={() => setView("queue")} />
                <InboxPast
                  selected={past && forkInboxEntryId(past)}
                  onSelect={setPast}
                  onReport={(briefing) => showPastReports(briefing, "history")}
                  onContextMenu={entryMenu.openThreadMenu}
                  keep={(rows) => filterForkInboxRows(rows, places, filters)}
                  {...{ bots, search, nowMs: inbox.nowMs }}
                />
              </>
            ) : narrow && all.length === 0 && inbox.updates.length === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-6">
                {state}
              </div>
            ) : (
              <InboxList
                inbox={shown}
                {...{ bots, places, filters, sort, grouping, settled }}
                search={words}
                selected={selection?.type === "entry" && entry ? forkInboxEntryId(entry) : null}
                onSelect={(chosenEntry) => show(chosenEntry)}
                updates={shown.updates}
                updatesOpen={selection?.type === "updates"}
                onUpdates={(update: ForkInboxUpdateEntry | null) => {
                  setSelection({
                    type: "updates",
                    only: update && forkInboxUpdateId(update),
                    less: null,
                  });
                }}
                onEntryContextMenu={entryMenu.openEntryMenu}
                onUpdateContextMenu={entryMenu.openThreadMenu}
              />
            )}
            {narrow && (
              <div className="shrink-0 px-4 py-2 empty:hidden">
                <UndoStatus reading={null} />
              </div>
            )}
            {notice}
            <InboxFoot
              inbox={shown}
              bots={bots}
              selected={selection?.type === "entry" && entry ? forkInboxEntryId(entry) : null}
              onSelect={(chosenEntry) => {
                setView("queue");
                show(chosenEntry);
              }}
              onWake={(sleeping) => void actions.wake(sleeping)}
              onTakeBack={(taken) => void actions.takeBack(taken)}
              onEntryContextMenu={entryMenu.openEntryMenu}
              reports={
                <InboxReports
                  briefings={shown.briefings}
                  requests={inbox.open}
                  bots={bots}
                  search={words}
                  selected={report && forkInboxBriefingId(report)}
                  onSelect={(briefing) => {
                    setView("queue");
                    showReport(briefing);
                  }}
                  onContextMenu={entryMenu.openThreadMenu}
                />
              }
              history={view === "history"}
              onHistory={() => {
                setView(view === "history" ? "queue" : "history");
                setPastReports(null);
              }}
            />
          </InboxListPane>
        )}
        {(pane !== null || !narrow) && (
          <InboxReaderColumn alone={narrow}>{pane ?? <InboxReaderBlank />}</InboxReaderColumn>
        )}
      </div>
      {panelThread && <InboxFilePane thread={panelThread} />}
    </SidebarInset>
  );
}

/** Mounted only while shown, so the history is read when someone looks at it. */
function InboxPast({
  onReport,
  keep,
  ...props
}: Omit<Parameters<typeof InboxHistoryList>[0], "rows" | "pending"> & {
  /** Opens a finished report, among the past ones of its bot. */
  onReport: (briefing: ForkInboxBriefingEntry) => void;
  /** Leaves what the filter lets through. */
  keep: (rows: readonly ForkInboxHistoryEntry[]) => readonly ForkInboxHistoryEntry[];
}) {
  const { rows, briefings, pending } = useForkInboxHistory();
  const reports = briefings.map(forkInboxBriefingHistory);
  return (
    <InboxHistoryList
      {...props}
      search={props.search.trim()}
      rows={keep([...rows, ...reports]).toSorted((a, b) => b.closedAt.localeCompare(a.closedAt))}
      pending={pending}
      onSelect={(row) => {
        const briefing = briefings[reports.indexOf(row)];
        if (briefing) onReport(briefing);
        else props.onSelect(row);
      }}
    />
  );
}
