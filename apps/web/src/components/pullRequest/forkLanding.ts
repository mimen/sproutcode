import type { PullRequestAction } from "@t3tools/contracts/pullRequest";

/** Ways to merge that go where the agent ships the pull request: the user answers its request. */
export const withoutMerge = (action: PullRequestAction) =>
  action === "merge" || action === "enable-auto-merge";
