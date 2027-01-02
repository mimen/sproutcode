import type { ForkInboxAct } from "@t3tools/contracts/forkInbox";
import { forkShips } from "@t3tools/contracts/forkInboxPullRequest";
import type {
  OrchestrationV2Command,
  OrchestrationV2DomainEvent,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { ForkPrints } from "./ForkInboxPrint.ts";
import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

/**
 * Fork: the user picks a way to ship a pull request and its agent lands and releases it. T3 merges
 * nothing. The item closes with the version there at that moment and a print of its changes, so what
 * merges can be told from what was approved. Words typed without a pick never do this.
 */

type Respond = Extract<OrchestrationV2Command, { type: "runtime-request.respond" }>;
/** What the transport read from the host. Without it the orchestrator takes no approval. */
export const LandingHeadChecked = Context.Reference<{
  readonly headSha?: string;
  readonly prints?: ForkPrints;
} | null>("t3/orchestration-v2/ForkLandingHeadChecked", { defaultValue: () => null });

/** The pull request an answer approves, or undefined for any other answer. */
export function approvedPullRequest(
  command: OrchestrationV2Command,
  item: OrchestrationV2TurnItem | null | undefined,
) {
  if (command.type !== "runtime-request.respond" || command.decision !== undefined)
    return undefined;
  const question = item?.type === "user_input_request" ? item.questions[0] : undefined;
  const pullRequest = question?.forkFacts?.pullRequest;
  if (!question || !pullRequest) return undefined;
  const hasFiles = Boolean(command.attachmentsByQuestionId?.[question.id]?.length);
  const ships = forkShips(question, command.answers?.[question.id], hasFiles);
  return ships ? { ...pullRequest, ...ships } : undefined;
}

/** The approval an answer carries, or undefined for any other. */
export const readLanding = Effect.fn("ForkInboxLanding.read")(function* (
  command: Respond,
  item: OrchestrationV2TurnItem | null | undefined,
) {
  const approved = approvedPullRequest(command, item);
  if (!approved) return undefined;
  if (command.createdBy !== "user")
    return yield* Effect.fail("Only the user can approve a pull request.");
  const checked = yield* LandingHeadChecked;
  if (!checked)
    return yield* Effect.fail("Could not check the pull request, so nothing was approved.");
  const { withChanges, number } = approved;
  const { prints, ...head } = checked;
  // With changes of theirs, what lands differs by their own wish, so there is nothing to compare.
  return {
    withChanges,
    landing: { number, ...head, ...(prints && !withChanges ? { prints } : {}) },
  };
});

/** Notes how an approved pull request ended. Its item stays closed and its bot is told nothing. */
export const recordLanded = Effect.fn("ForkInboxLanding.landed")(function* (
  threadId: ThreadId,
  change: Extract<ForkInboxAct["change"], { type: "landed" }>,
  store: Pick<ProjectionStoreV2Shape, "getRuntimeResponseContext">,
  now: DateTime.Utc,
) {
  const { item } = yield* store.getRuntimeResponseContext(threadId, change.requestId);
  if (item?.type !== "user_input_request" || !item.forkLanding || item.forkLanding.endedAs)
    return [];
  const { prints: _prints, ...landing } = item.forkLanding;
  const { endedAs, landedSha, changedFiles } = change;
  return [
    {
      type: "turn-item.updated",
      threadId,
      ...(item.nodeId ? { nodeId: item.nodeId } : {}),
      ...(item.runId ? { runId: item.runId } : {}),
      occurredAt: now,
      payload: {
        ...item,
        forkLanding: {
          ...landing,
          endedAs,
          ...(landedSha ? { landedSha } : {}),
          ...(changedFiles ? { changedFiles } : {}),
        },
        updatedAt: now,
      },
    },
  ] satisfies Array<Omit<OrchestrationV2DomainEvent, "id">>;
});
