import { useAtomValue } from "@effect/atom-react";
import {
  canBatchDismissEntries,
  canBatchSnoozeEntries,
  commonBatchDecisionOptions,
  describeBatchAskScope,
  EMPTY_BATCH_SELECTION,
  evaluateBatchPullRequestShip,
  evaluatePullRequestShipGate,
  forkInboxBotKey,
  type ForkInboxBatchSelection,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxPullRequestLiveState,
  type ForkInboxRequestBatch,
  type ForkInboxUpdateBatch,
  type ForkInboxUpdateEntry,
  requestBatchAskTargets,
  updateBatchAskTargets,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxPullRequestRefTarget,
  forkInboxPullRequestTarget,
} from "@t3tools/client-runtime/state/fork-inbox-pull-request";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { pullRequestHostAnswer } from "@t3tools/client-runtime/state/pull-requests";
import { PROVIDER_SEND_TURN_MAX_INPUT_CHARS } from "@t3tools/contracts/chatAttachment";
import { themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Effect from "effect/Effect";
import { msg } from "gt-i18n";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { pullRequests } from "../../state/forge.ts";
import { type InboxBots, inboxSession } from "../../state/forkInboxList.ts";
import { preferencesAtom } from "../../state/preferences.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { environmentProjects, environmentThreadShells } from "../../state/threads.ts";
import { ComposerEditor, type ComposerEditorHandle } from "../../ui/ComposerEditor.tsx";
import { useAppearanceTypography } from "../../ui/fonts.ts";
import { GlassSurface } from "../../ui/GlassSurface.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { dismissKeyboard } from "../../ui/uikit.ts";
import { pullRequestTarget } from "../pull-requests/pullRequestDiff.ts";
import { InboxKindIcon } from "./InboxFacts.tsx";

export interface NitroBatchAskDraft {
  readonly open: boolean;
  readonly text: string;
  readonly scopeSignature: string | null;
}

export const EMPTY_NITRO_ASK_DRAFT: NitroBatchAskDraft = {
  open: false,
  text: "",
  scopeSignature: null,
};

interface NitroInboxBatchState {
  readonly scopeKey: string;
  readonly expandedBatches: ReadonlySet<string>;
  readonly selection: ForkInboxBatchSelection;
  readonly activeBatchId: string | null;
  readonly askDrafts: Readonly<Record<string, NitroBatchAskDraft>>;
}

const INITIAL_NITRO_BATCH_STATE: NitroInboxBatchState = {
  scopeKey: "",
  expandedBatches: new Set(),
  selection: EMPTY_BATCH_SELECTION,
  activeBatchId: null,
  askDrafts: {},
};

/** Stored in an atom so pushing InboxItemScreen and tapping Back preserves expansion, selection, and Ask draft. */
export const nitroInboxBatchStateAtom = Atom.make(INITIAL_NITRO_BATCH_STATE).pipe(Atom.keepAlive);

function nitroGateLabel(
  code:
    | "loading"
    | "unavailable"
    | "closed"
    | "draft"
    | "conflicts"
    | "unmergeable"
    | "checks-failed"
    | "checks-running"
    | "checks-missing"
    | "ambiguous-label",
  m: ReturnType<typeof useMessages>,
): string {
  switch (code) {
    case "loading":
      return m(msg("Checking PR status…"));
    case "unavailable":
      return m(msg("PR status unavailable"));
    case "closed":
      return m(msg("PR closed"));
    case "draft":
      return m(msg("Draft PR"));
    case "conflicts":
      return m(msg("Merge conflicts"));
    case "unmergeable":
      return m(msg("Not mergeable"));
    case "checks-failed":
      return m(msg("Checks failed"));
    case "checks-running":
      return m(msg("Checks running"));
    case "checks-missing":
      return m(msg("Required checks pending"));
    case "ambiguous-label":
      return m(msg("Multiple ship options"));
  }
}

export function useNitroInboxBatchPullRequests(entries: readonly ForkInboxEntry[]) {
  const m = useMessages();
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const serverConfigs = useAtomValue(environmentPresentations.serverConfigsAtom);
  const shells = useAtomValue(environmentThreadShells.threadShellsAtom);
  const shellByKey = useMemo(
    () => new Map(shells.map((shell) => [`${shell.environmentId}\n${shell.id}`, shell])),
    [shells],
  );

  const prAtom = useMemo(() => {
    const targets = entries.flatMap((entry) => {
      if (!entry.batchPullRequest) return [];
      const shell = shellByKey.get(`${entry.environmentId}\n${entry.threadId}`);
      const target = forkInboxPullRequestRefTarget({
        entry,
        pullRequest: entry.batchPullRequest,
        projects,
        configLoaded: (id) => serverConfigs.has(id),
        projectId: shell?.projectId,
      });
      return [{ entryId: forkInboxEntryId(entry), target }];
    });
    return Atom.make((get) => {
      const map = new Map<string, ForkInboxPullRequestLiveState>();
      for (const { entryId, target } of targets) {
        if (!target) {
          map.set(entryId, { loading: false, failed: true, detail: null });
          continue;
        }
        const atom = pullRequestHostAnswer(
          pullRequests.detail(
            pullRequestTarget({
              environmentId: target.environmentId,
              ...target.reference,
              title: `#${target.reference.number}`,
              forkLands: true,
            }),
          ),
        );
        const result = get(atom);
        if (result._tag === "Initial" || result.waiting) {
          map.set(entryId, { loading: true, failed: false, detail: null });
        } else if (result._tag === "Failure") {
          map.set(entryId, { loading: false, failed: true, detail: null });
        } else {
          map.set(entryId, { loading: false, failed: false, detail: result.value });
        }
      }
      return map;
    });
  }, [entries, projects, serverConfigs, shellByKey]);

  const liveByEntryId = useAtomValue(prAtom);

  const revalidatePullRequest = async (
    entry: ForkInboxEntry,
    item: ForkInboxQuestionItem,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }> => {
    const shell = shellByKey.get(`${entry.environmentId}\n${entry.threadId}`);
    const target = forkInboxPullRequestTarget({
      entry,
      item,
      projects,
      configLoaded: (id) => serverConfigs.has(id),
      projectId: shell?.projectId,
    });
    if (!target) return { ok: false, reason: m(msg("PR status unavailable")) };
    const atom = pullRequestHostAnswer(
      pullRequests.detail(
        pullRequestTarget({
          environmentId: target.environmentId,
          ...target.reference,
          title: `#${target.reference.number}`,
          forkLands: true,
        }),
      ),
    );
    appAtomRegistry.refresh(atom);
    const detail = await Effect.runPromise(
      AtomRegistry.getResult(appAtomRegistry, atom, { suspendOnWaiting: true }).pipe(
        Effect.timeout("10 seconds"),
        Effect.orElseSucceed(() => null),
      ),
    );
    const gate = evaluatePullRequestShipGate({ loading: false, failed: detail === null, detail });
    return gate.ok ? { ok: true } : { ok: false, reason: nitroGateLabel(gate.code, m) };
  };

  return { liveByEntryId, revalidatePullRequest };
}

function NitroCheckbox({
  state,
  accessibilityLabel,
  onPress,
}: {
  readonly state: "none" | "some" | "all";
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      layout={{
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        layout={{
          width: 20,
          height: 20,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1.5,
        }}
        style={{
          cornerRadius: 5,
          background: state === "none" ? theme.screen : theme.primary,
          borderColor: state === "none" ? theme.muted : theme.primary,
        }}
      >
        {state === "all" ? (
          <Icon name="checkmark" size={11} color={theme.primaryForeground} />
        ) : state === "some" ? (
          <Icon name="minus" size={11} color={theme.primaryForeground} />
        ) : null}
      </View>
      <MenuOverlay
        items={[]}
        onSelect={() => {}}
        accessibilityTitle={accessibilityLabel}
        onPress={onPress}
      />
    </View>
  );
}

/** Collapsed/expanded batch disclosure row for Nitro UI with 44pt targets and tri-state Select all. */
export function InboxNitroBatchHeaderRow(props: {
  readonly batch: ForkInboxRequestBatch<ForkInboxEntry> | ForkInboxUpdateBatch;
  readonly bots: InboxBots;
  readonly open: boolean;
  readonly selectAllState: "none" | "some" | "all";
  readonly onToggleOpen: () => void;
  readonly onToggleSelectAll: () => void;
}) {
  const { batch, bots, open, selectAllState } = props;
  const m = useMessages();
  const theme = useTheme();
  const count = batch.kind === "updates" ? batch.updates.length : batch.entries.length;
  const firstTitle =
    batch.kind === "updates" ? (batch.updates[0]?.text ?? "") : (batch.entries[0]?.title ?? "");
  const remaining = Math.max(0, count - 1);
  const label =
    batch.sources.length === 1
      ? bots.name(batch.sources[0]!)
      : batch.kind === "pr"
        ? m(msg("Pull requests"))
        : m(msg("Good to know"));
  const iconCount = Math.min(2, batch.sources.length);

  return (
    <View
      layout={{ flexDirection: "row", alignItems: "center", paddingRight: 12 }}
      style={{
        background: open ? themeColorWithAlpha(theme.foreground, 0.05) : theme.screen,
      }}
    >
      <Pressable
        onPress={props.onToggleOpen}
        layout={{
          minHeight: 44,
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingLeft: 16,
          paddingRight: 8,
          paddingVertical: 8,
        }}
      >
        <Icon name={open ? "chevron.down" : "chevron.right"} size={11} color={theme.muted} />
        <View layout={{ flexDirection: "row", alignItems: "center" }}>
          <Icon
            name={
              batch.kind === "pr"
                ? "arrow.triangle.pull"
                : batch.kind === "updates"
                  ? "bubble.left"
                  : "square.3.layers.3d"
            }
            size={16}
            color={theme.iconMuted}
          />
          {iconCount > 1 ? (
            <View
              layout={{ marginLeft: -6, padding: 1 }}
              style={{ background: theme.screen, cornerRadius: 8 }}
            >
              <Icon
                name={batch.kind === "pr" ? "arrow.triangle.pull" : "bubble.left"}
                size={12}
                color={theme.iconMuted}
              />
            </View>
          ) : null}
        </View>
        <View layout={{ flex: 1, minWidth: 0 }}>
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text
              fontSize={16}
              lineHeight={21}
              fontWeight="medium"
              color={theme.foreground}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {label}
            </Text>
            <Text fontSize={14} color={theme.muted}>
              {String(count)}
            </Text>
          </View>
          {!open && firstTitle ? (
            <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text
                fontSize={14}
                lineHeight={19}
                color={theme.muted}
                numberOfLines={1}
                layout={{ flex: 1 }}
              >
                {firstTitle}
              </Text>
              {remaining > 0 ? (
                <Text fontSize={14} color={theme.muted}>
                  {`+${remaining}`}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </Pressable>
      {open ? (
        <View
          layout={{
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 8,
          }}
        >
          <View
            layout={{
              width: 18,
              height: 18,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1.5,
            }}
            style={{
              cornerRadius: 4,
              background: selectAllState === "none" ? theme.screen : theme.primary,
              borderColor: selectAllState === "none" ? theme.muted : theme.primary,
            }}
          >
            {selectAllState === "all" ? (
              <Icon name="checkmark" size={10} color={theme.primaryForeground} />
            ) : selectAllState === "some" ? (
              <Icon name="minus" size={10} color={theme.primaryForeground} />
            ) : null}
          </View>
          <Text fontSize={13} color={theme.muted}>
            {m(msg("Select all"))}
          </Text>
          <MenuOverlay
            items={[]}
            onSelect={() => {}}
            accessibilityTitle={m(msg`Select all in ${{ label }}`)}
            onPress={props.onToggleSelectAll}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Checkable entry row inside an expanded Nitro UI batch with independent 44pt targets. */
export function InboxNitroBatchEntryRow(props: {
  readonly entry: ForkInboxEntry;
  readonly batchKind: "decision" | "pr";
  readonly bots: InboxBots;
  readonly checked: boolean;
  readonly prLive?: ForkInboxPullRequestLiveState | undefined;
  readonly onToggleCheck: () => void;
  readonly onOpen: (entry: ForkInboxEntry) => void;
}) {
  const { entry, batchKind, checked } = props;
  const m = useMessages();
  const theme = useTheme();
  const pr = entry.batchPullRequest;
  const gate = batchKind === "pr" ? evaluatePullRequestShipGate(props.prLive) : null;
  const bot = props.bots.name(forkInboxBotKey(entry));

  return (
    <View
      layout={{ flexDirection: "row", alignItems: "center", paddingLeft: 12, paddingRight: 16 }}
      style={{
        background: checked ? themeColorWithAlpha(theme.primary, 0.08) : theme.screen,
      }}
    >
      <NitroCheckbox
        state={checked ? "all" : "none"}
        accessibilityLabel={m(msg`Select ${{ title: entry.title }}`)}
        onPress={props.onToggleCheck}
      />
      <Pressable
        onPress={() => props.onOpen(entry)}
        layout={{
          minHeight: 44,
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingVertical: 8,
        }}
      >
        <InboxKindIcon category={entry.category} via={entry.via} />
        <View layout={{ flex: 1, minWidth: 0 }}>
          <Text fontSize={16} lineHeight={21} fontWeight="medium" color={theme.foreground}>
            {entry.title}
          </Text>
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
            {batchKind === "pr" && pr ? (
              <View
                layout={{
                  flex: 1,
                  minWidth: 0,
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <Text
                  fontSize={13}
                  color={theme.muted}
                  numberOfLines={1}
                  layout={{ flexShrink: 1 }}
                >
                  {pr.repository}
                </Text>
                <Text
                  fontSize={13}
                  fontWeight="medium"
                  color={theme.muted}
                  numberOfLines={1}
                  layout={{ flexShrink: 0 }}
                >
                  {`#${pr.number}`}
                </Text>
              </View>
            ) : (
              <Text fontSize={14} color={theme.muted} numberOfLines={1} layout={{ flex: 1 }}>
                {bot}
              </Text>
            )}
            {gate ? (
              <Text
                fontSize={13}
                color={gate.ok ? theme.online : theme.muted}
                numberOfLines={1}
                layout={{ flexShrink: 0 }}
              >
                {gate.ok ? m(msg("Ready")) : nitroGateLabel(gate.code, m)}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>
    </View>
  );
}

/** Checkable update row inside an expanded Nitro UI updates batch. */
export function InboxNitroBatchUpdateRow(props: {
  readonly update: ForkInboxUpdateEntry;
  readonly bots: InboxBots;
  readonly checked: boolean;
  readonly onToggleCheck: () => void;
  readonly onOpen: () => void;
}) {
  const { update, checked } = props;
  const m = useMessages();
  const theme = useTheme();
  const bot = props.bots.name(forkInboxBotKey(update));
  return (
    <View
      layout={{ flexDirection: "row", alignItems: "center", paddingLeft: 12, paddingRight: 16 }}
      style={{
        background: checked ? themeColorWithAlpha(theme.primary, 0.08) : theme.screen,
      }}
    >
      <NitroCheckbox
        state={checked ? "all" : "none"}
        accessibilityLabel={m(msg`Select ${{ title: update.text }}`)}
        onPress={props.onToggleCheck}
      />
      <Pressable
        onPress={props.onOpen}
        layout={{ minHeight: 44, flex: 1, justifyContent: "center", paddingVertical: 8 }}
      >
        <Text
          fontSize={14}
          lineHeight={20}
          fontWeight="medium"
          color={theme.foreground}
          numberOfLines={2}
        >
          {update.text}
        </Text>
        <Text fontSize={13} color={theme.muted} numberOfLines={1}>
          {bot}
        </Text>
      </Pressable>
    </View>
  );
}

/** Docked batch action bar for Nitro UI above safe area / keyboard. */
export function InboxNitroBatchBar(props: {
  readonly batch: ForkInboxRequestBatch<ForkInboxEntry> | ForkInboxUpdateBatch;
  readonly selectedEntries: readonly ForkInboxEntry[];
  readonly selectedUpdates: readonly ForkInboxUpdateEntry[];
  readonly bots: InboxBots;
  readonly nowMs: number;
  readonly prLiveByEntryId: ReadonlyMap<string, ForkInboxPullRequestLiveState>;
  readonly askDraft: NitroBatchAskDraft;
  readonly onAskDraftChange: (draft: NitroBatchAskDraft) => void;
  readonly onClear: () => void;
  readonly onAnswer: (optionLabel: string) => void;
  readonly onShipPullRequests: (shipLabel: string) => void;
  readonly onSnoozePreset: (snoozedUntil: string) => void;
  readonly onDismiss: () => void;
  readonly onMarkUpdatesRead: () => void;
  readonly onUpdatesLess: () => void;
  readonly onAskSubmit: (text: string) => void;
}) {
  const { batch, selectedEntries, selectedUpdates, bots, nowMs, askDraft } = props;
  const m = useMessages();
  const theme = useTheme();
  const { uiFonts } = useAppearanceTypography();
  const enterBehavior = useAtomValue(preferencesAtom, (prefs) => prefs.composerEnterBehavior);
  const input = useRef<ComposerEditorHandle | null>(null);
  const displayed = useRef(askDraft.text);
  const [scopeConfirmedSig, setScopeConfirmedSig] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (displayed.current === askDraft.text) return;
    displayed.current = askDraft.text;
    input.current?.setDocument(
      {
        text: askDraft.text,
        selectionStart: askDraft.text.length,
        selectionEnd: askDraft.text.length,
      },
      [],
    );
  }, [askDraft.text]);

  const totalCount = batch.kind === "updates" ? batch.updates.length : batch.entries.length;
  const selectedCount = batch.kind === "updates" ? selectedUpdates.length : selectedEntries.length;
  if (selectedCount === 0) return null;

  const askTargets =
    batch.kind === "updates"
      ? updateBatchAskTargets(selectedUpdates)
      : requestBatchAskTargets(selectedEntries);
  const askScope = describeBatchAskScope(askTargets);
  const scopeChanged =
    askDraft.open &&
    askDraft.text.trim().length > 0 &&
    askDraft.scopeSignature !== null &&
    askDraft.scopeSignature !== askScope.signature &&
    scopeConfirmedSig !== askScope.signature;

  const askPlaceholder =
    askScope.botKeys.length === 1
      ? m(msg`Ask ${{ bot: bots.name(askScope.botKeys[0]!) }}`)
      : m(msg("Ask selected"));
  const sendLabel = askScope.isSingleThread
    ? m(msg`Send to ${{ count: String(askScope.count) }}`)
    : m(msg`Send to ${{ count: String(askScope.count) }} separately`);

  const allSelected = selectedCount === totalCount;
  const commonOptions =
    batch.kind === "decision" ? commonBatchDecisionOptions(selectedEntries) : [];
  const primaryOption = commonOptions[0] ?? null;
  const extraOptions = commonOptions.slice(1);
  const prShip =
    batch.kind === "pr"
      ? evaluateBatchPullRequestShip(selectedEntries, props.prLiveByEntryId)
      : null;
  const canDismiss = batch.kind !== "updates" && canBatchDismissEntries(selectedEntries);
  const canSnooze = batch.kind !== "updates" && canBatchSnoozeEntries(selectedEntries, nowMs);

  const formatOption = (option: string) =>
    allSelected
      ? m(msg`${{ option }} all ${{ count: String(totalCount) }}`)
      : m(
          msg`${{ option }} ${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }}`,
        );

  const inHourIso = new Date(nowMs + 60 * 60_000).toISOString();
  const tomorrowIso = new Date(nowMs + 24 * 60 * 60_000).toISOString();

  const actionsGroup = m(msg("More batch actions"));
  const overflowItems = [
    ...extraOptions.map((option) => ({
      id: `opt:${option}`,
      title: formatOption(option),
      on: false,
      group: actionsGroup,
    })),
    ...(canSnooze
      ? [
          { id: "snooze:1h", title: m(msg("Snooze 1 hour")), on: false, group: actionsGroup },
          {
            id: "snooze:tomorrow",
            title: m(msg("Snooze until tomorrow")),
            on: false,
            group: actionsGroup,
          },
        ]
      : []),
    ...(batch.kind === "updates"
      ? [{ id: "less", title: m(msg("Less like this")), on: false, group: actionsGroup }]
      : []),
    ...(canDismiss
      ? [{ id: "dismiss", title: m(msg("Dismiss")), on: false, group: actionsGroup }]
      : []),
    { id: "clear", title: m(msg("Clear selection")), on: false, group: actionsGroup },
  ];

  const submitAsk = () => {
    const trimmed = askDraft.text.trim();
    if (!trimmed) return;
    if (scopeChanged) {
      setScopeConfirmedSig(askScope.signature);
      props.onAskDraftChange({ ...askDraft, scopeSignature: askScope.signature });
      return;
    }
    dismissKeyboard();
    props.onAskSubmit(trimmed);
  };

  return (
    <View layout={{ paddingHorizontal: 12, paddingBottom: 8 }}>
      <GlassSurface
        cornerRadius={20}
        layout={{ paddingHorizontal: 12, paddingVertical: 8, gap: 6 }}
      >
        {askDraft.open ? (
          <>
            {scopeChanged ? (
              <Text fontSize={13} color={theme.warning}>
                {m(
                  msg`Selection changed (${{ count: String(askScope.count) }} selected). Tap again to confirm.`,
                )}
              </Text>
            ) : null}
            <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <ComposerEditor
                layout={{ flex: 1, height: 44 }}
                placeholder={askPlaceholder}
                textColor={theme.foreground}
                placeholderColor={theme.secondary}
                fontSize={16}
                font={uiFonts.regular}
                lineHeight={22}
                contentInsetVertical={11}
                editable
                scrollEnabled={false}
                enterBehavior={enterBehavior}
                submitTitle={sendLabel}
                alternateSubmitTitle={sendLabel}
                textPasteThresholdBytes={0}
                maxInputChars={PROVIDER_SEND_TURN_MAX_INPUT_CHARS}
                onAttach={(handle) => {
                  input.current = handle;
                  handle.setDocument(
                    {
                      text: askDraft.text,
                      selectionStart: askDraft.text.length,
                      selectionEnd: askDraft.text.length,
                    },
                    [],
                  );
                  return () => {
                    input.current = null;
                  };
                }}
                onChange={(change) => {
                  displayed.current = change.text;
                  props.onAskDraftChange({
                    open: true,
                    text: change.text,
                    scopeSignature: askDraft.scopeSignature ?? askScope.signature,
                  });
                }}
                onPasteImages={() => {}}
                onSelectionChange={() => {}}
                onContentSizeChange={() => {}}
                onSubmit={submitAsk}
              />
              <View
                layout={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                style={{
                  background: theme.primary,
                  cornerRadius: 22,
                  opacity: askDraft.text.trim().length === 0 ? 0.45 : 1,
                }}
              >
                <Text fontSize={14} fontWeight="medium" color={theme.primaryForeground}>
                  {scopeChanged ? m(msg("Confirm selection")) : sendLabel}
                </Text>
                <MenuOverlay
                  items={[]}
                  onSelect={() => {}}
                  accessibilityTitle={scopeChanged ? m(msg("Confirm selection")) : sendLabel}
                  onPress={submitAsk}
                />
              </View>
              <View
                layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
              >
                <Icon name="xmark" size={14} color={theme.muted} />
                <MenuOverlay
                  items={[]}
                  onSelect={() => {}}
                  accessibilityTitle={m(msg("Close ask bar"))}
                  onPress={() => props.onAskDraftChange({ ...askDraft, open: false })}
                />
              </View>
            </View>
          </>
        ) : (
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {batch.kind === "decision" && primaryOption ? (
              <View
                layout={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                style={{ background: theme.primary, cornerRadius: 22 }}
              >
                <Text fontSize={14} fontWeight="medium" color={theme.primaryForeground}>
                  {formatOption(primaryOption)}
                </Text>
                <MenuOverlay
                  items={[]}
                  onSelect={() => {}}
                  accessibilityTitle={formatOption(primaryOption)}
                  onPress={() => props.onAnswer(primaryOption)}
                />
              </View>
            ) : null}
            {batch.kind === "pr" && prShip?.allowed ? (
              <View
                layout={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                style={{ background: theme.primary, cornerRadius: 22 }}
              >
                <Text fontSize={14} fontWeight="medium" color={theme.primaryForeground}>
                  {allSelected
                    ? m(msg`Ship all ${{ count: String(totalCount) }}`)
                    : m(
                        msg`Ship ${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }}`,
                      )}
                </Text>
                <MenuOverlay
                  items={[]}
                  onSelect={() => {}}
                  accessibilityTitle={m(msg("Ship pull requests"))}
                  onPress={() => props.onShipPullRequests(prShip.shipLabel)}
                />
              </View>
            ) : batch.kind === "pr" && prShip && !prShip.allowed ? (
              <Text fontSize={13} color={theme.muted} numberOfLines={1} layout={{ flexShrink: 1 }}>
                {nitroGateLabel(prShip.code, m)}
              </Text>
            ) : null}
            {batch.kind === "updates" ? (
              <View
                layout={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                style={{ background: theme.primary, cornerRadius: 22 }}
              >
                <Text fontSize={14} fontWeight="medium" color={theme.primaryForeground}>
                  {allSelected
                    ? m(msg`Got it, all ${{ count: String(totalCount) }}`)
                    : m(
                        msg`Got it (${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }})`,
                      )}
                </Text>
                <MenuOverlay
                  items={[]}
                  onSelect={() => {}}
                  accessibilityTitle={m(msg("Mark updates read"))}
                  onPress={props.onMarkUpdatesRead}
                />
              </View>
            ) : null}
            <View
              layout={{
                minHeight: 44,
                paddingHorizontal: 14,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 1,
              }}
              style={{ background: theme.screen, borderColor: theme.border, cornerRadius: 22 }}
            >
              <Text fontSize={14} fontWeight="medium" color={theme.foreground}>
                {m(msg("Ask"))}
              </Text>
              <MenuOverlay
                items={[]}
                onSelect={() => {}}
                accessibilityTitle={m(msg("Ask"))}
                onPress={() =>
                  props.onAskDraftChange({
                    open: true,
                    text: askDraft.text,
                    scopeSignature: askDraft.scopeSignature ?? askScope.signature,
                  })
                }
              />
            </View>
            <View layout={{ flex: 1 }} />
            <View
              layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
            >
              <Icon name="ellipsis" size={16} color={theme.muted} />
              <MenuOverlay
                items={overflowItems}
                accessibilityTitle={m(msg("More batch actions"))}
                onSelect={(id) => {
                  if (id === "clear") props.onClear();
                  else if (id === "dismiss") props.onDismiss();
                  else if (id === "less") props.onUpdatesLess();
                  else if (id === "snooze:1h") props.onSnoozePreset(inHourIso);
                  else if (id === "snooze:tomorrow") props.onSnoozePreset(tomorrowIso);
                  else if (id.startsWith("opt:")) props.onAnswer(id.slice(4));
                }}
              />
            </View>
          </View>
        )}
      </GlassSurface>
    </View>
  );
}

/** Exposes every unexpired Undo independently and every partial failure with Retry on Nitro UI. */
export function InboxNitroBatchStatusStack() {
  const m = useMessages();
  const theme = useTheme();
  const session = useAtomValue(inboxSession.stateAtom);
  const pending = session.pending
    .filter((item) => item.kind !== "less" || item.summary !== undefined)
    .toReversed();
  const partials = session.partialFailures;
  if (pending.length === 0 && partials.length === 0) return null;

  return (
    <View layout={{ gap: 6, paddingHorizontal: 12, paddingBottom: 8 }}>
      {partials.map((failure) => (
        <GlassSurface
          key={failure.id}
          cornerRadius={16}
          layout={{
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 6,
          }}
        >
          <View layout={{ flex: 1, minWidth: 0 }}>
            <Text fontSize={14} fontWeight="medium" color={theme.danger} numberOfLines={1}>
              {failure.summary}
            </Text>
            {failure.error ? (
              <Text fontSize={12} color={theme.muted} numberOfLines={2}>
                {failure.error}
              </Text>
            ) : null}
          </View>
          <View
            layout={{
              minHeight: 36,
              paddingHorizontal: 12,
              alignItems: "center",
              justifyContent: "center",
            }}
            style={{ background: theme.subtle, cornerRadius: 18 }}
          >
            <Text fontSize={14} fontWeight="medium" color={theme.foreground}>
              {m(msg("Retry"))}
            </Text>
            <MenuOverlay
              items={[]}
              onSelect={() => {}}
              accessibilityTitle={m(msg("Retry"))}
              onPress={() => void inboxSession.retryPartial(failure.id)}
            />
          </View>
          <View layout={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}>
            <Icon name="xmark" size={12} color={theme.muted} />
            <MenuOverlay
              items={[]}
              onSelect={() => {}}
              accessibilityTitle={m(msg("Dismiss failure"))}
              onPress={() => inboxSession.dismissPartial(failure.id)}
            />
          </View>
        </GlassSurface>
      ))}
      {pending.map((item) => (
        <GlassSurface
          key={item.id}
          cornerRadius={16}
          layout={{
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 6,
          }}
        >
          <Text
            fontSize={14}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={1}
            layout={{ flex: 1 }}
          >
            {item.summary ?? (item.held ? m(msg("Waiting to send")) : item.label)}
          </Text>
          <View
            layout={{
              minHeight: 36,
              paddingHorizontal: 12,
              alignItems: "center",
              justifyContent: "center",
            }}
            style={{ background: theme.subtle, cornerRadius: 18 }}
          >
            <Text fontSize={14} fontWeight="medium" color={theme.foreground}>
              {m(msg("Undo"))}
            </Text>
            <MenuOverlay
              items={[]}
              onSelect={() => {}}
              accessibilityTitle={m(msg("Undo"))}
              onPress={() => inboxSession.undoById(item.id)}
            />
          </View>
        </GlassSurface>
      ))}
    </View>
  );
}
