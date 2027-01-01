import { createFileRoute } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { TasksPage } from "../components/tasks/TasksPage";

// fork: tasks
export const Route = createFileRoute("/_chat/bots/tasks")({
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({ task: Schema.optional(Schema.String) }),
  ),
  component: () => <TasksPage {...Route.useSearch()} />,
});
