// fork: tasks
import {
  ForkTask,
  ForkTaskContentFields,
  ForkTaskId,
  ForkTaskState,
} from "@t3tools/contracts/forkTasks";
import { ForkTaskBlock, ForkTaskScheduleFields } from "@t3tools/contracts/forkTaskPlan";
import { PositiveInt } from "@t3tools/contracts/baseSchemas";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as ForkTaskPlanner from "../../../forkTasks/ForkTaskPlanner.ts";
import * as ForkTasks from "../../../forkTasks/ForkTasks.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import { forForkTaskScheduler } from "../../forkTaskScheduler.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const common = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    ForkTasks.ForkTasks,
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
};

const { threadId: _threadId, botId: _botId, untold: _untold, ...listed } = ForkTask.fields;

/** What decides when a task can be done, and what it goes with. */
const planned = Struct.pick(ForkTask.fields, [
  ...(["id", "botId", "state", "title", "kind", "part", "minutes", "person"] as const),
  ...(["place", "hours", "deadline", "notBefore", "contact", "snoozedUntil"] as const),
]);
const { taskIds } = ForkTaskBlock.fields;

export const ForkTaskToolkit = Toolkit.make(
  Tool.make("t3_user_task_give", {
    ...common,
    description:
      "Hand the user the one part of your work that only a person can do, on their Tasks page. Only for bots. First do everything else. Being stuck, a failed tool or a missing login is never a reason. If a yes, an answer, a code or a sign-in is enough, use t3_ask_user or request_secret instead. One job per task. To change one, pass its taskId and version with every field again. ready:false while you still prepare it. The result arrives as a message.",
    parameters: Schema.Struct({
      ...ForkTaskContentFields,
      ready: Schema.optional(Schema.Boolean),
      taskId: Schema.optional(ForkTaskId),
      version: Schema.optional(PositiveInt),
    }),
    success: Schema.Struct({
      taskId: ForkTaskId,
      version: PositiveInt,
      state: ForkTaskState,
      note: Schema.String,
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(Tool.OpenWorld, false)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
  Tool.make("t3_user_task_withdraw", {
    ...common,
    description:
      "Take back a task you gave the user, once it is done another way or no longer needed.",
    parameters: Schema.Struct({ taskId: ForkTaskId }),
    success: Schema.Struct({ taskId: ForkTaskId, state: ForkTaskState }),
  })
    .annotate(Tool.OpenWorld, false)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
  Tool.make("t3_user_task_list", {
    ...common,
    description: "List the tasks you gave the user that are open or handed back.",
    parameters: Tool.EmptyParams,
    success: Schema.Struct({ tasks: Schema.Array(Schema.Struct(listed)) }),
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.OpenWorld, false)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
  Tool.make("t3_user_task_schedule", {
    ...common,
    dependencies: [...common.dependencies, ForkTaskPlanner.ForkTaskPlanner],
    description:
      "Plan when the user does their tasks, from every bot. Only for the scheduler. Call it with nothing to read the open tasks and their times. Group what goes together: the same place or area, calls in one sitting, real deadlines first. A suggestion is on no calendar. Write one only when a message says the user picked it, then report booked or failed.",
    parameters: Schema.Struct(ForkTaskScheduleFields),
    success: Schema.Struct({
      tasks: Schema.Array(Schema.Struct(planned)),
      blocks: Schema.Array(ForkTaskBlock),
      ignored: Schema.Array(Schema.Struct({ taskIds, start: Schema.String, end: Schema.String })),
      calendarReadAt: Schema.NullOr(Schema.String),
      notes: Schema.optional(Schema.Array(Schema.String)),
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(Tool.OpenWorld, false)
    .annotate(McpSchema.EnabledWhen, forForkTaskScheduler),
);
