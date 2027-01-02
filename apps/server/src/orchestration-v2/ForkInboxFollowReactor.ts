import { CommandId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxAct, ForkInboxFollower } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2StoredEvent } from "@t3tools/contracts/orchestrationV2";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import { makeForkTaskTeller } from "../forkTasks/forkTaskTell.ts";
import { forkParked } from "../serverActivation.ts";
import {
  askedPullRequest,
  followedEnded,
  type FollowedRequest,
  followedReopened,
} from "./ForkInboxFollowers.ts";
import { readFollowed } from "./forkFollowedRequests.ts";
import * as Orchestrator from "./Orchestrator.ts";

/** Time for the user to take an answer back before another thread acts on it. */
export const TELL_FOLLOWERS_AFTER = Duration.seconds(15);
const TRY_AGAIN_AFTER = Duration.minutes(5);
const ONCE_MOVED =
  "This comes from the machine you were on before you moved here. What you ask here is posted on its own.";

/** Fork: tells the threads that wait for another one's request how it ended. */
export class ForkInboxFollowReactor extends Context.Service<
  ForkInboxFollowReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly drain: Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ForkInboxFollowReactor") {}

/** What an event asks of this reactor. Most ask nothing, so most never reach the database. */
function asks({ event, commandId }: OrchestrationV2StoredEvent) {
  switch (event.type) {
    case "turn-item.updated":
      return event.payload.type === "user_input_request" && event.payload.forkFollowers?.length
        ? { settled: null }
        : undefined;
    case "thread.deleted":
    case "thread.archived":
      return { settled: null };
    case "thread.settled":
      // A chat with a bot ends and the bot goes on. And T3 settles an idle thread by itself, which
      // must not cost it the answer it waits for.
      return event.payload.settledOverride !== "settled" || event.payload.handoff
        ? undefined
        : { settled: commandId?.startsWith("server:auto-settle:") ? null : event.threadId };
    default:
      return undefined;
  }
}

const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const sql = yield* SqlClient.SqlClient;
  const tell = yield* makeForkTaskTeller;

  const note = Effect.fn("ForkInboxFollowReactor.note")(function* (
    { item: { threadId, requestId } }: FollowedRequest,
    { threadId: followerId }: ForkInboxFollower,
    now: Extract<ForkInboxAct["change"], { type: "followed" }>["now"],
  ) {
    const at = DateTime.toEpochMillis(yield* DateTime.now);
    yield* orchestrator.dispatch({
      type: "fork.inbox.act",
      commandId: CommandId.make(
        `server:fork-inbox-followed:${requestId}:${followerId}:${now}:${at}`,
      ),
      threadId,
      change: { type: "followed", requestId, followerId, now },
    });
  });

  /** How long until the next look, or nothing when no thread has anything left to hear. */
  const look = Effect.fn("ForkInboxFollowReactor.look")(function* (settled: ThreadId | null) {
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    const { requests, unreadable } = yield* readFollowed(sql).pipe(NodeSqliteClient.readOnly);
    let wait: number | undefined;
    const again = (ms: number) => (wait = Math.min(wait ?? ms, ms));
    for (const request of requests) {
      const { item, askerGone, over } = request;
      const open = item.status === "waiting";
      for (const follower of item.forkFollowers ?? []) {
        const gone = askerGone || (open && askedPullRequest(item) !== follower.about);
        const due = gone || open === (follower.told === true);
        const ended = gone || !open;
        const step = Effect.gen(function* () {
          // The user put it away, or it is gone itself, so nothing may wake it.
          if (over.has(follower.threadId) || follower.threadId === settled)
            return yield* note(request, follower, "gone");
          if (!due) return;
          if (!gone && !open) {
            const since = item.completedAt ? DateTime.toEpochMillis(item.completedAt) : nowMs;
            const left = since + Duration.toMillis(TELL_FOLLOWERS_AFTER) - nowMs;
            if (left > 0) return void again(left);
          }
          const told = yield* tell(
            follower.threadId,
            `fork-follow:${item.requestId}:${follower.threadId}:${gone ? "gone" : ended ? "ended" : "open"}`,
            ended
              ? followedEnded(request, follower.about)
              : followedReopened(request, follower.about),
            [],
            ONCE_MOVED,
          );
          if (!told) return void again(Duration.toMillis(TRY_AGAIN_AFTER));
          yield* note(request, follower, gone ? "gone" : ended ? "told" : "waiting");
        });
        yield* step.pipe(
          Effect.catchCauseIf(
            (cause) => !Cause.hasInterruptsOnly(cause),
            (cause) => {
              again(Duration.toMillis(TRY_AGAIN_AFTER));
              return Effect.logWarning("inbox: a thread that waits for an answer was not told", {
                requestId: item.requestId,
                follower: follower.threadId,
                cause: Cause.pretty(cause),
              });
            },
          ),
        );
      }
    }
    if (unreadable > 0)
      yield* Effect.logWarning("inbox: followed requests cannot be read", { unreadable });
    return wait;
  });

  const start: ForkInboxFollowReactor["Service"]["start"] = Effect.fn(
    "ForkInboxFollowReactor.start",
  )(function* () {
    const scope = yield* Effect.scope;
    yield* forkParked(
      Stream.runForEach(orchestrator.streamStoredEvents, (stored) => {
        const asked = asks(stored);
        return asked ? worker.enqueue({ ...asked, scope }) : Effect.void;
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning("inbox: follower stream failed", { cause })),
      ),
    );
    yield* forkParked(worker.enqueue({ settled: null, scope }));
  });
  const worker: {
    readonly enqueue: (input: {
      readonly settled: ThreadId | null;
      readonly scope: Scope.Scope;
    }) => Effect.Effect<void>;
    readonly drain: Effect.Effect<void>;
  } = yield* makeDrainableWorker(
    ({ settled, scope }: { readonly settled: ThreadId | null; readonly scope: Scope.Scope }) =>
      look(settled).pipe(
        Effect.flatMap((wait) =>
          wait === undefined
            ? Effect.void
            : Effect.sleep(Duration.millis(wait)).pipe(
                Effect.andThen(Effect.suspend(() => worker.enqueue({ settled: null, scope }))),
                Effect.forkIn(scope),
                Effect.asVoid,
              ),
        ),
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterruptsOnly(cause),
          (cause) =>
            Effect.logWarning("inbox: could not look at who waits for an answer", {
              cause: Cause.pretty(cause),
            }),
        ),
      ),
  );

  return ForkInboxFollowReactor.of({ start, drain: worker.drain });
});

export const layer = Layer.effect(ForkInboxFollowReactor, make);
