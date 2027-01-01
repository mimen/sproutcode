import type { T3McpToolDefinition, T3McpToolSummaryAction } from "./t3McpToolPresentation.ts";

type Define = (
  labels: T3McpToolDefinition["labels"],
  summaryAction: T3McpToolSummaryAction,
) => T3McpToolDefinition;

/** Fork: how a work log names the tools of the Inbox and the bots. */
export const forkToolDefinitions = (tool: Define) => ({
  t3_ask_user: tool(["Ask", "Asking", "Asked", "the user"], "question-list"),
  t3_list_requests: tool(["List", "Listing", "Listed", "open decisions"], "question-list"),
  t3_show_request: tool(["Show", "Showing", "Showed", "a decision"], "question-list"),
  t3_update_request: tool(["Update", "Updating", "Updated", "a decision"], "question-read"),
  t3_bot_status: tool(["Report", "Reporting", "Reported", "bot status"], "thread-update"),
});
