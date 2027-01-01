// fork: tasks. Only the scheduler bot is offered the tool that plans the user's time, so every other
// agent's tool list stays as short as it was. The tool itself refuses the others too.
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { FORK_TASK_SCHEDULER } from "@t3tools/contracts/forkTaskPlan";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";

import type * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";

const schedulers = new Set<ThreadId>();

/** Notes, before a request's tools are listed, whether its thread is the scheduler's. */
export const makeNoteScheduler = Effect.fn("forkTaskScheduler.make")(function* (
  projections: Option.Option<ProjectionStore.ProjectionStoreV2["Service"]>,
) {
  const noted = yield* Cache.make({
    capacity: 1_000,
    timeToLive: Duration.minutes(1),
    lookup: (threadId: ThreadId) =>
      Option.isNone(projections)
        ? Effect.void
        : projections.value.getThreadShell(threadId).pipe(
            Effect.map((thread) => {
              if (thread?.botId === FORK_TASK_SCHEDULER) schedulers.add(threadId);
              else schedulers.delete(threadId);
            }),
            Effect.ignore,
          ),
  });
  return (threadId: ThreadId | undefined) =>
    threadId === undefined ? Effect.void : Cache.get(noted, threadId);
});

/** `McpSchema.EnabledWhen`: reads the caller from the request fiber, as the others do. */
export const forForkTaskScheduler = (): boolean => {
  const fiber = Fiber.getCurrent();
  const scope =
    fiber && Context.getOrUndefined(fiber.context, McpInvocationContext.McpInvocationContext);
  return scope?.thread !== undefined && schedulers.has(scope.thread.threadId);
};
