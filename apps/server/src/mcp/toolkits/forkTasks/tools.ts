// fork: tasks
import {
  ForkTask,
  ForkTaskContentFields,
  ForkTaskId,
  ForkTaskState,
} from "@t3tools/contracts/forkTasks";
import { PositiveInt } from "@t3tools/contracts/baseSchemas";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as ForkTasks from "../../../forkTasks/ForkTasks.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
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

const { threadId: _threadId, botId: _botId, ...listed } = ForkTask.fields;

export const ForkTaskToolkit = Toolkit.make(
  Tool.make("t3_user_task_give", {
    ...common,
    description:
      "Hand the user the one part of your work that only a person can do, on their Tasks page. Only for bots the user allowed. First do everything else. Being stuck, a failed tool or a missing login is never a reason. If a yes, an answer, a code or a sign-in is enough, use t3_ask_user or request_secret instead. One job per task. To change one, pass its taskId and version with every field again. ready:false while you still prepare it. The result arrives as a message.",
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
);
