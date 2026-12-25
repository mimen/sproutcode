import type { PullRequestCheck } from "@t3tools/contracts/pullRequest";

interface CheckEntry {
  readonly check: PullRequestCheck;
  readonly workflowName: string | null;
  readonly at: string | null;
}

interface RawCheckOrigin {
  readonly name?: string | null | undefined;
  readonly context?: string | null | undefined;
  readonly workflowName?: string | null | undefined;
  readonly workflowRun?: {
    readonly event: string;
    readonly workflow: { readonly id: string };
  } | null | undefined;
}

const UNFINISHED_AT = new Set(["9999-12-31T23:59:59Z", "9999-12-31T23:59:58Z"]);

function trimmed(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function originOf(raw: RawCheckOrigin): string {
  if (raw.workflowRun != null) return `run:${raw.workflowRun.workflow.id}:${raw.workflowRun.event}`;
  return raw.workflowName !== undefined ? "app" : "status";
}

function keyOf(workflowName: string | null, name: string): string {
  return `${workflowName ?? ""}\0${name}`;
}

/**
 * Prevents a passing run from one GitHub event or app from hiding a failed run of the same
 * job name from another origin (Z1). Steps aside when any entry is still running/held, and
 * leaves `cancelled` runs untouched so cancelled duplicate push runs do not fail passing PRs.
 */
export function forkPreserveCrossOriginFailures(
  raw: ReadonlyArray<RawCheckOrigin> | null | undefined,
  entries: ReadonlyArray<CheckEntry>,
  dedupe: (entries: ReadonlyArray<CheckEntry>) => ReadonlyArray<PullRequestCheck>,
): ReadonlyArray<PullRequestCheck> {
  const base = dedupe(entries);
  if (!raw || raw.length < 2 || entries.length < 2) return base;

  // Reconstruct per-origin buckets for finished checks using raw entries aligned by (workflowName, name).
  const rawOriginsByKey = new Map<string, Set<string>>();
  for (const item of raw) {
    const name = trimmed(item.name) ?? trimmed(item.context);
    if (name === null) continue;
    const key = keyOf(trimmed(item.workflowName), name);
    let origins = rawOriginsByKey.get(key);
    if (!origins) {
      origins = new Set();
      rawOriginsByKey.set(key, origins);
    }
    origins.add(originOf(item));
  }

  const entriesByKey = new Map<string, Array<CheckEntry>>();
  for (const entry of entries) {
    const key = keyOf(entry.workflowName, entry.check.name);
    let list = entriesByKey.get(key);
    if (!list) {
      list = [];
      entriesByKey.set(key, list);
    }
    list.push(entry);
  }

  // Only inspect keys that actually have >1 distinct origin and no unfinished checks.
  const failingOverride = new Map<string, PullRequestCheck>();
  for (const [key, list] of entriesByKey) {
    if ((rawOriginsByKey.get(key)?.size ?? 0) < 2) continue;
    if (list.some((e) => e.check.status === "pending" || (e.at !== null && UNFINISHED_AT.has(e.at)))) {
      continue;
    }
    // Check per-origin latest status so a rerun within the SAME origin still supersedes its own failure.
    const latestByOrigin = new Map<string, { readonly at: string; readonly check: PullRequestCheck }>();
    let rawIndex = 0;
    for (const entry of list) {
      let origin = "unknown";
      while (rawIndex < raw.length) {
        const candidate = raw[rawIndex++]!;
        const cName = trimmed(candidate.name) ?? trimmed(candidate.context);
        if (cName === entry.check.name && trimmed(candidate.workflowName) === entry.workflowName) {
          origin = originOf(candidate);
          break;
        }
      }
      const at = entry.at ?? "";
      const prev = latestByOrigin.get(origin);
      if (!prev || at >= prev.at) {
        latestByOrigin.set(origin, { at, check: entry.check });
      }
    }
    let newestFailure: { readonly at: string; readonly check: PullRequestCheck } | undefined;
    for (const winner of latestByOrigin.values()) {
      if (winner.check.status !== "failure") continue;
      if (!newestFailure || winner.at >= newestFailure.at) newestFailure = winner;
    }
    if (newestFailure) failingOverride.set(key, newestFailure.check);
  }

  if (failingOverride.size === 0) return base;
  return base.map((check) => {
    for (const entry of entries) {
      if (entry.check.name !== check.name) continue;
      const override = failingOverride.get(keyOf(entry.workflowName, check.name));
      if (override && check.status !== "failure") return override;
    }
    return check;
  });
}
