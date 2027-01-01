import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxAct, ForkShownRequest } from "@t3tools/contracts/forkInbox";
import { isForkSecretCardId } from "@t3tools/contracts/forkSecretCards";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { isDraftKey, isOpen } from "./ForkInboxTalk.ts";
import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

/**
 * Fork: a thread that shows another one's request. It keeps where to find it and nothing else. Every
 * command about a request names the thread that owns it, so showing it gives this thread no say.
 */

type Store = Pick<
  ProjectionStoreV2Shape,
  "getThread" | "getTurnItem" | "getRuntimeResponseContext"
>;
type Show = Extract<ForkInboxAct["change"], { type: "show" }>;
/** Reads a bot's reported item as the question it stands for. */
type ReadReported = (
  thread: OrchestrationV2AppThread,
  requestId: string,
) => OrchestrationV2UserInputQuestion | undefined;

/** More than anyone goes through at once. The oldest go first. */
const MAX_SHOWN = 50;

const GONE = "That request is not open any more.";
const SECRET =
  "A password, code or sign-in can only be dealt with in the thread that asked for it. Link to that thread instead.";

const isSignInQuestion = (
  question: Pick<OrchestrationV2UserInputQuestion, "forkSignInInstanceId" | "forkManualAuth">,
) => question.forkSignInInstanceId !== undefined || question.forkManualAuth === true;

const readShown = Effect.fn("ForkInboxShown.read")(function* (
  here: ThreadId,
  { threadId, requestId }: Show["requests"][number],
  store: Store,
  readReported: ReadReported,
) {
  if (isForkSecretCardId(requestId)) return yield* Effect.fail(SECRET);
  if (threadId === here) return yield* Effect.fail("That request is this thread's own.");
  const owner = yield* store.getThread(threadId);
  if (owner.archivedAt !== null || owner.deletedAt !== null) return yield* Effect.fail(GONE);
  if (isDraftKey(requestId)) {
    const item = yield* store.getTurnItem({ threadId, itemId: TurnItemId.make(requestId) });
    return item?.type === "comma_draft" && isOpen(item) ? undefined : yield* Effect.fail(GONE);
  }
  const { item, request } = yield* store.getRuntimeResponseContext(threadId, requestId);
  const question = request
    ? request.status === "pending" && item?.type === "user_input_request"
      ? item.questions[0]
      : undefined
    : readReported(owner, requestId);
  if (!question?.forkRevision) return yield* Effect.fail(GONE);
  if (isSignInQuestion(question)) return yield* Effect.fail(SECRET);
  return question.forkReportItemId;
});

/** The thread with these requests on its card, after those it shows already. */
export const showRequests = Effect.fn("ForkInboxShown.show")(function* (
  threadId: ThreadId,
  change: Show,
  store: Store,
  readReported: ReadReported,
  now: DateTime.Utc,
) {
  const added: ForkShownRequest[] = [];
  for (const ref of change.requests) {
    const itemId = yield* readShown(threadId, ref, store, readReported);
    added.push({ ...ref, ...(itemId ? { itemId } : {}), at: DateTime.formatIso(now) });
  }
  const thread = yield* store.getThread(threadId);
  const ids = new Set(added.map(({ requestId }) => requestId));
  const kept = (thread.forkShown ?? []).filter(({ requestId }) => !ids.has(requestId));
  return { ...thread, forkShown: [...kept, ...added].slice(-MAX_SHOWN) };
});

/** The user takes one off this thread's card. It stays open where it was asked. */
export const unshowRequest = (
  thread: OrchestrationV2AppThread,
  requestId: string,
): OrchestrationV2AppThread | null => {
  const left = thread.forkShown?.filter((shown) => shown.requestId !== requestId);
  return left && left.length < thread.forkShown!.length ? { ...thread, forkShown: left } : null;
};
