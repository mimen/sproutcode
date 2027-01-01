// fork: tasks
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";

import * as ForkTaskPlanner from "../../../forkTasks/ForkTaskPlanner.ts";
import * as ForkTasks from "../../../forkTasks/ForkTasks.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { dispatchFailure } from "../../threadAccess.ts";
import { ForkTaskToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const giver = Effect.fn("ForkTaskToolkit.giver")(function* () {
  const { thread } = yield* McpInvocationContext.McpInvocationContext;
  if (!thread || thread.subagent)
    return yield* invalid("Only a bot's own thread can hand the user a task.");
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const shell = yield* threads
    .getThreadShell(thread.threadId)
    .pipe(Effect.mapError(dispatchFailure));
  return { threadId: thread.threadId, botId: shell?.botId };
});
const refused = Effect.mapError((error: ForkTasks.ForkTaskRefused | OrchestratorMcpFailure) =>
  error._tag === "ForkTaskRefused" ? invalid(error.message) : error,
);

export const layer = McpToolAccess.toLayer(ForkTaskToolkit, {
  t3_user_task_give: McpToolAccess.actsAsCaller(({ ready, taskId, version, ...content }) =>
    Effect.gen(function* () {
      if ((taskId === undefined) !== (version === undefined))
        return yield* invalid("Pass taskId and version together to change a task.");
      const tasks = yield* ForkTasks.ForkTasks;
      const { task, note } = yield* tasks.give(yield* giver(), {
        content,
        ready: ready !== false,
        ...(taskId && version ? { change: { taskId, version } } : {}),
      });
      return {
        taskId: task.id,
        version: task.version,
        state: task.state,
        note:
          note ??
          "It is on the user's Tasks page. You get a message when they finish it, hand it back or drop it. Keep working on the rest.",
      };
    }).pipe(refused),
  ),
  t3_user_task_withdraw: McpToolAccess.actsAsCaller(({ taskId }) =>
    Effect.gen(function* () {
      const tasks = yield* ForkTasks.ForkTasks;
      const task = yield* tasks.withdraw(yield* giver(), taskId);
      return { taskId: task.id, state: task.state };
    }).pipe(refused),
  ),
  t3_user_task_list: McpToolAccess.actsAsCaller(() =>
    Effect.gen(function* () {
      const tasks = yield* ForkTasks.ForkTasks;
      const listed = yield* tasks.listFor(yield* giver());
      return { tasks: listed.map(({ threadId: _threadId, botId: _botId, ...task }) => task) };
    }).pipe(refused),
  ),
  t3_user_task_schedule: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const planner = yield* ForkTaskPlanner.ForkTaskPlanner;
      const { tasks, blocks, ignored, readAt, notes } = yield* planner.schedule(
        yield* giver(),
        input,
      );
      return {
        tasks,
        blocks,
        ignored: ignored.map(({ taskIds, start, end }) => ({ taskIds, start, end })),
        calendarReadAt: readAt,
        ...(notes.length ? { notes } : {}),
      };
    }).pipe(refused),
  ),
});
