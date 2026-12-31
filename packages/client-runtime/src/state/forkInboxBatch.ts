import { forkBotItemDueMs } from "@t3tools/contracts/forkBots";
import type { PullRequestCheckStatus, PullRequestDetail } from "@t3tools/contracts/pullRequest";
import * as DateTime from "effect/DateTime";

import {
  canDismissForkInboxEntry,
  canSnoozeForkInboxEntry,
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxGroup,
  type ForkInboxLine,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
} from "./forkInboxList.ts";
import { forkInboxUpdateId } from "./forkInboxAtoms.ts";
import { forkInboxUpdateTalkId } from "./forkInboxUpdates.ts";

/**
 * Fork: pure UI structural clustering, frozen selection safety, guarded PR batch-ship gates,
 * and batch Ask scope rules shared across web, desktop, apps/mobile, and apps/mobile-nitro.
 */

const SHOWN_PER_BOT = 2;

export type ForkInboxRequestBatchKind = "decision" | "pr";
export type ForkInboxBatchKind = ForkInboxRequestBatchKind | "updates";

export interface ForkInboxRequestBatch<T extends ForkInboxEntry = ForkInboxEntry> {
  readonly id: string;
  readonly kind: ForkInboxRequestBatchKind;
  readonly groupKey: string;
  readonly entries: readonly T[];
  /** Distinct `forkInboxBotKey` values in display order. UI draws up to 2 icons (1 if same bot). */
  readonly sources: readonly string[];
  /** Common reversible option labels across all entries (non-empty for `"decision"`). */
  readonly commonOptions: readonly string[];
  /** Single unambiguous ship label across all PRs in `"pr"` batches, or null if ambiguous. */
  readonly shipLabel: string | null;
}

export interface ForkInboxUpdateBatch {
  readonly id: string;
  readonly kind: "updates";
  readonly groupKey: string;
  readonly updates: readonly ForkInboxUpdateEntry[];
  readonly sources: readonly string[];
}

export type ForkInboxBatchLine<T extends ForkInboxEntry = ForkInboxEntry> =
  | ForkInboxLine<T>
  | {
      readonly type: "batch-header";
      readonly id: string;
      readonly batch: ForkInboxRequestBatch<T>;
      readonly count: number;
      readonly open: boolean;
    }
  | {
      readonly type: "batch-entry";
      readonly id: string;
      readonly batchId: string;
      readonly batchKind: ForkInboxRequestBatchKind;
      readonly entry: T;
      readonly closed?: true | undefined;
    }
  | {
      readonly type: "batch-bar";
      readonly id: string;
      readonly batch: ForkInboxRequestBatch<T>;
    };

export type ForkInboxUpdateBatchLine =
  | {
      readonly type: "update-batch-header";
      readonly id: string;
      readonly batch: ForkInboxUpdateBatch;
      readonly count: number;
      readonly open: boolean;
    }
  | {
      readonly type: "update-batch-entry";
      readonly id: string;
      readonly batchId: string;
      readonly update: ForkInboxUpdateEntry;
      readonly closed?: true | undefined;
    }
  | {
      readonly type: "update-batch-bar";
      readonly id: string;
      readonly batch: ForkInboxUpdateBatch;
    };

/** Maps `batchId -> { [itemId]: frozenVersionId }`. */
export type ForkInboxBatchSelection = Readonly<Record<string, Readonly<Record<string, string>>>>;

export const EMPTY_BATCH_SELECTION: ForkInboxBatchSelection = {};

function intersectOrderedLabels(lists: readonly (readonly string[])[]): readonly string[] {
  const [first, ...rest] = lists;
  if (!first || first.length === 0) return [];
  if (rest.length === 0) return [...first];
  const sets = rest.map((list) => new Set(list));
  return first.filter((label) => sets.every((set) => set.has(label)));
}

function uniqueSources(
  items: readonly { readonly environmentId: string; readonly botId: string }[],
) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = forkInboxBotKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/**
 * Whether an open Inbox entry may participate in contiguous UI batch clustering.
 * Due, waiting, expiring (`runsOutAt`), non-question, and non-reversible items always stay visible.
 */
export function forkInboxBatchEligibility(entry: ForkInboxEntry): ForkInboxRequestBatchKind | null {
  if (entry.type !== "question") return null;
  if (
    entry.due !== undefined ||
    entry.waiting !== undefined ||
    entry.runsOutAt !== undefined ||
    entry.startedThreadId !== undefined ||
    entry.snoozedUntil !== undefined ||
    entry.talk?.waitingSince !== undefined
  ) {
    return null;
  }
  if (entry.batchPullRequest && entry.batchPullRequest.ships.length > 0) return "pr";
  if (entry.batchOptions && entry.batchOptions.length > 0) return "decision";
  return null;
}

type GroupSegment<T extends ForkInboxEntry> =
  | { readonly type: "entry"; readonly entry: T }
  | { readonly type: "batch"; readonly batch: ForkInboxRequestBatch<T> };

function makeRequestBatch<T extends ForkInboxEntry>(
  groupKey: string,
  kind: ForkInboxRequestBatchKind,
  entries: readonly T[],
  occurrence: number,
  commonOptions: readonly string[],
): ForkInboxRequestBatch<T> {
  const sources = uniqueSources(entries);
  const scopeKey = kind === "decision" ? sources[0]! : "all";
  const commonShips =
    kind === "pr"
      ? intersectOrderedLabels(entries.map((entry) => entry.batchPullRequest?.ships ?? []))
      : [];
  return {
    id: `batch:${groupKey}:${kind}:${scopeKey}:${occurrence}`,
    kind,
    groupKey,
    entries,
    sources,
    commonOptions,
    shipLabel: commonShips.length === 1 ? commonShips[0]! : null,
  };
}

/**
 * Replaces contiguous runs of 2+ eligible cards within one section with a batch disclosure.
 * Preserves exact item ordering and leaves ineligible items untouched.
 */
function clusterForkInboxEntries<T extends ForkInboxEntry>(
  groupKey: string,
  entries: readonly T[],
  closed?: string | undefined,
): readonly GroupSegment<T>[] {
  const segments: GroupSegment<T>[] = [];
  const occurrences = new Map<string, number>();
  const nextOccurrence = (key: string) => {
    const count = occurrences.get(key) ?? 0;
    occurrences.set(key, count + 1);
    return count;
  };

  let index = 0;
  while (index < entries.length) {
    const entry = entries[index]!;
    const kind = forkInboxEntryId(entry) === closed ? null : forkInboxBatchEligibility(entry);
    if (kind === null) {
      segments.push({ type: "entry", entry });
      index += 1;
      continue;
    }

    if (kind === "pr") {
      const run: T[] = [entry];
      let next = index + 1;
      while (next < entries.length) {
        const candidate = entries[next]!;
        if (
          forkInboxEntryId(candidate) === closed ||
          forkInboxBatchEligibility(candidate) !== "pr"
        ) {
          break;
        }
        run.push(candidate);
        next += 1;
      }
      if (run.length >= 2) {
        segments.push({
          type: "batch",
          batch: makeRequestBatch(groupKey, "pr", run, nextOccurrence("pr:all"), []),
        });
      } else {
        segments.push({ type: "entry", entry });
      }
      index = next;
      continue;
    }

    // Same-bot + same-environment reversible decision run sharing at least one common option label.
    const botKey = forkInboxBotKey(entry);
    let common: readonly string[] = entry.batchOptions ?? [];
    const run: T[] = [entry];
    let next = index + 1;
    while (next < entries.length) {
      const candidate = entries[next]!;
      if (
        forkInboxEntryId(candidate) === closed ||
        forkInboxBatchEligibility(candidate) !== "decision" ||
        forkInboxBotKey(candidate) !== botKey
      ) {
        break;
      }
      const intersected = intersectOrderedLabels([common, candidate.batchOptions ?? []]);
      if (intersected.length === 0) break;
      common = intersected;
      run.push(candidate);
      next += 1;
    }
    if (run.length >= 2) {
      segments.push({
        type: "batch",
        batch: makeRequestBatch(
          groupKey,
          "decision",
          run,
          nextOccurrence(`decision:${botKey}`),
          common,
        ),
      });
    } else {
      segments.push({ type: "entry", entry });
    }
    index = next;
  }

  return segments;
}

/**
 * Builds the flat Inbox line list with contiguous batch clustering running BEFORE ordinary bot
 * folding, so batched runs are never double-folded under a bot fold.
 */
export function forkInboxBatchLines<T extends ForkInboxEntry>(
  groups: readonly ForkInboxGroup<T>[],
  options: {
    readonly nowMs: number;
    readonly unfolded: ReadonlySet<string>;
    readonly expandedBatches: ReadonlySet<string>;
    readonly selectedBatchIds?: ReadonlySet<string> | undefined;
    readonly fold: boolean;
    readonly closed?: string | undefined;
  },
): ForkInboxBatchLine<T>[] {
  const lines: ForkInboxBatchLine<T>[] = [];
  const todayEnd = DateTime.toEpochMillis(
    DateTime.endOf(
      DateTime.makeZonedUnsafe(options.nowMs, { timeZone: DateTime.zoneMakeLocal() }),
      "day",
    ),
  );
  const isDueToday = (entry: ForkInboxEntry) =>
    entry.due !== undefined && forkBotItemDueMs(entry.due) <= todayEnd;

  for (const group of groups) {
    if (!group.bare) {
      lines.push({
        type: "group",
        id: `group:${group.key}`,
        key: group.key,
        count: [...group.entries, ...(group.nested ?? [])].filter(
          (entry) => forkInboxEntryId(entry) !== options.closed,
        ).length,
        ...(group.depth ? { depth: group.depth } : {}),
      });
    }

    const segments = clusterForkInboxEntries(group.key, group.entries, options.closed);
    const shown = new Map<string, number>();
    const folded = new Map<string, T[]>();
    const kept: GroupSegment<T>[] = [];

    for (const segment of segments) {
      if (segment.type === "batch") {
        // Never fold a batch disclosure or count batched entries toward ordinary bot folding.
        kept.push(segment);
        continue;
      }
      const { entry } = segment;
      const bot = forkInboxBotKey(entry);
      const count = shown.get(bot) ?? 0;
      const due = isDueToday(entry) || forkInboxEntryId(entry) === options.closed;
      if (options.fold && count >= SHOWN_PER_BOT && !due) {
        folded.set(bot, [...(folded.get(bot) ?? []), entry]);
        continue;
      }
      if (!due) shown.set(bot, count + 1);
      kept.push(segment);
    }

    const lastUnbatchedOf = new Map<string, T>();
    for (const segment of kept) {
      if (segment.type === "entry")
        lastUnbatchedOf.set(forkInboxBotKey(segment.entry), segment.entry);
    }

    const entryLine = (entry: T) => {
      const id = forkInboxEntryId(entry);
      const closed = id === options.closed ? { closed: true as const } : {};
      return { type: "entry" as const, id, entry, ...closed };
    };

    for (const segment of kept) {
      if (segment.type === "batch") {
        const { batch } = segment;
        const open = options.expandedBatches.has(batch.id);
        lines.push({
          type: "batch-header",
          id: batch.id,
          batch,
          count: batch.entries.length,
          open,
        });
        if (open) {
          for (const entry of batch.entries) {
            const id = forkInboxEntryId(entry);
            const closed = id === options.closed ? { closed: true as const } : {};
            lines.push({
              type: "batch-entry",
              id,
              batchId: batch.id,
              batchKind: batch.kind,
              entry,
              ...closed,
            });
          }
          if (options.selectedBatchIds?.has(batch.id)) {
            lines.push({
              type: "batch-bar",
              id: `${batch.id}:bar`,
              batch,
            });
          }
        }
        continue;
      }

      const { entry } = segment;
      lines.push(entryLine(entry));
      const bot = forkInboxBotKey(entry);
      const rest = lastUnbatchedOf.get(bot) === entry ? folded.get(bot) : undefined;
      if (!rest) continue;
      const id = `fold:${group.key}\n${bot}`;
      const open = options.unfolded.has(id);
      if (open) lines.push(...rest.map(entryLine));
      lines.push({ type: "fold", id, bot, entry: rest[0]!, count: rest.length, open });
    }
  }
  return lines;
}

export type ForkInboxUpdateSegment =
  | { readonly type: "update"; readonly update: ForkInboxUpdateEntry }
  | { readonly type: "batch"; readonly batch: ForkInboxUpdateBatch };

/**
 * Clusters contiguous runs of 2+ plain updates into homogeneous update batches while keeping
 * answered (`talk.news`) and waiting (`talk.waitingSince`) updates directly visible.
 */
export function clusterForkInboxUpdates(
  groupKey: string,
  updates: readonly ForkInboxUpdateEntry[],
): readonly ForkInboxUpdateSegment[] {
  const segments: ForkInboxUpdateSegment[] = [];
  let occurrence = 0;
  let index = 0;
  while (index < updates.length) {
    const update = updates[index]!;
    if (update.talk?.news !== undefined || update.talk?.waitingSince !== undefined) {
      segments.push({ type: "update", update });
      index += 1;
      continue;
    }
    const run: ForkInboxUpdateEntry[] = [update];
    let next = index + 1;
    while (next < updates.length) {
      const candidate = updates[next]!;
      if (candidate.talk?.news !== undefined || candidate.talk?.waitingSince !== undefined) break;
      run.push(candidate);
      next += 1;
    }
    if (run.length >= 2) {
      segments.push({
        type: "batch",
        batch: {
          id: `batch:${groupKey}:updates:all:${occurrence++}`,
          kind: "updates",
          groupKey,
          updates: run,
          sources: uniqueSources(run),
        },
      });
    } else {
      segments.push({ type: "update", update });
    }
    index = next;
  }
  return segments;
}

export interface BatchMemberRef {
  readonly itemId: string;
  readonly versionId: string;
}

export const requestBatchMemberRefs = (
  entries: readonly ForkInboxEntry[],
): readonly BatchMemberRef[] =>
  entries.map((entry) => ({
    itemId: forkInboxEntryId(entry),
    versionId: forkInboxVersionId(entry),
  }));

export const updateBatchMemberRefs = (
  updates: readonly ForkInboxUpdateEntry[],
): readonly BatchMemberRef[] =>
  updates.map((update) => ({
    itemId: forkInboxUpdateTalkId(update),
    versionId: forkInboxUpdateId(update),
  }));

/** Toggles one item in a batch, freezing its exact version ID when checked. */
export function toggleBatchItemSelection(
  selection: ForkInboxBatchSelection,
  batchId: string,
  itemId: string,
  versionId: string,
): ForkInboxBatchSelection {
  const current = selection[batchId] ?? {};
  if (current[itemId] === versionId) {
    const rest = Object.fromEntries(Object.entries(current).filter(([id]) => id !== itemId));
    if (Object.keys(rest).length === 0) {
      const next = { ...selection };
      delete next[batchId];
      return next;
    }
    return { ...selection, [batchId]: rest };
  }
  return {
    ...selection,
    [batchId]: { ...current, [itemId]: versionId },
  };
}

/** Tri-state Select all: unchecks all if all visible members are selected, else checks all. */
export function toggleBatchSelectAll(
  selection: ForkInboxBatchSelection,
  batchId: string,
  members: readonly BatchMemberRef[],
): ForkInboxBatchSelection {
  const { state } = batchSelectAllState(selection, batchId, members);
  if (state === "all" || members.length === 0) {
    if (!(batchId in selection)) return selection;
    const next = { ...selection };
    delete next[batchId];
    return next;
  }
  return {
    ...selection,
    [batchId]: Object.fromEntries(members.map(({ itemId, versionId }) => [itemId, versionId])),
  };
}

export function clearBatchSelection(
  selection: ForkInboxBatchSelection,
  batchId: string,
): ForkInboxBatchSelection {
  if (!(batchId in selection)) return selection;
  const next = { ...selection };
  delete next[batchId];
  return next;
}

export function batchSelectAllState(
  selection: ForkInboxBatchSelection,
  batchId: string,
  members: readonly BatchMemberRef[],
): { readonly state: "none" | "some" | "all"; readonly selectedCount: number } {
  const picked = selection[batchId];
  if (!picked || members.length === 0) return { state: "none", selectedCount: 0 };
  let selectedCount = 0;
  for (const member of members) {
    if (picked[member.itemId] === member.versionId) selectedCount += 1;
  }
  if (selectedCount === 0) return { state: "none", selectedCount: 0 };
  if (selectedCount === members.length) return { state: "all", selectedCount };
  return { state: "some", selectedCount };
}

/**
 * Reconciles frozen `(itemId, versionId)` selection against current visible batches.
 * - New arrivals stay unchecked.
 * - Cards whose version/revision changed drop out and require explicit reselection.
 * - Hidden or removed batches/items drop out so actions never run on hidden cards.
 */
export function reconcileBatchSelection(
  selection: ForkInboxBatchSelection,
  visibleBatches: ReadonlyMap<string, readonly BatchMemberRef[]>,
): ForkInboxBatchSelection {
  let changed = false;
  const next: Record<string, Readonly<Record<string, string>>> = {};
  for (const [batchId, picked] of Object.entries(selection)) {
    const members = visibleBatches.get(batchId);
    if (!members || members.length === 0) {
      changed = true;
      continue;
    }
    const versionById = new Map(members.map(({ itemId, versionId }) => [itemId, versionId]));
    const kept: Record<string, string> = {};
    let keptCount = 0;
    for (const [itemId, frozenVersion] of Object.entries(picked)) {
      if (versionById.get(itemId) === frozenVersion) {
        kept[itemId] = frozenVersion;
        keptCount += 1;
      } else {
        changed = true;
      }
    }
    if (keptCount > 0) next[batchId] = kept;
    else changed = true;
  }
  return changed ? next : selection;
}

export function selectedBatchEntries<T extends ForkInboxEntry>(
  selection: ForkInboxBatchSelection,
  batch: ForkInboxRequestBatch<T>,
): readonly T[] {
  const picked = selection[batch.id];
  if (!picked) return [];
  return batch.entries.filter(
    (entry) => picked[forkInboxEntryId(entry)] === forkInboxVersionId(entry),
  );
}

export function selectedBatchUpdates(
  selection: ForkInboxBatchSelection,
  batch: ForkInboxUpdateBatch,
): readonly ForkInboxUpdateEntry[] {
  const picked = selection[batch.id];
  if (!picked) return [];
  return batch.updates.filter(
    (update) => picked[forkInboxUpdateTalkId(update)] === forkInboxUpdateId(update),
  );
}

/** Common reversible option labels across the currently selected decision entries. */
export function commonBatchDecisionOptions(entries: readonly ForkInboxEntry[]): readonly string[] {
  if (entries.length === 0) return [];
  return intersectOrderedLabels(entries.map((entry) => entry.batchOptions ?? []));
}

/** Whether Dismiss is safe and reversible for every selected item in a batch. */
export function canBatchDismissEntries(entries: readonly ForkInboxEntry[]): boolean {
  if (entries.length === 0) return false;
  return entries.every(
    (entry) => canDismissForkInboxEntry(entry) && forkInboxBatchEligibility(entry) !== null,
  );
}

export function canBatchSnoozeEntries(entries: readonly ForkInboxEntry[], nowMs: number): boolean {
  if (entries.length === 0) return false;
  return entries.every((entry) => canSnoozeForkInboxEntry(entry, nowMs));
}

export type ForkInboxPullRequestGateCode =
  | "ok"
  | "loading"
  | "unavailable"
  | "closed"
  | "draft"
  | "conflicts"
  | "unmergeable"
  | "checks-failed"
  | "checks-running"
  | "checks-missing"
  | "ambiguous-label";

export interface ForkInboxPullRequestLiveState {
  readonly loading: boolean;
  readonly failed: boolean;
  readonly detail: Pick<PullRequestDetail, "state" | "isDraft" | "mergeability" | "checks"> | null;
}

const FAILED_CHECK: ReadonlySet<PullRequestCheckStatus> = new Set(["failure", "cancelled"]);
const RUNNING_CHECK: ReadonlySet<PullRequestCheckStatus> = new Set(["pending", "action-required"]);

/** Evaluates live GitHub PR safety gate (a): open, non-draft, mergeable, conflict-free, green checks. */
export function evaluatePullRequestShipGate(live: ForkInboxPullRequestLiveState | undefined):
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: Exclude<ForkInboxPullRequestGateCode, "ok" | "ambiguous-label">;
    } {
  if (!live || live.loading) return { ok: false, code: "loading" };
  if (live.failed || !live.detail) return { ok: false, code: "unavailable" };
  const pr = live.detail;
  if (pr.state !== "open") return { ok: false, code: "closed" };
  if (pr.isDraft) return { ok: false, code: "draft" };
  if (pr.mergeability === "conflicting") return { ok: false, code: "conflicts" };
  if (pr.mergeability !== "mergeable") return { ok: false, code: "unmergeable" };
  const activeChecks = pr.checks.filter(({ placeholder }) => !placeholder);
  if (activeChecks.some(({ status }) => FAILED_CHECK.has(status)))
    return { ok: false, code: "checks-failed" };
  if (activeChecks.some(({ status }) => RUNNING_CHECK.has(status)))
    return { ok: false, code: "checks-running" };
  if (!activeChecks.some(({ status }) => status === "success"))
    return { ok: false, code: "checks-missing" };
  return { ok: true };
}

/**
 * Evaluates all `Ship all N` gates across selected PR entries:
 * (a) every selected PR has green live checks, is open, non-draft, mergeable & conflict-free;
 * (b) none is a bring-back (omitted from `batchPullRequest` by server, revalidated before dispatch);
 * (c) single unambiguous ship label across selected PRs.
 */
export function evaluateBatchPullRequestShip(
  selected: readonly ForkInboxEntry[],
  liveByEntryId: ReadonlyMap<string, ForkInboxPullRequestLiveState>,
):
  | { readonly allowed: true; readonly shipLabel: string }
  | {
      readonly allowed: false;
      readonly shipLabel: string | null;
      readonly code: Exclude<ForkInboxPullRequestGateCode, "ok">;
    } {
  if (selected.length === 0) return { allowed: false, shipLabel: null, code: "unavailable" };
  const commonShips = intersectOrderedLabels(
    selected.map((entry) => entry.batchPullRequest?.ships ?? []),
  );
  if (commonShips.length !== 1) {
    return { allowed: false, shipLabel: null, code: "ambiguous-label" };
  }
  const shipLabel = commonShips[0]!;
  for (const entry of selected) {
    const gate = evaluatePullRequestShipGate(liveByEntryId.get(forkInboxEntryId(entry)));
    if (!gate.ok) return { allowed: false, shipLabel, code: gate.code };
  }
  return { allowed: true, shipLabel };
}

export interface ForkInboxBatchAskTarget {
  readonly environmentId: ForkInboxEntry["environmentId"];
  readonly threadId: ForkInboxEntry["threadId"];
  readonly botId: string;
  readonly key: string;
  readonly versionId: string;
  readonly revision?: string | undefined;
  readonly reportItemId?: string | undefined;
  readonly title: string;
  readonly talkId: string;
  readonly isUpdate?: true | undefined;
}

export function requestBatchAskTargets(
  entries: readonly ForkInboxEntry[],
): readonly ForkInboxBatchAskTarget[] {
  return entries.map((entry) => ({
    environmentId: entry.environmentId,
    threadId: entry.threadId,
    botId: entry.botId,
    key: entry.key,
    versionId: forkInboxVersionId(entry),
    ...(entry.version ? { revision: entry.version } : {}),
    ...(entry.itemId ? { reportItemId: entry.itemId } : {}),
    title: entry.title,
    talkId: forkInboxEntryId({ ...entry, key: entry.talk?.id ?? entry.key }),
  }));
}

export function updateBatchAskTargets(
  updates: readonly ForkInboxUpdateEntry[],
): readonly ForkInboxBatchAskTarget[] {
  return updates.map((update) => ({
    environmentId: update.environmentId,
    threadId: update.threadId,
    botId: update.botId,
    key: `update:${update.id}`,
    versionId: forkInboxUpdateId(update),
    title: update.text,
    talkId: forkInboxUpdateTalkId(update),
    isUpdate: true as const,
  }));
}

export interface ForkInboxBatchAskDraft {
  readonly open: boolean;
  readonly text: string;
  /** Selection scope signature when draft was started/confirmed, to reconfirm if selection changes. */
  readonly scopeSignature: string | null;
  /** Failed submission token when this draft was restored on error; cleared on user edit. */
  readonly recoveryId?: string | undefined;
}

export const EMPTY_BATCH_ASK_DRAFT: ForkInboxBatchAskDraft = {
  open: false,
  text: "",
  scopeSignature: null,
};

/** Applies user text edits to an Ask draft, detaching it from any prior failed submission. */
export function editBatchAskDraft(
  current: ForkInboxBatchAskDraft,
  text: string,
  fallbackScopeSignature: string,
): ForkInboxBatchAskDraft {
  if (text === current.text && current.open) return current;
  return {
    open: true,
    text,
    scopeSignature: current.scopeSignature ?? fallbackScopeSignature,
  };
}

/** Restores an undone or failed Ask draft only when the batch has no newer non-empty edit. */
export function restoreBatchAskDraft(
  current: ForkInboxBatchAskDraft | undefined,
  restored: { readonly text: string; readonly scopeSignature: string | null },
  recoveryId?: string,
): ForkInboxBatchAskDraft {
  if (current?.text.trim()) return current;
  return {
    open: true,
    text: restored.text,
    scopeSignature: restored.scopeSignature,
    ...(recoveryId ? { recoveryId } : {}),
  };
}

/** Clears a restored Ask draft only if it still belongs unchanged to the recovered submission. */
export function clearRecoveredBatchAskDraft(
  current: ForkInboxBatchAskDraft | undefined,
  recoveryId: string,
  restoredText: string,
): ForkInboxBatchAskDraft {
  if (!current) return EMPTY_BATCH_ASK_DRAFT;
  if (current.recoveryId === recoveryId && current.text === restoredText) {
    return EMPTY_BATCH_ASK_DRAFT;
  }
  return current;
}

export function describeBatchAskScope(targets: readonly ForkInboxBatchAskTarget[]) {
  const threadKeys = new Set(
    targets.map((target) => `${target.environmentId}\n${target.threadId}`),
  );
  const botKeys = uniqueSources(targets);
  const signature = [...targets]
    .map((target) => `${target.key}\n${target.versionId}`)
    .sort()
    .join("\0");
  return {
    count: targets.length,
    threadCount: threadKeys.size,
    isSingleThread: threadKeys.size === 1,
    botKeys,
    signature,
  };
}
