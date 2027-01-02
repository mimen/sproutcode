import { useAtomValue } from "@effect/atom-react";
import {
  forkInboxAllEntries,
  forkInboxHeld,
  forkInboxUpdateId,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  type ForkInboxGroupBy,
  arrangeForkInbox,
  filterForkInbox,
  filterForkInboxRows,
  type ForkInboxFilter,
  toggleForkInboxFilter,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  forkInboxAt,
  type ForkInboxPlace,
  forkInboxPlaceCount,
  forkInboxPlaceLabels,
  isForkInboxEmpty,
  isInForkInboxPlace,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import { isForkInboxMessagePlace } from "@t3tools/client-runtime/state/fork-inbox-messages";
import {
  type ForkInboxBriefingEntry,
  forkInboxBriefingHistory,
  forkInboxBriefingId,
  matchesForkInboxBriefing,
} from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  forkInboxLines,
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
import { forkInboxStream } from "@t3tools/client-runtime/state/fork-inbox-stream";
import {
  forkInboxUpdateTalkId,
  holdForkUpdateNews,
  placeForkInbox,
} from "@t3tools/client-runtime/state/fork-inbox-updates";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { CheckIcon, ServerOffIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { environmentCatalog } from "../../connection/catalog";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useClientSettings } from "../../hooks/useSettings";
import { useStableCallback } from "../../hooks/useStableCallback";
import { isEditableFocused } from "../../lib/editableFocus";
import { isMacPlatform } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import {
  inboxThreadRef,
  useForkInbox,
  useForkInboxHistory,
  useForkInboxItem,
  useForkPastReports,
  useInboxBots,
  useInboxPlaces,
} from "../../state/forkInbox";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { InboxFilePane, useInboxFilePanel } from "./InboxFilePane";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { ClosedDraft, ClosedItem, InboxItem, InboxReportLink, SettledDraft } from "./InboxItem";
import { InboxFoot } from "./InboxFoot";
import { InboxHistoryList } from "./InboxHistoryList";
import { filterInbox, InboxList, searchInboxUpdates } from "./InboxList";
import { InboxColumns } from "./InboxColumns";
import { useInboxLastMessages } from "./useInboxLastMessages";
import { InboxListPane } from "./InboxListPane";
import { InboxListTop } from "./InboxListTop";
import { InboxReaderBlank, InboxReaderColumn } from "./InboxReader";
import { InboxListBack, InboxPastReports, InboxReport, InboxReports } from "./InboxReports";
import { spendInboxClicks } from "./inboxClicks";
import { useInboxDelivery } from "./inboxDelivery";
import { inboxSession } from "./inboxSession";
import { inboxCommandOf, spendInboxKey } from "./inboxShortcuts";
import { UndoStatus } from "./InboxUndo";
import { InboxUpdate } from "./InboxUpdate";
import { setInboxUpdateDone, undoInbox } from "./inboxUpdateDone";
import { useInboxSelectionEnd } from "./InboxSelect";
import { useInboxActions } from "./useInboxActions";
import { ForkShowInThread } from "./ForkShowInThread";
import { useInboxEntryMenu } from "./useInboxEntryMenu";

const groupingSchema = Schema.Literals(["priority", "kind", "bot", "project", "none"]);
const messageGroupingSchema = Schema.Literals(["list", "turn", "topic"]);
const viewSchema = Schema.Literals(["list", "columns"]);
const sortSchema = Schema.Literals(["due", "newest", "oldest"]);
const NOTHING: ReadonlySet<string> = new Set();
type Selection =
  | {
      readonly type: "entry";
      readonly entry: ForkInboxEntry;
      /** The report it was opened from, which comes back once it is closed. */
      readonly from?: ForkInboxBriefingEntry | undefined;
    }
  | { readonly type: "update"; readonly update: ForkInboxUpdateEntry }
  | { readonly type: "report"; readonly briefing: ForkInboxBriefingEntry }
  /** The last one was dealt with. What comes back waits in the list, still marked as new. */
  | { readonly type: "none" };
/** What closing something can open next, in the order the page is read. */
type Stop =
  | { readonly type: "entry"; readonly id: string; readonly entry: ForkInboxEntry }
  | { readonly type: "update"; readonly id: string; readonly update: ForkInboxUpdateEntry }
  | { readonly type: "report"; readonly id: string; readonly briefing: ForkInboxBriefingEntry };
const updateStop = (update: ForkInboxUpdateEntry): Stop => ({
  type: "update",
  id: forkInboxUpdateTalkId(update),
  update,
});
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
      if (undoInbox(appAtomRegistry.get(inboxSession.stateAtom))) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      inboxSession.flush();
      setInboxUpdateDone(null);
    };
  }, []);
}

/** The keys of the page itself: A goes to the reply box, Z takes back what was just done. */
function useInboxPageKeys() {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    const command = inboxCommandOf(event, keybindings, { updateOpen: false });
    if (command === "inbox.write") {
      const box = document.querySelector<HTMLElement>(
        "[data-chat-composer-main-surface] [contenteditable=true]",
      );
      if (!box) return;
      spendInboxKey(event);
      box.focus();
    } else if (command === "inbox.undo") {
      if (undoInbox(appAtomRegistry.get(inboxSession.stateAtom))) spendInboxKey(event);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener for as long as the page is open
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);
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

/** Fork: one list of everything agents need the user for, or of what belongs in one place of it. */
export function InboxPage(props: { initial?: string | undefined; place: ForkInboxPlace }) {
  // Above the key, so an answer can still be taken back from another place.
  useInboxUndoKeys();
  useInboxPageKeys();
  return <InboxAt key={props.place} {...props} />;
}

function InboxAt({ initial, place }: Parameters<typeof InboxPage>[0]) {
  const gt = useGT();
  const inbox = useForkInbox();
  const here = forkInboxAt(inbox, place);
  const placeName = forkInboxPlaceLabels(useMessages())[place];
  const bots = useInboxBots();
  const places = useInboxPlaces();
  const actions = useInboxActions();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const tooNarrow = useMediaQuery("(max-width: 899px)");
  const [view, setView] = useState<"queue" | "history">("queue");
  const messages = isForkInboxMessagePlace(place);
  const [layout, setLayout] = useLocalStorage(`t3code:inbox:view:${place}`, "list", viewSchema);
  const columns = messages && layout === "columns" && !tooNarrow && view === "queue";
  // Columns take the whole page, and a draft opens over them as it does on a narrow one.
  const narrow = tooNarrow || columns;
  const [messagesBy, setMessagesBy] = useLocalStorage(
    "t3code:inbox:messages-by",
    "list",
    messageGroupingSchema,
  );
  const [listedBy, setListedBy] = useLocalStorage(
    "t3code:inbox:grouping",
    "priority",
    groupingSchema,
  );
  const by = messagesBy === "topic" ? "topic" : "turn";
  const grouping: ForkInboxGroupBy = columns
    ? by
    : messages && messagesBy !== "list"
      ? messagesBy
      : listedBy;
  const setGrouping = (next: ForkInboxGroupBy) => {
    if (next === "turn" || next === "topic") return setMessagesBy(next);
    // Another place's grouping is no choice about messages.
    if (messages) setMessagesBy("list");
    setListedBy(next);
  };
  const [sort, setSort] = useLocalStorage("t3code:inbox:sort", "due", sortSchema);
  const [filters, setFilters] = useState<readonly ForkInboxFilter[]>([]);
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [past, setPast] = useState<ForkInboxHistoryEntry | null>(null);
  const [pastReports, setPastReports] = useState<PastReports | null>(null);
  const [opened, setOpened] = useState(initial);
  const returned = useAtomValue(inboxSession.stateAtom, (state) => state.returned);
  const [seenReturn, setSeenReturn] = useState(returned);
  const [quietReturns, setQuietReturns] = useState(false);

  useInboxSelectionEnd();
  useInboxLastMessages(messages && grouping === "turn", here.open);
  const all = forkInboxAllEntries(inbox);
  const allUpdates = [...inbox.updates, ...inbox.deprioritized.updates];
  const allBriefings = [...inbox.briefings, ...inbox.deprioritized.briefings];
  const count = here.open.length;
  const words = search.trim();
  const shown = filterForkInbox(here, places, filters);
  const visible = filterInbox(shown.open, bots, words);
  const held = forkInboxHeld(useAtomValue(inboxSession.stateAtom));
  const placed = placeForkInbox(
    {
      open: visible,
      updates: holdForkUpdateNews(
        searchInboxUpdates(shown.updates, bots, words),
        selection?.type === "update" ? selection.update : null,
      ),
      verdicts: inbox.verdicts,
    },
    inbox.nowMs,
    held,
  );
  /** Its requests and updates in the order the list shows them, nothing folded, then its reports. */
  const stops: readonly Stop[] = [
    ...forkInboxStream(
      forkInboxLines(
        arrangeForkInbox(visible, { group: grouping, sort, places, nowMs: inbox.nowMs }),
        {
          nowMs: inbox.nowMs,
          unfolded: NOTHING,
          fold: false,
        },
      ),
      placed,
      { group: grouping },
    ).filter((line) => line.type === "entry" || line.type === "update"),
    ...shown.briefings
      .filter((briefing) =>
        matchesForkInboxBriefing(briefing, bots.name(forkInboxBotKey(briefing)), words),
      )
      .map((briefing) => ({
        type: "report" as const,
        id: forkInboxBriefingId(briefing),
        briefing,
      })),
  ];
  const quietStops = placed.quiet.map(updateStop);
  const show = (entry: ForkInboxEntry | undefined, from?: ForkInboxBriefingEntry) => {
    setSelection(entry ? { type: "entry", entry, from } : null);
  };

  const showUpdate = (update: ForkInboxUpdateEntry) => setSelection({ type: "update", update });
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
  const showStop = (stop: Stop) =>
    stop.type === "entry"
      ? show(stop.entry)
      : stop.type === "update"
        ? showUpdate(stop.update)
        : showReport(stop.briefing);
  const first = stops.find((stop) => stop.type !== "report");
  if (!selection && !narrow && opened === undefined && first) showStop(first);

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

  /** The next one down opens, and after the last one what is above it. Quiet updates lead to quiet ones. */
  const nextAfter = (id: string): Stop | undefined => {
    for (const list of [stops, quietStops]) {
      const at = list.findIndex((stop) => stop.id === id);
      if (at >= 0) return list[at + 1] ?? list[at - 1] ?? stops[0];
    }
    return stops[0];
  };
  const openAfter = (id: string, keys = false) => {
    spendInboxClicks(window, keys);
    if (narrow) return show(undefined);
    const to = nextAfter(id);
    if (to) showStop(to);
    else setSelection({ type: "none" });
  };
  const afterClosing = (closed: ForkInboxEntry) => {
    // It has an Undo of its own.
    setInboxUpdateDone(null);
    const from = selection?.type === "entry" ? selection.from : undefined;
    if (from) {
      spendInboxClicks(window, true);
      return showReport(from);
    }
    // The next question is answered with the same keys.
    openAfter(forkInboxEntryId(closed), true);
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
  const picked = selection?.type === "update" ? selection.update : null;
  // Its story can move on while it is open. One cleared elsewhere stays open to read.
  const update =
    picked &&
    (allUpdates.find((other) => forkInboxUpdateTalkId(other) === forkInboxUpdateTalkId(picked)) ??
      picked);
  // An answer that arrives while it is open holds its place as one that was there before.
  if (update?.talk?.news && update.talk.news !== picked?.talk?.news) showUpdate(update);
  const updateNext = update && nextAfter(forkInboxUpdateTalkId(update));
  /** Several left at once. If what is open was one of them, the next one that stays opens. */
  const openAfterTogether = (left: ReadonlySet<string>) => {
    const isOpen =
      (selection?.type === "entry" && entry && left.has(forkInboxVersionId(entry))) ||
      (update && left.has(forkInboxUpdateId(update)));
    if (!isOpen) return;
    const isLeft = (stop: Stop) =>
      left.has(
        stop.type === "entry"
          ? forkInboxVersionId(stop.entry)
          : stop.type === "update"
            ? forkInboxUpdateId(stop.update)
            : stop.id,
      );
    const at = stops.findIndex(isLeft);
    const to = stops.slice(at).find((stop) => !isLeft(stop)) ?? stops.find((stop) => !isLeft(stop));
    if (to && !narrow) showStop(to);
    else if (narrow) show(undefined);
    else setSelection({ type: "none" });
  };
  const readQuiet = () => {
    const read = placed.quiet;
    setQuietReturns(false);
    actions.acknowledge(read, gt`${{ count: read.length }} updates`);
    setInboxUpdateDone({
      choice: "gotIt",
      text: gt`Got it, all ${{ count: read.length }}`,
      closes: read.map(forkInboxUpdateId),
      undo: () => {
        setQuietReturns(true);
        return actions.restoreUpdates(read);
      },
    });
    if (update && read.some((one) => forkInboxUpdateId(one) === forkInboxUpdateId(update)))
      if (stops[0] && !narrow) showStop(stops[0]);
      else if (narrow) show(undefined);
      else setSelection({ type: "none" });
  };

  const latestOf = (known: readonly ForkInboxBriefingEntry[], briefing: ForkInboxBriefingEntry) =>
    known.find((other) => forkInboxBriefingId(other) === forkInboxBriefingId(briefing));
  const selected = selection?.type === "report" ? selection.briefing : null;
  // One finished elsewhere, or followed by a newer issue, stays open to read.
  const unread = selected && latestOf(allBriefings, selected);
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
    if (quietReturns) setQuietReturns(false);
    const entry = returned && all.find((candidate) => forkInboxVersionId(candidate) === returned);
    const back = allBriefings.find((entry) => forkInboxBriefingId(entry) === returned);
    if (entry && !(reading && forkInboxBriefingHas(reading, entry))) show(entry);
    else if (back) showReport(back);
    else {
      const news = allUpdates.find((one) => forkInboxUpdateId(one) === returned);
      // Many come back to Quiet together, and none of them was being read.
      if (news && !quietReturns) showUpdate(news);
    }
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
    setInboxUpdateDone(null);
    openAfter(forkInboxBriefingId(briefing));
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
  else if (update)
    pane = (
      <InboxUpdate
        key={forkInboxUpdateTalkId(update)}
        update={update}
        next={updateNext?.type === "update" ? updateNext.update : null}
        bots={bots}
        actions={actions}
        nowMs={inbox.nowMs}
        onBack={onBack}
        onClosed={() => openAfter(forkInboxUpdateTalkId(update))}
        onReturned={showUpdate}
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
          {place !== "inbox"
            ? gt`Nothing in ${{ place: placeName }}`
            : inbox.briefings.length > 0 || inbox.updates.length > 0 || inbox.bots.length > 0
              ? gt`No requests left`
              : gt`Inbox cleared`}
        </h2>
      </>
    );
  if (view === "queue" && pane === null && !narrow) {
    // Nothing open is left, and nothing is open to read.
    if (stops.length === 0 && count === 0) pane = <InboxReaderBlank>{state}</InboxReaderBlank>;
    else if (stops.length === 0 || selection?.type === "none")
      pane = (
        <InboxReaderBlank>
          <p className="text-sm text-muted-foreground">
            {stops.length === 0 ? gt`Nothing matches` : gt`Choose something from the list`}
          </p>
        </InboxReaderBlank>
      );
  }

  const selectedLine =
    selection?.type === "entry" && entry
      ? forkInboxEntryId(entry)
      : update && forkInboxUpdateTalkId(update);
  const listShown = !narrow || pane === null;
  return (
    <SidebarInset className="relative h-dvh min-h-0 flex-row overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 bg-background">
        {(listShown || columns) && (
          <InboxListPane resizable={!narrow} hidden={!listShown}>
            <InboxListTop
              alone={narrow}
              messages={messages}
              view={messages && !tooNarrow ? layout : null}
              onView={(next) => {
                // What the list opened by itself would stand over the columns.
                setSelection(null);
                setLayout(next);
              }}
              history={view === "history"}
              {...{ bots, places, filters, grouping, sort, search, place }}
              total={forkInboxPlaceCount(inbox, place)}
              open={here.open}
              onToggle={(filter) => setFilters(toggleForkInboxFilter(filters, filter))}
              onClear={() => {
                setFilters([]);
                setGrouping(columns ? "turn" : "priority");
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
                  keep={(rows) =>
                    filterForkInboxRows(rows, places, filters).filter((row) =>
                      isInForkInboxPlace(row, place),
                    )
                  }
                  {...{ bots, search, nowMs: inbox.nowMs }}
                />
              </>
            ) : narrow && isForkInboxEmpty(here) && forkInboxPlaceCount(inbox, place) === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-6">
                {state}
              </div>
            ) : columns ? (
              <InboxColumns
                groups={arrangeForkInbox(visible, {
                  group: by,
                  sort,
                  places,
                  nowMs: inbox.nowMs,
                })}
                {...{ by, bots, nowMs: inbox.nowMs }}
                onSelect={show}
                onContextMenu={entryMenu.openEntryMenu}
              />
            ) : (
              <InboxList
                inbox={shown}
                {...{ bots, places, filters, sort, grouping, settled }}
                mixed={place === "inbox"}
                search={words}
                selected={selectedLine}
                onSelect={(chosenEntry) => show(chosenEntry)}
                placed={placed}
                onUpdate={showUpdate}
                actions={actions}
                onLeft={openAfterTogether}
                onEntryContextMenu={(chosenEntry, event) =>
                  entryMenu.openEntryMenu(chosenEntry, event, forkInboxVersionId(chosenEntry))
                }
                onUpdateContextMenu={(chosenUpdate, event) =>
                  entryMenu.openThreadMenu(chosenUpdate, event, forkInboxUpdateId(chosenUpdate))
                }
              />
            )}
            <div className="shrink-0 px-4 py-2 empty:hidden">
              <UndoStatus keys reading={null} together={narrow ? undefined : true} />
            </div>
            {notice}
            <InboxFoot
              news={place === "updates"}
              inbox={shown}
              bots={bots}
              selected={selectedLine}
              quiet={placed.quiet}
              asked={placed.waiting}
              onUpdate={(chosenUpdate) => {
                setView("queue");
                showUpdate(chosenUpdate);
              }}
              onReadQuiet={readQuiet}
              onUpdateContextMenu={entryMenu.openThreadMenu}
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
              deprioritizedReports={
                <InboxReports
                  briefings={shown.deprioritized.briefings}
                  requests={inbox.deprioritized.open}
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
      <ForkShowInThread />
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
