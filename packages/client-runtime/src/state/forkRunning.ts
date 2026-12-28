import type { EnvironmentThreadShell } from "./shell.ts";
import { isThreadRunWorking } from "./threadInbox.ts";

type RunningThread = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "botId" | "ownerBotThreadId" | "lineage" | "latestRun"
> &
  Parameters<typeof isThreadRunWorking>[0];

/** Everything running under one bot, or under a thread no bot owns. */
export interface RunningGroup<T> {
  readonly root: T;
  /** The root itself is running, as opposed to only what is under it. */
  readonly rootRunning: boolean;
  /** Longest running first. */
  readonly agents: readonly T[];
}

export const runningGroupSize = (group: RunningGroup<unknown>) =>
  group.agents.length + Number(group.rootRunning);

/** A provider's own subagent has activity and no run. */
export const runningStartedAt = (thread: Pick<EnvironmentThreadShell, "latestRun" | "runtime">) =>
  thread.runtime?.activityStartedAt ??
  thread.latestRun?.startedAt ??
  thread.latestRun?.requestedAt ??
  null;

/** An idle agent waits for work it started, which is listed as running itself. */
const isRunning = (thread: RunningThread) =>
  thread.runtime?.status !== "idle" && isThreadRunWorking(thread);

/**
 * What runs now, by the bot behind it: a helper counts under the thread that started it, and that
 * thread under the bot that owns it, however many steps up that is.
 */
export function runningGroups<T extends RunningThread>(threads: readonly T[]): RunningGroup<T>[] {
  const running = threads.filter(isRunning);
  if (running.length === 0) return [];
  const keyOf = (thread: T, id: string = thread.id) => `${thread.environmentId}\n${id}`;
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  const above = (thread: T) => {
    const id =
      thread.ownerBotThreadId ??
      (thread.lineage.relationshipToParent === "subagent" ? thread.lineage.parentThreadId : null);
    return id ? byKey.get(keyOf(thread, id)) : undefined;
  };
  const rootOf = (thread: T) => {
    const seen = new Set([thread]);
    let root = thread;
    while (!root.botId) {
      const next = above(root);
      if (!next || seen.has(next)) break;
      seen.add(next);
      root = next;
    }
    return root;
  };
  const groups = new Map<T, { rootRunning: boolean; agents: T[] }>();
  for (const thread of running) {
    const root = rootOf(thread);
    const group = groups.get(root) ?? { rootRunning: false, agents: [] };
    if (thread === root) group.rootRunning = true;
    else group.agents.push(thread);
    groups.set(root, group);
  }
  const started = (thread: T) => runningStartedAt(thread) ?? "9";
  return [...groups]
    .map(([root, group]) => ({
      root,
      rootRunning: group.rootRunning,
      agents: group.agents.sort((a, b) => started(a).localeCompare(started(b))),
    }))
    .sort(
      (a, b) =>
        runningGroupSize(b) - runningGroupSize(a) ||
        started(a.agents[0] ?? a.root).localeCompare(started(b.agents[0] ?? b.root)),
    );
}

export type RunningLevel = "usual" | "high" | "surge";

// Measured over two weeks on a 72-bot machine: 8 or fewer 89% of the time, over 20 1% of it.
export const RUNNING_USUAL = 8;
const RUNNING_SURGE = 20;

export const runningLevel = (count: number): RunningLevel =>
  count <= RUNNING_USUAL ? "usual" : count < RUNNING_SURGE ? "high" : "surge";
