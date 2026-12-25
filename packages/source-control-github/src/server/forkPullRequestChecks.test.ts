import { expect, it } from "vite-plus/test";

import { pullRequestChecksFromContexts } from "./gitHubPullRequestJson.ts";

it("keeps a failed pull_request check visible when a later push run of the same job passes (Z1)", () => {
  const result = pullRequestChecksFromContexts([
    {
      name: "test",
      status: "COMPLETED",
      conclusion: "FAILURE",
      workflowName: "CI",
      completedAt: "2026-12-24T10:00:00Z",
      workflowRun: { event: "pull_request", runNumber: 1, workflow: { id: "wf-1" } },
    },
    {
      name: "test",
      status: "COMPLETED",
      conclusion: "SUCCESS",
      workflowName: "CI",
      completedAt: "2026-12-24T10:05:00Z",
      workflowRun: { event: "push", runNumber: 2, workflow: { id: "wf-1" } },
    },
  ]);

  expect(result.checksState).toBe("failing");
  expect(result.checks[0]?.status).toBe("failure");
});

it("does not turn a passing PR failing when a duplicate push run was cancelled (Z1)", () => {
  const result = pullRequestChecksFromContexts([
    {
      name: "test",
      status: "COMPLETED",
      conclusion: "CANCELLED",
      workflowName: "CI",
      completedAt: "2026-12-24T10:00:00Z",
      workflowRun: { event: "push", runNumber: 1, workflow: { id: "wf-1" } },
    },
    {
      name: "test",
      status: "COMPLETED",
      conclusion: "SUCCESS",
      workflowName: "CI",
      completedAt: "2026-12-24T10:05:00Z",
      workflowRun: { event: "pull_request", runNumber: 2, workflow: { id: "wf-1" } },
    },
  ]);

  expect(result.checksState).toBe("passing");
  expect(result.checks[0]?.status).toBe("success");
});

it("still lets a rerun in the same workflow event supersede its own earlier failure (Z1)", () => {
  const result = pullRequestChecksFromContexts([
    {
      name: "test",
      status: "COMPLETED",
      conclusion: "FAILURE",
      workflowName: "CI",
      completedAt: "2026-12-24T10:00:00Z",
      workflowRun: { event: "pull_request", runNumber: 1, workflow: { id: "wf-1" } },
    },
    {
      name: "test",
      status: "COMPLETED",
      conclusion: "SUCCESS",
      workflowName: "CI",
      completedAt: "2026-12-24T10:05:00Z",
      workflowRun: { event: "pull_request", runNumber: 2, workflow: { id: "wf-1" } },
    },
  ]);

  expect(result.checksState).toBe("passing");
  expect(result.checks[0]?.status).toBe("success");
});
