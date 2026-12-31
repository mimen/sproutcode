import { useAtomValue } from "@effect/atom-react";
import {
  evaluatePullRequestShipGate,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxPullRequestLiveState,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxPullRequestRefTarget,
  forkInboxPullRequestTarget,
  isForkInboxPullRequestUnreadable,
} from "@t3tools/client-runtime/state/fork-inbox-pull-request";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { pullRequestHostAnswer } from "@t3tools/client-runtime/state/pull-requests";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { useGT } from "gt-react";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useProjects, useServerConfigs } from "../../state/entities";
import { pullRequestEnvironment } from "../../state/pullRequests";
import { environmentThreadShells } from "../../state/threads";

const EMPTY_PR_ATOM = Atom.make(new Map<string, ForkInboxPullRequestLiveState>());

/**
 * Reads live GitHub PR state (`allowStale: false`) for PR entries inside expanded PR batches,
 * and provides a fresh revalidator called right before `Ship all N` dispatches.
 */
export function useInboxBatchPullRequests(
  entries: readonly ForkInboxEntry[],
  override?: ReadonlyMap<string, ForkInboxPullRequestLiveState>,
) {
  const gt = useGT();
  const projects = useProjects();
  const serverConfigs = useServerConfigs();
  const shells = useAtomValue(environmentThreadShells.threadShellsAtom);

  const shellByKey = new Map(shells.map((shell) => [`${shell.environmentId}\n${shell.id}`, shell]));

  const prAtom = (() => {
    if (override || entries.length === 0) return EMPTY_PR_ATOM;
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
      const states = new Map<string, ForkInboxPullRequestLiveState>();
      for (const { entryId, target } of targets) {
        if (!target) {
          states.set(entryId, { loading: false, failed: true, detail: null });
          continue;
        }
        const result = get(
          pullRequestHostAnswer(
            pullRequestEnvironment.detail({
              environmentId: target.environmentId,
              input: { ...target.reference, allowStale: false },
            }),
          ),
        );
        if (result._tag === "Initial" || result.waiting) {
          states.set(entryId, { loading: true, failed: false, detail: null });
        } else if (result._tag === "Failure") {
          const failure = Cause.squash(result.cause);
          states.set(entryId, {
            loading: false,
            failed: true,
            detail: isForkInboxPullRequestUnreadable(failure) ? null : null,
          });
        } else {
          states.set(entryId, { loading: false, failed: false, detail: result.value });
        }
      }
      return states;
    });
  })();

  const queried = useAtomValue(prAtom);
  const liveByEntryId = override ?? queried;

  const revalidatePullRequest = async (
    entry: ForkInboxEntry,
    item: ForkInboxQuestionItem,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }> => {
    if (override) {
      const gate = evaluatePullRequestShipGate(override.get(forkInboxEntryId(entry)));
      return gate.ok ? { ok: true } : { ok: false, reason: gateReasonText(gate.code, gt) };
    }
    const shell = shellByKey.get(`${entry.environmentId}\n${entry.threadId}`);
    const target = forkInboxPullRequestTarget({
      entry,
      item,
      projects,
      configLoaded: (id) => serverConfigs.has(id),
      projectId: shell?.projectId,
    });
    if (!target) return { ok: false, reason: gt`Pull request status could not be verified.` };
    const detailAtom = pullRequestHostAnswer(
      pullRequestEnvironment.detail({
        environmentId: target.environmentId,
        input: { ...target.reference, allowStale: false },
      }),
    );
    appAtomRegistry.refresh(detailAtom);
    const detail = await Effect.runPromise(
      AtomRegistry.getResult(appAtomRegistry, detailAtom, { suspendOnWaiting: true }).pipe(
        Effect.timeout("10 seconds"),
        Effect.orElseSucceed(() => null),
      ),
    );
    const gate = evaluatePullRequestShipGate({
      loading: false,
      failed: detail === null,
      detail,
    });
    return gate.ok ? { ok: true } : { ok: false, reason: gateReasonText(gate.code, gt) };
  };

  return { liveByEntryId, revalidatePullRequest };
}

export function gateReasonText(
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
      return gt`PR is no longer open`;
    case "draft":
      return gt`Draft PR cannot be batch-shipped`;
    case "conflicts":
      return gt`Merge conflicts`;
    case "unmergeable":
      return gt`PR is not mergeable`;
    case "checks-failed":
      return gt`Checks failed`;
    case "checks-running":
      return gt`Checks still running`;
    case "checks-missing":
      return gt`Required checks have not passed`;
    case "ambiguous-label":
      return gt`Selected PRs do not share one unambiguous ship option`;
  }
}
