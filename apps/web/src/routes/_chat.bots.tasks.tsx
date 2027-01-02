import { createFileRoute } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { TasksPage } from "../components/tasks/TasksPage";

// fork: tasks
export const Route = createFileRoute("/_chat/bots/tasks")({
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({
      /** One kind of task, as the sidebar links to it. Kept while one of them is open. */
      kind: Schema.optional(Schema.String),
      task: Schema.optional(Schema.String),
      /** The time to choose, by a block's key or a task's. */
      when: Schema.optional(Schema.String),
    }),
  ),
  component: () => <TasksPage {...Route.useSearch()} />,
});
