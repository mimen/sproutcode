import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxAct, ForkInboxFollower } from "@t3tools/contracts/forkInbox";
import type { ForkInboxPullRequestRef } from "@t3tools/contracts/forkInboxFacts";
import { readForkPullRequestEnding } from "@t3tools/contracts/forkInboxPullRequest";
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

/**
 * Fork: a second thread that asks about a pull request the user is already asked about. Its question
 * is not posted. It waits for that answer, and stands on the request it waits for, so the request and
 * who waits for it change under one lock. The answer never approves anything for it.
 */

type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
type Follow = Extract<ForkInboxAct["change"], { type: "follow" }>;
type Followed = Extract<ForkInboxAct["change"], { type: "followed" }>;
type Store = Pick<ProjectionStoreV2Shape, "getRuntimeResponseContext">;

/** A pull request by host, repository and number, and nothing else. */
export const pullRequestKey = ({
  host,
  repository,
  number,
}: Pick<ForkInboxPullRequestRef, "host" | "repository" | "number">) =>
  `${host ?? "github.com"}/${repository}#${number}`.toLowerCase();

/** The pull request a request names in its own field. A link in its text is only a link. */
export const askedPullRequest = (item: Pick<QuestionItem, "questions">) => {
  const named = item.questions[0]?.forkFacts?.pullRequest;
  return named && pullRequestKey(named);
};

const withFollowers = (
  item: QuestionItem,
  followers: ReadonlyArray<ForkInboxFollower>,
  now: DateTime.Utc,
) => {
  const { forkFollowers: _before, ...rest } = item;
  return [
    {
      type: "turn-item.updated",
      threadId: item.threadId,
      ...(item.nodeId ? { nodeId: item.nodeId } : {}),
      ...(item.runId ? { runId: item.runId } : {}),
      occurredAt: now,
      payload: {
        ...rest,
        ...(followers.length ? { forkFollowers: followers } : {}),
        updatedAt: now,
      },
    },
  ] satisfies Array<Omit<OrchestrationV2DomainEvent, "id">>;
};

/** Refused unless the request is still open and about that pull request, so no wait is in vain. */
export const follow = Effect.fn("ForkInboxFollowers.follow")(function* (
  threadId: ThreadId,
  { requestId, follower }: Follow,
  store: Store,
  now: DateTime.Utc,
) {
  const { item, request } = yield* store.getRuntimeResponseContext(threadId, requestId);
  if (
    follower.threadId === threadId ||
    item?.type !== "user_input_request" ||
    request?.status !== "pending" ||
    askedPullRequest(item) !== follower.about
  )
    return yield* Effect.fail("That request is not open any more, or about something else.");
  const others = (item.forkFollowers ?? []).filter((one) => one.threadId !== follower.threadId);
  return withFollowers(item, [...others, follower], now);
});

export const followed = Effect.fn("ForkInboxFollowers.followed")(function* (
  threadId: ThreadId,
  { requestId, followerId, now: stands }: Followed,
  store: Store,
  now: DateTime.Utc,
) {
  const { item } = yield* store.getRuntimeResponseContext(threadId, requestId);
  if (item?.type !== "user_input_request") return [];
  const before = item.forkFollowers ?? [];
  const after = before.flatMap((one): ForkInboxFollower[] => {
    if (one.threadId !== followerId) return [one];
    if (stands === "gone") return [];
    const { told: _told, ...waiting } = one;
    return [stands === "told" ? { ...waiting, told: true } : waiting];
  });
  return before.length === 0 ? [] : withFollowers(item, after, now);
});

const QUOTE_MAX = 600;
const quote = (text: string) => {
  const line = text.trim().replaceAll(/\s+/g, " ");
  return `"${line.length > QUOTE_MAX ? `${line.slice(0, QUOTE_MAX)}…` : line}"`;
};

/** The request a thread waits for, as it reads now. */
export interface FollowedRequest {
  /** The title of the thread that asked. */
  readonly asker: string;
  readonly item: QuestionItem;
  /** Its thread was deleted, archived or settled, or moved to another machine. */
  readonly askerGone: boolean;
}

/** What the agent reads instead of a request id. It has to see at once whether its own question differs. */
export const notPostedNote = ({ asker, item }: Pick<FollowedRequest, "asker" | "item">) => {
  const asked = item.questions[0]!;
  const options = asked.options.map(({ label }) => label).join(", ");
  return [
    `NOT POSTED: your question about ${askedPullRequest(item)}. The user is already asked about that pull request by the thread ${quote(asker)}:`,
    `${quote(asked.question)}${options ? ` Options: ${options}.` : ""}`,
    "Does that settle yours? Then do nothing. T3 sends you a message when it ends, and that answer is never an approval for you.",
    "Does yours ask something else, such as which wording to use? Call t3_ask_user with it again now, and it is posted.",
  ].join("\n");
};

const ASK_YOURSELF =
  "Nobody asks the user about it now. If your work still needs an answer, ask it yourself with t3_ask_user.";
const NO_APPROVAL =
  "This answer went to that thread and approves nothing for you: do not merge, release or send anything because of it. They have decided this, so do not ask them the same again.";
const THEY_SHIP =
  "That approves the pull request for that thread alone, which merges and releases it. Do not do that yourself, and do not ask whether to ship it: they have decided. If your work waits for the merge, watch the pull request.";

/** What a thread that waited hears once the request ended. `about` is the pull request it asked about. */
export function followedEnded({ asker, item, askerGone }: FollowedRequest, about: string) {
  const asked = item.questions[0]!;
  const from = `The thread ${quote(asker)}`;
  const open = item.status === "waiting";
  const answer = item.questionAnswer?.answers[asked.id];
  const words = (Array.isArray(answer) ? answer.join(", ") : String(answer ?? "")).trim();
  const ending = readForkPullRequestEnding(words);
  const what = (() => {
    if (open && !askerGone)
      return `${from} now asks the user about something else. ${ASK_YOURSELF}`;
    if (open) return `${from} is closed or has moved away, with its question open. ${ASK_YOURSELF}`;
    if (ending)
      return `The pull request was ${ending.state === "merged" ? "merged" : "closed without merging"}, which ended the question. Carry on with what waited on it, and do not ask about it again.`;
    if (item.forkExpired)
      return `The date on the question passed without an answer. ${ASK_YOURSELF}`;
    if (item.status === "cancelled")
      return item.forkResolvedBy === "user"
        ? `The user dismissed the question without an answer. That is neither a yes nor a no. Ask only if your work cannot go on without one.`
        : `${from} took its question back${item.title ? `: ${quote(item.title)}` : "."} ${ASK_YOURSELF}`;
    return [
      `${from} asked ${quote(asked.question)}`,
      `The user answered ${quote(words)}.`,
      item.forkLanding ? THEY_SHIP : NO_APPROVAL,
    ].join("\n");
  })();
  return `[T3 Code: the question you wait for, about ${about}, has ended]\n${what}`;
}

/** After an answer it already heard of was taken back. */
export const followedReopened = ({ asker, item }: FollowedRequest, about: string) =>
  `[T3 Code: the question you wait for, about ${about}, is open again]\nThe earlier answer no longer counts. The thread ${quote(asker)} asks the user again: ${quote(item.questions[0]!.question)}\nT3 tells you when it ends.`;
