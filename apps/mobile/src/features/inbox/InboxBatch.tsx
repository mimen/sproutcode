import { useAtomValue } from "@effect/atom-react";
import {
  canBatchDismissEntries,
  canBatchSnoozeEntries,
  commonBatchDecisionOptions,
  describeBatchAskScope,
  editBatchAskDraft,
  EMPTY_BATCH_ASK_DRAFT,
  EMPTY_BATCH_SELECTION,
  evaluateBatchPullRequestShip,
  evaluatePullRequestShipGate,
  type ForkInboxBatchAskDraft,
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
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Effect from "effect/Effect";
import { useGT } from "gt-react-native";
import { useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { RowPressable } from "../../components/ui/RowPressable";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { cn } from "../../lib/cn";
import { appAtomRegistry } from "../../state/atom-registry";
import { useProjects } from "../../state/entities";
import { type InboxBots } from "../../state/fork-inbox-list";
import { composerPullRequests } from "../../state/pull-requests";
import { environmentServerConfigsAtom } from "../../state/server";
import { environmentThreadShells } from "../../state/threads";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import { pullRequestTarget } from "../pull-requests/usePullRequestDiff";
import { InboxKindIcon } from "./InboxFacts";

export type MobileBatchAskDraft = ForkInboxBatchAskDraft;

export const EMPTY_MOBILE_ASK_DRAFT: MobileBatchAskDraft = EMPTY_BATCH_ASK_DRAFT;

interface MobileInboxBatchState {
  readonly scopeKey: string;
  readonly expandedBatches: ReadonlySet<string>;
  readonly selection: ForkInboxBatchSelection;
  readonly activeBatchId: string | null;
  readonly askDrafts: Readonly<Record<string, MobileBatchAskDraft>>;
}

const INITIAL_MOBILE_BATCH_STATE: MobileInboxBatchState = {
  scopeKey: "",
  expandedBatches: new Set(),
  selection: EMPTY_BATCH_SELECTION,
  activeBatchId: null,
  askDrafts: {},
};

/** Kept in an atom so pushing InboxItemScreen and pressing Back preserves batch expansion, selection, and Ask draft. */
export const mobileInboxBatchStateAtom = Atom.make(INITIAL_MOBILE_BATCH_STATE).pipe(Atom.keepAlive);

function prGateLabel(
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
  gt: ReturnType<typeof useGT>,
): string {
  switch (code) {
    case "loading":
      return gt`Checking PR status…`;
    case "unavailable":
      return gt`PR status unavailable`;
    case "closed":
      return gt`PR closed`;
    case "draft":
      return gt`Draft PR`;
    case "conflicts":
      return gt`Merge conflicts`;
    case "unmergeable":
      return gt`Not mergeable`;
    case "checks-failed":
      return gt`Checks failed`;
    case "checks-running":
      return gt`Checks running`;
    case "checks-missing":
      return gt`Required checks pending`;
    case "ambiguous-label":
      return gt`Multiple ship options`;
  }
}

export function useMobileInboxBatchPullRequests(entries: readonly ForkInboxEntry[]) {
  const gt = useGT();
  const projects = useProjects();
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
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
          composerPullRequests.detail(
            pullRequestTarget({
              environmentId: target.environmentId,
              ...target.reference,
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
    if (!target) return { ok: false, reason: gt`PR status unavailable` };
    const atom = pullRequestHostAnswer(
      composerPullRequests.detail(
        pullRequestTarget({
          environmentId: target.environmentId,
          ...target.reference,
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
    return gate.ok ? { ok: true } : { ok: false, reason: prGateLabel(gate.code, gt) };
  };

  return { liveByEntryId, revalidatePullRequest };
}

function MobileCheckbox({
  state,
  accessibilityLabel,
  onPress,
}: {
  readonly state: "none" | "some" | "all";
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: state === "some" ? "mixed" : state === "all" }}
      onPress={onPress}
      className="h-11 w-11 items-center justify-center active:opacity-60"
    >
      <View
        className={cn(
          "h-5 w-5 items-center justify-center rounded-[5px] border",
          state === "none" ? "border-foreground-muted bg-screen" : "border-primary bg-primary",
        )}
      >
        {state === "all" ? (
          <SymbolView
            name="checkmark"
            size={11}
            weight="bold"
            tintColorClassName="accent-primary-foreground"
          />
        ) : state === "some" ? (
          <SymbolView
            name="minus"
            size={11}
            weight="bold"
            tintColorClassName="accent-primary-foreground"
          />
        ) : null}
      </View>
    </Pressable>
  );
}

/** Collapsed/expanded batch disclosure row with 44pt targets and tri-state Select all when expanded. */
export function InboxBatchHeaderRow(props: {
  readonly batch: ForkInboxRequestBatch<ForkInboxEntry> | ForkInboxUpdateBatch;
  readonly bots: InboxBots;
  readonly open: boolean;
  readonly selectAllState: "none" | "some" | "all";
  readonly onToggleOpen: () => void;
  readonly onToggleSelectAll: () => void;
}) {
  const { batch, bots, open, selectAllState } = props;
  const gt = useGT();
  const count = batch.kind === "updates" ? batch.updates.length : batch.entries.length;
  const firstTitle =
    batch.kind === "updates" ? (batch.updates[0]?.text ?? "") : (batch.entries[0]?.title ?? "");
  const remaining = Math.max(0, count - 1);
  const label =
    batch.sources.length === 1
      ? bots.name(batch.sources[0]!)
      : batch.kind === "pr"
        ? gt`Pull requests`
        : gt`Good to know`;
  const iconCount = Math.min(2, batch.sources.length);

  return (
    <View className={cn("flex-row items-center pr-3", open && "bg-subtle/60")}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${label} ${count}`}
        onPress={props.onToggleOpen}
        className="min-h-[44px] flex-1 flex-row items-center gap-2.5 pl-4 pr-2 py-2 active:opacity-60"
      >
        <SymbolView
          name={open ? "chevron.down" : "chevron.right"}
          size={11}
          weight="semibold"
          tintColorClassName="accent-foreground-muted"
        />
        <View className="flex-row items-center">
          <SymbolView
            name={
              batch.kind === "pr"
                ? PullRequestGlyph.pullRequest
                : batch.kind === "updates"
                  ? "bubble.left"
                  : PullRequestGlyph.stack
            }
            size={16}
            weight="medium"
            tintColorClassName="accent-icon-muted"
          />
          {iconCount > 1 ? (
            <View className="-ml-1.5 rounded-full bg-screen p-0.5">
              <SymbolView
                name={batch.kind === "pr" ? PullRequestGlyph.pullRequest : "bubble.left"}
                size={12}
                weight="medium"
                tintColorClassName="accent-icon-muted"
              />
            </View>
          ) : null}
        </View>
        <View className="min-w-0 flex-1">
          <View className="flex-row items-center gap-1.5">
            <AppText
              numberOfLines={1}
              textRole="body"
              className="shrink font-t3-medium text-foreground"
            >
              {label}
            </AppText>
            <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
              {String(count)}
            </AppText>
          </View>
          {!open && firstTitle ? (
            <View className="flex-row items-center gap-1.5">
              <AppText
                numberOfLines={1}
                textRole="footnote"
                className="min-w-0 flex-1 text-foreground-muted"
              >
                {firstTitle}
              </AppText>
              {remaining > 0 ? (
                <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
                  {`+${remaining}`}
                </AppText>
              ) : null}
            </View>
          ) : null}
        </View>
      </Pressable>
      {open ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={gt`Select all in ${{ label }}`}
          accessibilityState={{
            checked: selectAllState === "some" ? "mixed" : selectAllState === "all",
          }}
          onPress={props.onToggleSelectAll}
          className="min-h-[44px] flex-row items-center gap-1.5 px-2 active:opacity-60"
        >
          <View
            className={cn(
              "h-4.5 w-4.5 items-center justify-center rounded-[4px] border",
              selectAllState === "none"
                ? "border-foreground-muted bg-screen"
                : "border-primary bg-primary",
            )}
          >
            {selectAllState === "all" ? (
              <SymbolView
                name="checkmark"
                size={10}
                weight="bold"
                tintColorClassName="accent-primary-foreground"
              />
            ) : selectAllState === "some" ? (
              <SymbolView
                name="minus"
                size={10}
                weight="bold"
                tintColorClassName="accent-primary-foreground"
              />
            ) : null}
          </View>
          <AppText textRole="footnote" className="text-foreground-muted">
            {gt`Select all`}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Checkable entry row inside an expanded batch with independent 44pt checkbox target. */
export function InboxBatchEntryItemRow(props: {
  readonly entry: ForkInboxEntry;
  readonly batchKind: "decision" | "pr";
  readonly bots: InboxBots;
  readonly checked: boolean;
  readonly prLive?: ForkInboxPullRequestLiveState | undefined;
  readonly onToggleCheck: () => void;
  readonly onOpen: (entry: ForkInboxEntry) => void;
}) {
  const { entry, batchKind, checked } = props;
  const gt = useGT();
  const pr = entry.batchPullRequest;
  const gate = batchKind === "pr" ? evaluatePullRequestShipGate(props.prLive) : null;
  const bot = props.bots.name(forkInboxBotKey(entry));

  return (
    <View className={cn("flex-row items-center pl-3 pr-4", checked && "bg-primary/10")}>
      <MobileCheckbox
        state={checked ? "all" : "none"}
        accessibilityLabel={gt`Select ${{ title: entry.title }}`}
        onPress={props.onToggleCheck}
      />
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={[entry.title, bot].join(", ")}
        onPress={() => props.onOpen(entry)}
        className="min-h-[44px] flex-1 justify-center py-2 pr-1 active:opacity-60"
      >
        <View className="flex-row items-center gap-2">
          <InboxKindIcon category={entry.category} via={entry.via} />
          <View className="min-w-0 flex-1">
            <AppText textRole="body" className="font-t3-medium text-foreground">
              {entry.title}
            </AppText>
            <View className="mt-0.5 flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
              {batchKind === "pr" && pr ? (
                <View className="min-w-0 flex-1 flex-row items-center">
                  <AppText
                    numberOfLines={1}
                    textRole="footnote"
                    className="shrink text-foreground-muted"
                  >
                    {pr.repository}
                  </AppText>
                  <AppText
                    textRole="footnote"
                    className="shrink-0 font-t3-medium text-foreground-muted"
                  >
                    {`#${pr.number}`}
                  </AppText>
                </View>
              ) : (
                <AppText
                  numberOfLines={1}
                  textRole="footnote"
                  className="min-w-0 flex-1 text-foreground-muted"
                >
                  {bot}
                </AppText>
              )}
              {gate ? (
                <AppText
                  textRole="footnote"
                  className={cn(
                    "shrink-0",
                    gate.ok ? "text-adaptive-emerald-600-400" : "text-foreground-muted",
                  )}
                >
                  {gate.ok ? gt`Ready` : prGateLabel(gate.code, gt)}
                </AppText>
              ) : null}
            </View>
          </View>
        </View>
      </RowPressable>
    </View>
  );
}

/** Checkable update row inside an expanded Good to know batch. */
export function InboxBatchUpdateItemRow(props: {
  readonly update: ForkInboxUpdateEntry;
  readonly bots: InboxBots;
  readonly checked: boolean;
  readonly onToggleCheck: () => void;
  readonly onOpen: () => void;
}) {
  const { update, checked } = props;
  const gt = useGT();
  const bot = props.bots.name(forkInboxBotKey(update));
  return (
    <View className={cn("flex-row items-center pl-3 pr-4", checked && "bg-primary/10")}>
      <MobileCheckbox
        state={checked ? "all" : "none"}
        accessibilityLabel={gt`Select ${{ title: update.text }}`}
        onPress={props.onToggleCheck}
      />
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={[update.text, bot].join(", ")}
        onPress={props.onOpen}
        className="min-h-[44px] flex-1 justify-center py-2 pr-1 active:opacity-60"
      >
        <AppText numberOfLines={2} textRole="footnote" className="font-t3-medium text-foreground">
          {update.text}
        </AppText>
        <AppText numberOfLines={1} textRole="footnote" className="text-foreground-muted">
          {bot}
        </AppText>
      </RowPressable>
    </View>
  );
}

/** Docked batch action bar above safe area / keyboard on phones with overflow menu and Ask mode. */
export function InboxMobileBatchBar(props: {
  readonly batch: ForkInboxRequestBatch<ForkInboxEntry> | ForkInboxUpdateBatch;
  readonly selectedEntries: readonly ForkInboxEntry[];
  readonly selectedUpdates: readonly ForkInboxUpdateEntry[];
  readonly bots: InboxBots;
  readonly nowMs: number;
  readonly bottomInset: number;
  readonly prLiveByEntryId: ReadonlyMap<string, ForkInboxPullRequestLiveState>;
  readonly askDraft: MobileBatchAskDraft;
  readonly onAskDraftChange: (draft: MobileBatchAskDraft) => void;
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
  const gt = useGT();
  const { colors } = useControlTheme();
  const [scopeConfirmedSig, setScopeConfirmedSig] = useState<string | null>(null);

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
      ? gt`Ask ${{ bot: bots.name(askScope.botKeys[0]!) }}`
      : gt`Ask selected`;
  const sendLabel = askScope.isSingleThread
    ? gt`Send to ${{ count: String(askScope.count) }}`
    : gt`Send to ${{ count: String(askScope.count) }} separately`;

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
      ? gt`${{ option }} all ${{ count: String(totalCount) }}`
      : gt`${{ option }} ${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }}`;

  const tomorrowIso = new Date(nowMs + 24 * 60 * 60_000).toISOString();
  const inHourIso = new Date(nowMs + 60 * 60_000).toISOString();

  const overflowActions = [
    ...extraOptions.map((option) => ({ id: `opt:${option}`, title: formatOption(option) })),
    ...(canSnooze
      ? [
          { id: "snooze:1h", title: gt`Snooze 1 hour` },
          { id: "snooze:tomorrow", title: gt`Snooze until tomorrow` },
        ]
      : []),
    ...(batch.kind === "updates" ? [{ id: "less", title: gt`Less like this` }] : []),
    ...(canDismiss ? [{ id: "dismiss", title: gt`Dismiss` }] : []),
    { id: "clear", title: gt`Clear selection` },
  ];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{ paddingBottom: props.bottomInset }}
    >
      <View className="mx-3 mb-2 rounded-2xl border border-border bg-card px-3 py-2">
        {askDraft.open ? (
          <View className="gap-1.5">
            {scopeChanged ? (
              <AppText textRole="footnote" className="text-warning-foreground">
                {gt`Selection changed (${{ count: String(askScope.count) }} selected). Confirm selection before sending.`}
              </AppText>
            ) : null}
            <View className="flex-row items-center gap-2">
              <TextInput
                autoFocus
                value={askDraft.text}
                placeholder={askPlaceholder}
                placeholderTextColor={colors["--color-foreground-muted"]}
                onChangeText={(text) =>
                  props.onAskDraftChange(editBatchAskDraft(askDraft, text, askScope.signature))
                }
                returnKeyType="send"
                onSubmitEditing={() => {
                  const trimmed = askDraft.text.trim();
                  if (!trimmed) return;
                  if (scopeChanged) {
                    setScopeConfirmedSig(askScope.signature);
                    props.onAskDraftChange({
                      open: askDraft.open,
                      text: askDraft.text,
                      scopeSignature: askScope.signature,
                    });
                    return;
                  }
                  props.onAskSubmit(trimmed);
                }}
                style={{
                  flex: 1,
                  minHeight: 44,
                  color: colors["--color-foreground"],
                  fontSize: 15,
                }}
              />
              <Pressable
                accessibilityRole="button"
                disabled={askDraft.text.trim().length === 0}
                onPress={() => {
                  const trimmed = askDraft.text.trim();
                  if (!trimmed) return;
                  if (scopeChanged) {
                    setScopeConfirmedSig(askScope.signature);
                    props.onAskDraftChange({
                      open: askDraft.open,
                      text: askDraft.text,
                      scopeSignature: askScope.signature,
                    });
                    return;
                  }
                  props.onAskSubmit(trimmed);
                }}
                className={cn(
                  "min-h-[44px] items-center justify-center rounded-full bg-primary px-3.5",
                  askDraft.text.trim().length === 0 && "opacity-45",
                )}
              >
                <AppText textRole="footnote" className="font-t3-medium text-primary-foreground">
                  {scopeChanged ? gt`Confirm selection` : sendLabel}
                </AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Close ask bar`}
                onPress={() => props.onAskDraftChange({ ...askDraft, open: false })}
                className="h-11 w-11 items-center justify-center"
              >
                <SymbolView
                  name="xmark"
                  size={14}
                  weight="semibold"
                  tintColorClassName="accent-foreground-muted"
                />
              </Pressable>
            </View>
          </View>
        ) : (
          <View className="flex-row items-center gap-2">
            {batch.kind === "decision" && primaryOption ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => props.onAnswer(primaryOption)}
                className="min-h-[44px] shrink items-center justify-center rounded-full bg-primary px-3.5 active:opacity-70"
              >
                <AppText
                  numberOfLines={1}
                  textRole="footnote"
                  className="font-t3-medium text-primary-foreground"
                >
                  {formatOption(primaryOption)}
                </AppText>
              </Pressable>
            ) : null}
            {batch.kind === "pr" && prShip?.allowed ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => props.onShipPullRequests(prShip.shipLabel)}
                className="min-h-[44px] items-center justify-center rounded-full bg-primary px-3.5 active:opacity-70"
              >
                <AppText textRole="footnote" className="font-t3-medium text-primary-foreground">
                  {allSelected
                    ? gt`Ship all ${{ count: String(totalCount) }}`
                    : gt`Ship ${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }}`}
                </AppText>
              </Pressable>
            ) : batch.kind === "pr" && prShip && !prShip.allowed ? (
              <AppText
                textRole="footnote"
                numberOfLines={1}
                className="shrink text-foreground-muted"
              >
                {prGateLabel(prShip.code, gt)}
              </AppText>
            ) : null}
            {batch.kind === "updates" ? (
              <Pressable
                accessibilityRole="button"
                onPress={props.onMarkUpdatesRead}
                className="min-h-[44px] items-center justify-center rounded-full bg-primary px-3.5 active:opacity-70"
              >
                <AppText textRole="footnote" className="font-t3-medium text-primary-foreground">
                  {allSelected
                    ? gt`Got it, all ${{ count: String(totalCount) }}`
                    : gt`Got it (${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }})`}
                </AppText>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                props.onAskDraftChange({
                  ...askDraft,
                  open: true,
                  scopeSignature: askDraft.scopeSignature ?? askScope.signature,
                })
              }
              className="min-h-[44px] items-center justify-center rounded-full border border-border bg-screen px-3.5 active:opacity-70"
            >
              <AppText textRole="footnote" className="font-t3-medium text-foreground">
                {gt`Ask`}
              </AppText>
            </Pressable>
            <View className="flex-1" />
            <Menu
              actions={overflowActions}
              onPressAction={({ nativeEvent }) => {
                const id = nativeEvent.event;
                if (id === "clear") props.onClear();
                else if (id === "dismiss") props.onDismiss();
                else if (id === "less") props.onUpdatesLess();
                else if (id === "snooze:1h") props.onSnoozePreset(inHourIso);
                else if (id === "snooze:tomorrow") props.onSnoozePreset(tomorrowIso);
                else if (id.startsWith("opt:")) props.onAnswer(id.slice(4));
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`More batch actions`}
                className="h-11 w-11 items-center justify-center active:opacity-60"
              >
                <SymbolView
                  name="ellipsis"
                  size={16}
                  weight="semibold"
                  tintColorClassName="accent-foreground-muted"
                />
              </Pressable>
            </Menu>
          </View>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
