import {
  activeForkBotLimit,
  forkBotDueNow,
  forkBotOpenAsks,
  forkBotOpenTasks,
  type ForkBotsListResult,
  type ForkBot,
  isForkBotChatting,
} from "@t3tools/contracts/forkBots";
import { ThreadId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { forkBotMatches } from "./forkBotSearch.ts";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { scopeThreadRef, scopedThreadKey } from "../environment/index.ts";
import { forkThreadOwnerIds } from "../forkOwnerItem.ts";
export { forkBotSymbol } from "./forkBotSymbol.ts";
export { forkBotTeam } from "./forkBotTree.ts";
import type { EnvironmentThreadShell } from "./shell.ts";
import { isThreadWorking } from "./threadInbox.ts";
import { effectiveSnoozed } from "./threadSettled.ts";
import { resolveThreadActivityTimestamp } from "./threadSort.ts";
import {
  type hasUnseenCompletion,
  needsUserInput,
  resolveThreadRequest,
  type ThreadListStatusInput,
} from "./threadStatus.ts";

export type BotThread = Parameters<typeof hasUnseenCompletion>[0] &
  Parameters<typeof isThreadWorking>[0] &
  Pick<
    EnvironmentThreadShell,
    | "environmentId"
    | "id"
    | "title"
    | "botId"
    | "botDeprioritized"
    | "settledOverride"
    | "botReport"
    | "botReply"
    | "botChatAt"
    | "botLimit"
    | "modelSelection"
    | "latestRunAgentSent"
  >;

/** Said in a bot's own chat while no subscription takes its work, which otherwise looks stuck. */
export function forkBotWaitingLine(
  thread: Parameters<typeof activeForkBotLimit>[0],
  resolve: M,
): string | null {
  const limit = activeForkBotLimit(thread);
  return limit?.on === null ? resolve(msg`Waiting for ${{ provider: limit.homeName }}`) : null;
}

/** The one signal a bot row's status slot shows, strongest first. */
export type BotRowState = "asking" | "replied" | "failed" | "working" | "asks" | "quiet";

/** The bot answered a run the user started and they have not opened the thread since. */
export function botReplied(
  thread: Pick<BotThread, "botReply" | "settledOverride" | "lastVisitedAt">,
): boolean {
  const reply = thread.botReply;
  if (!reply || thread.settledOverride === "settled") return false;
  if (!thread.lastVisitedAt) return true;
  return Date.parse(reply.completedAt) > Date.parse(thread.lastVisitedAt);
}

/**
 * The asks a bot reported at the end of its last run, less the ones the user snoozed past `nowMs`.
 * A settled helper thread has none.
 */
export function botAsks(thread: Pick<BotThread, "botReport" | "settledOverride">, nowMs: number) {
  if (thread.settledOverride === "settled" || !thread.botReport) return 0;
  return forkBotOpenAsks(thread.botReport, nowMs);
}

/** The messages and acts the bot says are the user's own to do, kept apart from asks. */
export function botOwed(thread: Pick<BotThread, "botReport" | "settledOverride">, nowMs: number) {
  if (thread.settledOverride === "settled") return 0;
  return thread.botReport ? forkBotOpenTasks(thread.botReport, nowMs) : 0;
}

export interface BotInboxCount {
  readonly count: number;
  readonly overdue: boolean;
}

export function countInboxByThread(
  entries: readonly {
    readonly environmentId: EnvironmentId;
    readonly threadId: string;
    readonly due?: number | null;
  }[],
  nowMs: number,
): ReadonlyMap<string, BotInboxCount> {
  const counts = new Map<string, BotInboxCount>();
  for (const entry of entries) {
    const key = scopedThreadKey(scopeThreadRef(entry.environmentId, ThreadId.make(entry.threadId)));
    const previous = counts.get(key);
    counts.set(key, {
      count: (previous?.count ?? 0) + 1,
      overdue: !!previous?.overdue || (entry.due != null && entry.due < nowMs),
    });
  }
  return counts;
}

export function botAsksDue(
  thread: Pick<BotThread, "botReport" | "settledOverride">,
  nowMs: number,
) {
  return (
    botAsks(thread, nowMs) + botOwed(thread, nowMs) > 0 &&
    thread.botReport != null &&
    forkBotDueNow(thread.botReport, nowMs)
  );
}

export function botRowState(thread: BotThread, nowMs: number): BotRowState {
  if (
    thread.hasPendingApprovals ||
    needsUserInput(thread) ||
    thread.pendingSubagentRequest != null ||
    (thread.interactionMode === "plan" &&
      thread.hasActionableProposedPlan &&
      !isThreadWorking(thread))
  ) {
    return "asking";
  }
  if (botReplied(thread)) return "replied";
  // Held work has neither failed nor started; its chat says what it waits for.
  if (activeForkBotLimit(thread)?.on === null) {
    return botAsks(thread, nowMs) + botOwed(thread, nowMs) > 0 ? "asks" : "quiet";
  }
  // A run another bot started is between the two bots, so it lights nothing here.
  const ownRun = thread.latestRunAgentSent !== true;
  if (ownRun && thread.settledOverride !== "settled" && thread.latestRun?.status === "failed") {
    return "failed";
  }
  if (ownRun && isThreadWorking(thread)) return "working";
  return botAsks(thread, nowMs) + botOwed(thread, nowMs) > 0 ? "asks" : "quiet";
}

/** Keep open chats eligible for Needs you and Snoozed before placing them in Bots. */
export function splitBotThreads<
  T extends Pick<EnvironmentThreadShell, "botId" | "botChatAt" | "settledOverride">,
>(threads: readonly T[]) {
  const bots: T[] = [];
  const others: T[] = [];
  for (const thread of threads) {
    if (thread.botId) bots.push(thread);
    if (!thread.botId || isForkBotChatting(thread)) others.push(thread);
  }
  return { bots, others };
}

/** Splits bot threads into active and deprioritized lists, preserving input order. */
export function splitDeprioritizedBots<T extends Pick<EnvironmentThreadShell, "botDeprioritized">>(
  bots: readonly T[],
): { readonly active: T[]; readonly deprioritized: T[] } {
  const active: T[] = [];
  const deprioritized: T[] = [];
  for (const bot of bots) {
    (bot.botDeprioritized ? deprioritized : active).push(bot);
  }
  return { active, deprioritized };
}

/**
 * Thread keys (`${environmentId}\n${threadId}`) hidden from the default Inbox view:
 * deprioritized bot threads, and child threads whose owning bot(s) are all deprioritized.
 */
export function deprioritizedThreadKeys(
  shells: readonly Pick<
    EnvironmentThreadShell,
    | "environmentId"
    | "id"
    | "botId"
    | "botDeprioritized"
    | "ownerBotThreadId"
    | "coOwnerBotThreadIds"
  >[],
): ReadonlySet<string> {
  const deprioritizedBots = new Set<string>();
  for (const thread of shells) {
    if (thread.botId && thread.botDeprioritized) {
      deprioritizedBots.add(`${thread.environmentId}\n${thread.id}`);
    }
  }
  if (deprioritizedBots.size === 0) return deprioritizedBots;
  const hidden = new Set<string>(deprioritizedBots);
  for (const thread of shells) {
    if (thread.botId) continue;
    const owners = forkThreadOwnerIds(thread);
    if (
      owners.length > 0 &&
      owners.every((ownerId) => deprioritizedBots.has(`${thread.environmentId}\n${ownerId}`))
    ) {
      hidden.add(`${thread.environmentId}\n${thread.id}`);
    }
  }
  return hidden;
}

/** Whether a thread stands in "Needs you": its row already says it waits on the user. */
export const isWaitingOnUser = (thread: ThreadListStatusInput) =>
  resolveThreadRequest(thread) !== null;

/**
 * A phone's one list, with the open threads that wait on the user taken out of it for a section of
 * their own: pinned ones first, then the latest.
 */
export function splitNeedsYou<T extends EnvironmentThreadShell>(
  threads: readonly T[],
  input: { readonly now: string; readonly inScope: (thread: T) => boolean },
) {
  const waiting: T[] = [];
  const rest: T[] = [];
  for (const thread of threads) {
    const lifted =
      thread.archivedAt === null &&
      thread.settledOverride !== "settled" &&
      input.inScope(thread) &&
      isWaitingOnUser(thread) &&
      !effectiveSnoozed(thread, { now: input.now });
    (lifted ? waiting : rest).push(thread);
  }
  const at = (thread: T) =>
    Date.parse(resolveThreadActivityTimestamp(thread) ?? thread.createdAt) || 0;
  waiting.sort(
    (left, right) =>
      Number(right.pinnedAt != null) - Number(left.pinnedAt != null) || at(right) - at(left),
  );
  return { waiting, rest: waiting.length > 0 ? rest : threads };
}

export function openBotChats<T extends Pick<BotThread, "botChatAt" | "botId" | "settledOverride">>(
  bots: readonly T[],
) {
  return bots
    .filter(isForkBotChatting)
    .sort((a, b) => (b.botChatAt ?? "").localeCompare(a.botChatAt ?? ""));
}

type BotDirectoryThread = Pick<BotThread, "botId" | "environmentId" | "title" | "settledOverride">;

/** Give nested teams their own heading so the directory only indents individual bots. */
export function botDirectoryRows<T extends BotDirectoryThread>(
  members: readonly T[],
  lookup: (thread: T) => ForkBot | null,
) {
  const byId = new Map(members.map((t) => [t.environmentId + "\n" + t.botId, t]));
  const parents = new Map<T, T>();
  for (const member of members) {
    const id = lookup(member)?.parent;
    const parent = id && byId.get(member.environmentId + "\n" + id);
    if (parent) parents.set(member, parent);
  }
  const leads = new Set(parents.values());
  return members
    .filter((member) => leads.has(member) || !parents.has(member))
    .map((thread) => ({
      thread,
      children: members.filter((child) => !leads.has(child) && parents.get(child) === thread),
    }))
    .sort((a, b) => b.children.length - a.children.length);
}

export function botDirectory<T extends BotDirectoryThread>(
  bots: readonly T[],
  lookup: (thread: T) => ForkBot | null,
  query: string,
) {
  const files = new Map(bots.map((t) => [t, lookup(t)]));
  const labels = new Map(
    bots.map((t) => [t.environmentId + "\n" + t.botId, files.get(t)?.name ?? t.title]),
  );
  const term = query.trim().toLowerCase();
  const groups = new Map<string, T[]>();
  for (const t of forkBotSessionTargets(bots)) {
    const file = files.get(t);
    if (
      term &&
      !t.title.toLowerCase().includes(term) &&
      (!file || !forkBotMatches(file, term, labels.get(t.environmentId + "\n" + file.parent)))
    )
      continue;
    const name = file?.group?.trim() ?? "";
    const members = groups.get(name) ?? [];
    members.push(t);
    groups.set(name, members);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, members]) => ({
      name,
      members: members.sort((a, b) => a.title.localeCompare(b.title)),
    }));
}

type Recommendation = NonNullable<ForkBotsListResult["recommendations"]>[number];
export interface BotSuggestion<T> {
  readonly thread: T;
  readonly recommendation: Recommendation;
}

export function botSuggestions<T extends BotThread & { readonly snoozedUntil?: string | null }>(
  bots: readonly T[],
  lists: readonly {
    readonly environmentId: EnvironmentId;
    readonly recommendations?: ForkBotsListResult["recommendations"];
  }[],
  input: {
    readonly nowMs: number;
    readonly routeThreadKey?: string | null;
    readonly kept?: readonly string[];
    readonly dismissed?: readonly string[];
  },
): BotSuggestion<T>[] {
  const keyOf = (t: T) => scopedThreadKey(scopeThreadRef(t.environmentId, t.id));
  const candidates = forkBotSessionTargets(bots).filter(
    (t) =>
      !t.botDeprioritized &&
      t.settledOverride !== "settled" &&
      !isForkBotChatting(t) &&
      !input.dismissed?.includes(keyOf(t)) &&
      !(t.snoozedUntil && Date.parse(t.snoozedUntil) > input.nowMs),
  );
  const byBot = new Map(candidates.map((t) => [t.environmentId + "\n" + t.botId, t]));
  const current = input.routeThreadKey
    ? bots.find(
        (t) => scopedThreadKey(scopeThreadRef(t.environmentId, t.id)) === input.routeThreadKey,
      )
    : undefined;
  const picks = new Map<T, BotSuggestion<T>>();
  for (const { environmentId, recommendations } of lists) {
    for (const recommendation of recommendations ?? []) {
      if (!recommendation.reason.trim()) continue;
      const thread = byBot.get(environmentId + "\n" + recommendation.botId);
      if (!thread || !(Date.parse(recommendation.expiresAt) > input.nowMs)) continue;
      if (
        recommendation.fromBotId &&
        (current?.environmentId !== environmentId || current.botId !== recommendation.fromBotId)
      )
        continue;
      if (!picks.has(thread) || recommendation.fromBotId)
        picks.set(thread, { thread, recommendation });
    }
  }
  const keptOrder = new Map((input.kept ?? []).map((key, index) => [key, index]));
  return [...picks.values()].sort((left, right) => {
    const leftKept = keptOrder.get(keyOf(left.thread));
    const rightKept = keptOrder.get(keyOf(right.thread));
    if (leftKept !== undefined && rightKept !== undefined) return leftKept - rightKept;
    if (leftKept !== undefined) return -1;
    if (rightKept !== undefined) return 1;
    return (
      Number(Boolean(right.recommendation.fromBotId)) -
      Number(Boolean(left.recommendation.fromBotId))
    );
  });
}

/** Open threads each bot thread owns, keyed by the owner's thread key, in the order given. */
export function ownedThreadsByBot<
  T extends Pick<EnvironmentThreadShell, "environmentId" | "ownerBotThreadId">,
>(threads: readonly T[]): Map<string, T[]> {
  const owned = new Map<string, T[]>();
  for (const thread of threads) {
    if (!thread.ownerBotThreadId) continue;
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.ownerBotThreadId));
    owned.set(key, [...(owned.get(key) ?? []), thread]);
  }
  return owned;
}

/** One thread per bot in each environment for a fleet-wide `/here`: its live thread over a settled helper. */
export function forkBotSessionTargets<
  T extends Pick<BotThread, "environmentId" | "botId" | "settledOverride">,
>(threads: readonly T[]): T[] {
  const byBot = new Map<string, T>();
  for (const thread of threads) {
    if (!thread.botId) continue;
    const key = JSON.stringify([thread.environmentId, thread.botId]);
    const current = byBot.get(key);
    if (
      current === undefined ||
      (current.settledOverride === "settled" && thread.settledOverride !== "settled")
    ) {
      byBot.set(key, thread);
    }
  }
  return [...byBot.values()];
}
