import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ForkTaskId } from "@t3tools/contracts/forkTasks";

import type { DetailRoutes } from "../routes.ts";

/** The Tasks page, or one task over it. */
export interface ForkTasksAppLink {
  readonly kind: "tasks";
  readonly task?: DetailRoutes["ForkTask"];
}

/** `tasks`, or `tasks/<environment>/<task>`. Takes the path's decoded segments. */
export function forkTasksAppLink(segments: ReadonlyArray<string | null>): ForkTasksAppLink | null {
  const [page, environmentId, taskId] = segments;
  if (page !== "tasks") return null;
  if (segments.length === 1) return { kind: "tasks" };
  if (segments.length !== 3 || !environmentId || !taskId) return null;
  return {
    kind: "tasks",
    task: { environmentId: EnvironmentId.make(environmentId), taskId: ForkTaskId.make(taskId) },
  };
}
