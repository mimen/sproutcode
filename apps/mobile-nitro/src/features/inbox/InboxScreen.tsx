import { useAtom } from "@effect/atom-react";
import {
  type ForkInboxLess,
  forkInboxStanding,
  forkInboxUpdateId,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  type BatchMemberRef,
  batchSelectAllState,
  clearBatchSelection,
  clearRecoveredBatchAskDraft,
  EMPTY_BATCH_SELECTION,
  forkInboxBotKey,
  type ForkInboxBatchSelection,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxGrouping,
  type ForkInboxPullRequestLiveState,
  type ForkInboxRequestBatch,
  type ForkInboxUpdateBatch,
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
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  type ForkInboxPhoneLine,
  forkInboxPhoneLines,
} from "@t3tools/client-runtime/state/fork-inbox-phone";
import { forkInboxStamp } from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkInboxUpdateTalkId } from "@t3tools/client-runtime/state/fork-inbox-updates";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";
import { createContext, use, useLayoutEffect, useRef, useState } from "react";
import { List, ListDataSource, type ListRenderers, Text, View } from "nitro-ui-renderer";

import { useFormattingLocale, useMessages } from "../../i18n/messages.ts";
import { useIsFocused } from "../../lib/screenState.ts";
import { environmentCatalog } from "../../state/environments.ts";
import {
  inboxActions,
  inboxAtoms,
  type InboxBots,
  useForkInboxView,
  useInboxBots,
} from "../../state/forkInboxList.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { useListBottomPadding } from "../../ui/bottomInsets.ts";
import { Icon } from "../../ui/Icon.tsx";
import { KeyboardInset } from "../../ui/KeyboardInset.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import {
  EMPTY_NITRO_ASK_DRAFT,
  InboxNitroBatchBar,
  InboxNitroBatchEntryRow,
  InboxNitroBatchHeaderRow,
  InboxNitroBatchStatusStack,
  InboxNitroBatchUpdateRow,
  type NitroBatchAskDraft,
  nitroInboxBatchStateAtom,
  useNitroInboxBatchPullRequests,
} from "./InboxBatch.tsx";
import { useInboxKinds, useInboxTime } from "./InboxFacts.tsx";
import { InboxEntryRow, InboxFold, InboxHeading, InboxLine, InboxPill } from "./InboxRow.tsx";
import { InboxLessRow, InboxUpdateRow, type SetInboxLess } from "./InboxUpdateRow.tsx";
import { useInboxNavigation } from "./useInboxNavigation.ts";

/** How the list is grouped, which is also the order the arrows on an entry follow. */
export const inboxGroupingAtom = Atom.make<ForkInboxGrouping>("priority").pipe(Atom.keepAlive);

interface Controls {
  readonly total: number;
  readonly quick: number;
  readonly quickOnly: boolean;
  readonly grouping: ForkInboxGrouping;
}
type Rows = { controls: Controls; line: ForkInboxPhoneLine };

/** What the rows share, so a row is drawn again only when its own line changed. */
interface Shared {
  readonly bots: InboxBots;
  readonly nowMs: number;
  readonly grouping: ForkInboxGrouping;
  readonly batchSelection: ForkInboxBatchSelection;
  readonly prLiveByEntryId: ReadonlyMap<string, ForkInboxPullRequestLiveState>;
  readonly onQuickOnly: (quick: boolean) => void;
  readonly onGrouping: (grouping: ForkInboxGrouping) => void;
  readonly onToggle: (set: "folds" | "asides", id: string) => void;
  readonly onToggleBatchOpen: (batchId: string) => void;
  readonly onToggleBatchSelectAll: (batchId: string, members: readonly BatchMemberRef[]) => void;
  readonly onCheckBatchItem: (batchId: string, itemId: string, versionId: string) => void;
  readonly onLess: SetInboxLess;
}
const SharedContext = createContext<Shared | null>(null);

const renderers: ListRenderers<Rows> = {
  controls: ({ item }) => <InboxListControls {...item.data} />,
  line: ({ item }) => <Line line={item.data} />,
};

/** Two lines a list read made again with nothing new in them. */
function sameLine(left: ForkInboxPhoneLine, right: ForkInboxPhoneLine) {
  if (left.type === "entry" && right.type === "entry" && left.entry === right.entry) return true;
  return JSON.stringify(left) === JSON.stringify(right);
}

/** fork: inbox. Everything bots need the user for, in one list. */
export function InboxScreen() {
  const m = useMessages();
  const theme = useTheme();
  const insets = useSafeArea("left", "right");
  const bottom = useListBottomPadding(16);
  const inbox = useForkInboxView();
  const bots = useInboxBots();
  const { navigation } = useInboxNavigation();
  const [grouping, setGrouping] = useAtom(inboxGroupingAtom);
  const [query, setQuery] = useState("");
  const [quickOnly, setQuickOnly] = useState(false);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [openAsides, setOpenAsides] = useState<ReadonlySet<string>>(new Set());
  const [less, setLess] = useState<ForkInboxLess | null>(null);
  const [batchState, setBatchState] = useAtom(nitroInboxBatchStateAtom);
  // Opening anything else is moving on.
  if (!useIsFocused() && less) setLess(null);
  const [rows] = useState(
    () =>
      new ListDataSource<Rows>({
        isContentEqualByType: {
          controls: (left, right) =>
            left.data.total === right.data.total &&
            left.data.quick === right.data.quick &&
            left.data.quickOnly === right.data.quickOnly &&
            left.data.grouping === right.data.grouping,
          line: (left, right) =>
            left.data.type !== "batch-header" &&
            left.data.type !== "batch-entry" &&
            left.data.type !== "update-batch-header" &&
            left.data.type !== "update-batch-entry" &&
            sameLine(left.data, right.data),
        },
      }),
  );
  const search = query.trim();
  const scopeKey = JSON.stringify([quickOnly, grouping, search]);
  let effectiveBatchState = batchState;
  if (batchState.scopeKey !== scopeKey) {
    effectiveBatchState = {
      ...batchState,
      scopeKey,
      selection: EMPTY_BATCH_SELECTION,
      activeBatchId: null,
    };
    setBatchState(effectiveBatchState);
  }
  const { expandedBatches } = effectiveBatchState;
  const quick = inbox.open.filter((entry) => entry.quick);
  const visible = (quickOnly ? quick : inbox.open).filter(
    (entry) =>
      search === "" || matchesForkInboxSearch(entry, bots.name(forkInboxBotKey(entry)), search),
  );
  const standing = forkInboxStanding(inbox);
  const lines = forkInboxPhoneLines(inbox, {
    visible,
    grouping,
    searching: search !== "",
    quickOnly,
    unfolded,
    expandedBatches,
    openAsides,
    less,
  });

  const visibleBatchMap = new Map<
    string,
    ForkInboxRequestBatch<ForkInboxEntry> | ForkInboxUpdateBatch
  >();
  const visibleBatchMembers = new Map<string, readonly BatchMemberRef[]>();
  const expandedPrEntries: ForkInboxEntry[] = [];
  for (const line of lines) {
    if (line.type === "batch-header") {
      visibleBatchMap.set(line.batch.id, line.batch);
      visibleBatchMembers.set(line.batch.id, requestBatchMemberRefs(line.batch.entries));
      if (line.open && line.batch.kind === "pr") expandedPrEntries.push(...line.batch.entries);
    } else if (line.type === "update-batch-header") {
      visibleBatchMap.set(line.batch.id, line.batch);
      visibleBatchMembers.set(line.batch.id, updateBatchMemberRefs(line.batch.updates));
    }
  }
  const reconciledSelection = reconcileBatchSelection(
    effectiveBatchState.selection,
    visibleBatchMembers,
  );
  if (reconciledSelection !== effectiveBatchState.selection) {
    setBatchState({ ...effectiveBatchState, selection: reconciledSelection });
  }
  const { liveByEntryId, revalidatePullRequest } =
    useNitroInboxBatchPullRequests(expandedPrEntries);

  const barBatchId =
    effectiveBatchState.activeBatchId &&
    reconciledSelection[effectiveBatchState.activeBatchId] &&
    expandedBatches.has(effectiveBatchState.activeBatchId)
      ? effectiveBatchState.activeBatchId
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

  const recoverySeqRef = useRef(0);
  const captureUndo = (batchId: string, restoreAsk?: NitroBatchAskDraft) => {
    const picked = reconciledSelection[batchId];
    const recoveryId = restoreAsk ? `${batchId}:${++recoverySeqRef.current}` : undefined;
    setBatchState((current) => ({
      ...current,
      selection: clearBatchSelection(current.selection, batchId),
      activeBatchId: current.activeBatchId === batchId ? null : current.activeBatchId,
      ...(restoreAsk
        ? { askDrafts: { ...current.askDrafts, [batchId]: EMPTY_NITRO_ASK_DRAFT } }
        : {}),
    }));
    return {
      onUndo: () => {
        setBatchState((current) => ({
          ...current,
          expandedBatches: new Set([...current.expandedBatches, batchId]),
          ...(picked ? { selection: { [batchId]: picked }, activeBatchId: batchId } : {}),
          ...(restoreAsk
            ? {
                askDrafts: {
                  ...current.askDrafts,
                  [batchId]: restoreBatchAskDraft(current.askDrafts[batchId], restoreAsk),
                },
              }
            : {}),
        }));
      },
      onFailed:
        restoreAsk && recoveryId
          ? () => {
              setBatchState((current) => ({
                ...current,
                askDrafts: {
                  ...current.askDrafts,
                  [batchId]: restoreBatchAskDraft(
                    current.askDrafts[batchId],
                    restoreAsk,
                    recoveryId,
                  ),
                },
              }));
            }
          : undefined,
      onRecovered:
        restoreAsk && recoveryId
          ? () => {
              setBatchState((current) => ({
                ...current,
                askDrafts: {
                  ...current.askDrafts,
                  [batchId]: clearRecoveredBatchAskDraft(
                    current.askDrafts[batchId],
                    recoveryId,
                    restoreAsk.text,
                  ),
                },
              }));
            }
          : undefined,
    };
  };
  const controls =
    standing === "open" || quickOnly
      ? { total: inbox.open.length, quick: quick.length, quickOnly, grouping }
      : null;
  // The native list owns its rows outside React, so each render hands it the current ones.
  useLayoutEffect(() => {
    rows.replaceData([
      ...(controls ? [{ type: "controls" as const, key: "controls", data: controls }] : []),
      ...lines.map((line) => ({ type: "line" as const, key: line.id, data: line })),
    ]);
  });
  const nothing =
    standing === "loading" ? (
      <ActivityIndicator />
    ) : standing === "clear" ? (
      <>
        <Icon name="checkmark" size={26} color={theme.online} />
        <Text fontSize={20} fontWeight="medium" color={theme.foreground}>
          {m(msg("Inbox cleared"))}
        </Text>
      </>
    ) : standing === "open" && visible.length === 0 && (search !== "" || quickOnly) ? (
      <Text fontSize={16} color={theme.muted}>
        {m(msg("No results"))}
      </Text>
    ) : null;
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{ text: m(msg("Inbox")) }}
        search={{ placeholder: m(msg("Search the Inbox")), onChange: setQuery }}
        actions={{
          items: [
            { id: "history", title: m(msg("History")), systemImage: "clock.arrow.circlepath" },
          ],
          onSelect: () => navigation.push("ForkInboxHistory"),
        }}
      />
      <SharedContext
        value={{
          bots,
          nowMs: inbox.nowMs,
          grouping,
          batchSelection: reconciledSelection,
          prLiveByEntryId: liveByEntryId,
          onQuickOnly: setQuickOnly,
          onGrouping: setGrouping,
          onLess: setLess,
          onToggle: (set, id) =>
            (set === "folds" ? setUnfolded : setOpenAsides)((current) => {
              const next = new Set(current);
              if (!next.delete(id)) next.add(id);
              return next;
            }),
          onToggleBatchOpen: (batchId) =>
            setBatchState((current) => {
              const next = new Set(current.expandedBatches);
              const collapsing = next.delete(batchId);
              if (!collapsing) next.add(batchId);
              return {
                ...current,
                expandedBatches: next,
                ...(collapsing
                  ? {
                      selection: clearBatchSelection(current.selection, batchId),
                      activeBatchId:
                        current.activeBatchId === batchId ? null : current.activeBatchId,
                    }
                  : {}),
              };
            }),
          onToggleBatchSelectAll: (batchId, members) =>
            setBatchState((current) => {
              const singleGroupBase = current.selection[batchId]
                ? { [batchId]: current.selection[batchId] }
                : {};
              const next = toggleBatchSelectAll(singleGroupBase, batchId, members);
              return {
                ...current,
                selection: next,
                activeBatchId: next[batchId] ? batchId : null,
              };
            }),
          onCheckBatchItem: (batchId, itemId, versionId) =>
            setBatchState((current) => {
              const singleGroupBase = current.selection[batchId]
                ? { [batchId]: current.selection[batchId] }
                : {};
              const next = toggleBatchItemSelection(singleGroupBase, batchId, itemId, versionId);
              return {
                ...current,
                selection: next,
                activeBatchId: next[batchId] ? batchId : null,
              };
            }),
        }}
      >
        <KeyboardInset layout={{ flex: 1 }}>
          <List
            dataSource={rows}
            renderers={renderers}
            estimatedItemSize={56}
            contentPadding={{ left: insets.left, right: insets.right, top: 0, bottom }}
            layout={{ flex: 1 }}
          />
          <View layout={{ paddingBottom: Math.max(bottom - 16, 0) }}>
            <InboxNitroBatchStatusStack />
            {barBatch ? (
              <InboxNitroBatchBar
                batch={barBatch}
                selectedEntries={barSelectedEntries}
                selectedUpdates={barSelectedUpdates}
                bots={bots}
                nowMs={inbox.nowMs}
                prLiveByEntryId={liveByEntryId}
                askDraft={effectiveBatchState.askDrafts[barBatch.id] ?? EMPTY_NITRO_ASK_DRAFT}
                onAskDraftChange={(draft) =>
                  setBatchState((current) => ({
                    ...current,
                    askDrafts: { ...current.askDrafts, [barBatch.id]: draft },
                  }))
                }
                onClear={() =>
                  setBatchState((current) => ({
                    ...current,
                    selection: clearBatchSelection(current.selection, barBatch.id),
                    activeBatchId:
                      current.activeBatchId === barBatch.id ? null : current.activeBatchId,
                  }))
                }
                onAnswer={(optionLabel) => {
                  const { onUndo } = captureUndo(barBatch.id);
                  inboxActions.batchAnswer({
                    entries: barSelectedEntries,
                    optionLabel,
                    summary: m(
                      msg`${{ count: String(barSelectedEntries.length) }} · ${{ option: optionLabel }}`,
                    ),
                    formatPartial: (ok, fail) =>
                      m(msg`${{ ok: String(ok) }} done, ${{ fail: String(fail) }} failed`),
                    onUndo,
                  });
                }}
                onShipPullRequests={(shipLabel) => {
                  const { onUndo } = captureUndo(barBatch.id);
                  inboxActions.batchShipPullRequests({
                    entries: barSelectedEntries,
                    shipLabel,
                    summary: m(msg`Shipping ${{ count: String(barSelectedEntries.length) }} PRs`),
                    formatPartial: (ok, fail) =>
                      m(msg`${{ ok: String(ok) }} shipped, ${{ fail: String(fail) }} failed`),
                    revalidatePullRequest,
                    onUndo,
                  });
                }}
                onSnoozePreset={(snoozedUntil) => {
                  const { onUndo } = captureUndo(barBatch.id);
                  inboxActions.batchSnooze({
                    entries: barSelectedEntries,
                    snoozedUntil,
                    summary: m(msg`${{ count: String(barSelectedEntries.length) }} snoozed`),
                    formatPartial: (ok, fail) =>
                      m(msg`${{ ok: String(ok) }} snoozed, ${{ fail: String(fail) }} failed`),
                    onUndo,
                  });
                }}
                onDismiss={() => {
                  const { onUndo } = captureUndo(barBatch.id);
                  inboxActions.batchDismiss({
                    entries: barSelectedEntries,
                    summary: m(msg`${{ count: String(barSelectedEntries.length) }} dismissed`),
                    formatPartial: (ok, fail) =>
                      m(msg`${{ ok: String(ok) }} dismissed, ${{ fail: String(fail) }} failed`),
                    onUndo,
                  });
                }}
                onMarkUpdatesRead={() => {
                  const { onUndo } = captureUndo(barBatch.id);
                  inboxActions.batchAcknowledgeUpdates({
                    updates: barSelectedUpdates,
                    summary: m(msg`${{ count: String(barSelectedUpdates.length) }} read`),
                    formatPartial: (ok, fail) =>
                      m(msg`${{ ok: String(ok) }} read, ${{ fail: String(fail) }} failed`),
                    onUndo,
                  });
                }}
                onUpdatesLess={() => {
                  const { onUndo } = captureUndo(barBatch.id);
                  inboxActions.batchRateUpdatesLess({
                    updates: barSelectedUpdates,
                    summary: m(msg`${{ count: String(barSelectedUpdates.length) }} less like this`),
                    formatPartial: (ok, fail) =>
                      m(msg`${{ ok: String(ok) }} updated, ${{ fail: String(fail) }} failed`),
                    onUndo,
                  });
                }}
                onAskSubmit={(text) => {
                  const priorDraft =
                    effectiveBatchState.askDrafts[barBatch.id] ?? EMPTY_NITRO_ASK_DRAFT;
                  const { onUndo, onFailed, onRecovered } = captureUndo(barBatch.id, {
                    ...priorDraft,
                    open: true,
                    text,
                  });
                  const targets =
                    barBatch.kind === "updates"
                      ? updateBatchAskTargets(barSelectedUpdates)
                      : requestBatchAskTargets(barSelectedEntries);
                  inboxActions.batchAsk({
                    targets,
                    text,
                    replaceKey: `ask:${barBatch.id}`,
                    summary: m(msg`Sending to ${{ count: String(targets.length) }}`),
                    formatPartial: (ok, fail) =>
                      m(msg`${{ ok: String(ok) }} sent, ${{ fail: String(fail) }} failed`),
                    onUndo,
                    onFailed,
                    onRecovered,
                  });
                }}
              />
            ) : null}
          </View>
        </KeyboardInset>
      </SharedContext>
      {nothing ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          {nothing}
        </View>
      ) : null}
    </View>
  );
}

function Line({ line }: { readonly line: ForkInboxPhoneLine }) {
  const m = useMessages();
  const theme = useTheme();
  const locale = useFormattingLocale();
  const kinds = useInboxKinds();
  const formatTime = useInboxTime();
  const { openEntry, openUpdates, showInChat } = useInboxNavigation();
  const {
    bots,
    nowMs,
    grouping,
    batchSelection,
    prLiveByEntryId,
    onToggle,
    onToggleBatchOpen,
    onToggleBatchSelectAll,
    onCheckBatchItem,
    onLess,
  } = use(SharedContext)!;
  const divider = (
    <View
      layout={{ height: 1, marginTop: 6, marginBottom: 4 }}
      style={{ background: theme.border }}
    />
  );
  switch (line.type) {
    case "group": {
      const { key } = line;
      const label =
        key === "other"
          ? m(msg({ context: "group of single items" })`Other`)
          : grouping === "kind"
            ? kinds(key).many
            : grouping === "bot"
              ? bots.name(key)
              : key === "today"
                ? m(msg("Today"))
                : key === "week"
                  ? m(msg("This week"))
                  : m(msg("Whenever"));
      return <InboxHeading label={label} count={line.count} />;
    }
    case "fold": {
      const bot = bots.name(line.bot);
      return (
        <InboxFold
          label={
            line.open
              ? m(msg`Show fewer from ${{ bot }}`)
              : m(msg`${{ count: line.count }} more from ${{ bot }}`)
          }
          icon={line.open ? "chevron.up" : "chevron.down"}
          onPress={() => onToggle("folds", line.id)}
        />
      );
    }
    case "batch-header": {
      const members = requestBatchMemberRefs(line.batch.entries);
      const selectAll = batchSelectAllState(batchSelection, line.batch.id, members);
      return (
        <InboxNitroBatchHeaderRow
          batch={line.batch}
          bots={bots}
          open={line.open}
          selectAllState={selectAll.state}
          onToggleOpen={() => onToggleBatchOpen(line.batch.id)}
          onToggleSelectAll={() => onToggleBatchSelectAll(line.batch.id, members)}
        />
      );
    }
    case "batch-entry":
      return (
        <InboxNitroBatchEntryRow
          entry={line.entry}
          batchKind={line.batchKind}
          bots={bots}
          checked={
            batchSelection[line.batchId]?.[forkInboxEntryId(line.entry)] ===
            forkInboxVersionId(line.entry)
          }
          prLive={prLiveByEntryId.get(forkInboxEntryId(line.entry))}
          onToggleCheck={() =>
            onCheckBatchItem(
              line.batchId,
              forkInboxEntryId(line.entry),
              forkInboxVersionId(line.entry),
            )
          }
          onOpen={(entry: ForkInboxEntry) => openEntry(forkInboxEntryId(entry))}
        />
      );
    case "update-batch-header": {
      const members = updateBatchMemberRefs(line.batch.updates);
      const selectAll = batchSelectAllState(batchSelection, line.batch.id, members);
      return (
        <InboxNitroBatchHeaderRow
          batch={line.batch}
          bots={bots}
          open={line.open}
          selectAllState={selectAll.state}
          onToggleOpen={() => onToggleBatchOpen(line.batch.id)}
          onToggleSelectAll={() => onToggleBatchSelectAll(line.batch.id, members)}
        />
      );
    }
    case "update-batch-entry":
      return (
        <InboxNitroBatchUpdateRow
          update={line.update}
          bots={bots}
          checked={
            batchSelection[line.batchId]?.[forkInboxUpdateTalkId(line.update)] ===
            forkInboxUpdateId(line.update)
          }
          onToggleCheck={() =>
            onCheckBatchItem(
              line.batchId,
              forkInboxUpdateTalkId(line.update),
              forkInboxUpdateId(line.update),
            )
          }
          onOpen={() => openUpdates(forkInboxUpdateId(line.update))}
        />
      );
    case "batch-bar":
    case "update-batch-bar":
      return null;
    case "entry":
      return (
        <InboxEntryRow
          entry={line.entry}
          bots={bots}
          nowMs={nowMs}
          onOpen={(entry: ForkInboxEntry) => openEntry(forkInboxEntryId(entry))}
          onShowInChat={showInChat}
        />
      );
    case "machine": {
      const { machine } = line;
      const at = machine.reachedAt;
      const iso = at === undefined ? "" : new Date(at).toISOString();
      const time =
        at === undefined
          ? ""
          : new Date(at).toDateString() === new Date(nowMs).toDateString()
            ? formatTime(iso)
            : forkInboxStamp(iso, { nowMs, locale, formatTime, m });
      return (
        <View>
          <InboxLine
            icon={<Icon name="server-off" size={18} color={theme.iconMuted} />}
            title={m(msg`Could not reach ${{ machines: machine.names }}`)}
            subtitle={time ? m(msg`Last reached ${{ time }}`) : ""}
            trailing={
              <InboxPill
                label={m(msg("Try again"))}
                onPress={() => {
                  for (const environmentId of machine.environmentIds)
                    void runAtomCommand(
                      appAtomRegistry,
                      environmentCatalog.retryNow,
                      environmentId,
                    ).then(() => inboxAtoms.refresh(appAtomRegistry, environmentId));
                }}
              />
            }
          />
          {divider}
        </View>
      );
    }
    case "update": {
      const { update } = line;
      const bot = bots.name(forkInboxBotKey(update));
      return (
        <View>
          {line.less ? (
            <InboxLessRow less={line.less} onLess={onLess} />
          ) : (
            <InboxUpdateRow
              update={update}
              bot={bot}
              thumbs="beside"
              background={theme.screen}
              onPress={() => openUpdates(line.id)}
              onRead={(reply) => inboxActions.acknowledge([update], update.text, reply)}
              onRate={(rating) => {
                inboxActions.rate(update, rating);
                onLess(rating === "less" ? { update } : null);
              }}
            >
              <InboxLine
                small
                icon={<Icon name="bubble.left" size={18} color={theme.iconMuted} />}
                title={update.text}
                subtitle={bot}
              />
            </InboxUpdateRow>
          )}
          {line.last ? divider : null}
        </View>
      );
    }
    case "updates":
      return (
        <View>
          <InboxFold
            label={m(msg("More updates"))}
            count={line.count}
            icon="chevron.right"
            onPress={() => openUpdates(null)}
          />
          {divider}
        </View>
      );
    case "more":
      return (
        <Text
          fontSize={14}
          color={theme.muted}
          layout={{ paddingHorizontal: 20, paddingVertical: 12 }}
        >
          {m(msg`${{ count: line.count }} more are not shown.`)}
        </Text>
      );
    case "aside":
      return (
        <View>
          {line.first ? divider : null}
          <InboxFold
            leading
            label={
              line.id === "bots"
                ? m(msg("Waiting on agents"))
                : line.id === "snoozed"
                  ? m(msg({ context: "sidebar section" })`Snoozed`)
                  : m(msg("Waiting on others"))
            }
            count={line.count}
            icon={line.open ? "chevron.down" : "chevron.right"}
            onPress={() => onToggle("asides", line.id)}
          />
        </View>
      );
  }
}

const PILL = {
  height: 32,
  flexDirection: "row",
  alignItems: "center",
  gap: 6,
  paddingHorizontal: 12,
} as const;

/** All or only the quick ones, and what the list is grouped by. */
function InboxListControls(props: Controls) {
  const m = useMessages();
  const theme = useTheme();
  const { onQuickOnly, onGrouping } = use(SharedContext)!;
  const { quickOnly } = props;
  const groupings = [
    ["priority", m(msg("Priority"))],
    ["kind", m(msg("Kind"))],
    ["bot", m(msg("Bot"))],
  ] as const;
  const filter = (quick: boolean, label: string, count: number) => {
    const selected = quick === quickOnly;
    const color = selected ? theme.foreground : theme.muted;
    return (
      <View
        layout={PILL}
        style={{
          // The theme's own quiet fills hardly show on a light screen.
          background: selected ? themeColorWithAlpha(theme.foreground, 0.1) : theme.subtle,
          cornerRadius: 16,
        }}
      >
        {quick ? <Icon name="bolt.fill" size={12} color={color} /> : null}
        <Text fontSize={14} fontWeight="medium" color={color}>
          {label}
        </Text>
        <Text fontSize={14} color={theme.muted}>
          {String(count)}
        </Text>
        <MenuOverlay
          items={[]}
          onSelect={() => {}}
          accessibilityTitle={
            selected ? m(msg`${{ title: label }} (selected)`) : `${label}, ${count}`
          }
          onPress={() => onQuickOnly(quick)}
        />
      </View>
    );
  };
  return (
    <View
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 16,
        paddingTop: 4,
        paddingBottom: 8,
      }}
    >
      {filter(false, m(msg({ context: "every inbox item" })`All`), props.total)}
      {props.quick > 0 || quickOnly ? filter(true, m(msg("Quick")), props.quick) : null}
      <View layout={{ flex: 1 }} />
      <View layout={PILL} style={{ background: theme.subtle, cornerRadius: 16 }}>
        <Icon name="square.3.layers.3d" size={16} color={theme.muted} />
        <Text fontSize={14} fontWeight="medium" color={theme.muted}>
          {groupings.find(([id]) => id === props.grouping)![1]}
        </Text>
        <Icon name="chevron.down" size={9} color={theme.muted} />
        <MenuOverlay
          accessibilityTitle={m(msg("Group by"))}
          items={groupings.map(([id, title]) => ({
            id,
            title,
            on: id === props.grouping,
            group: m(msg("Group by")),
          }))}
          onSelect={(id) => {
            const picked = groupings.find(([each]) => each === id);
            if (picked) onGrouping(picked[0]);
          }}
        />
      </View>
    </View>
  );
}
