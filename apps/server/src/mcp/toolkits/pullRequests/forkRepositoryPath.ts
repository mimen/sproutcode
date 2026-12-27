// fork: pr-repository -- opens a PR from a checkout outside the thread's own project folder.
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { VcsUnsupportedOperationError } from "@t3tools/contracts/vcs";
import * as Effect from "effect/Effect";
import type * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as TaskFolders from "../../../workspace/TaskFolders.ts";
import { PullRequestForgeError } from "./tools.ts";

const PASS_PATH = "Pass repositoryPath, the absolute path of the checkout that has the branch.";

/** The folder a PR opens from: the one the agent names, or else the thread's own. */
export const forkPullRequestCwd = Effect.fn("PullRequestsToolkit.forkPullRequestCwd")(function* <R>(
  repositoryPath: string | undefined,
  own: Effect.Effect<string, PullRequestForgeError, R>,
  access: {
    readonly path: Path.Path;
    readonly thread: OrchestrationV2ThreadShell;
    readonly maxRuntimeMode: RuntimeMode | undefined;
  },
) {
  if (repositoryPath === undefined) {
    return yield* own.pipe(
      Effect.mapError((error) =>
        error.local === "several-repositories"
          ? new PullRequestForgeError({
              local: error.local,
              detail: `${error.detail} ${PASS_PATH}`,
            })
          : error,
      ),
    );
  }
  // Below Full access a person approves what the agent does outside the thread's folder.
  const { thread } = access;
  if (
    TaskFolders.projectCommandsForAgent(thread.linkOrigin, thread, access.maxRuntimeMode) !==
    "permitted"
  ) {
    return yield* new PullRequestForgeError({
      detail: "repositoryPath needs Full access. This thread opens PRs from its own project only.",
    });
  }
  if (!access.path.isAbsolute(repositoryPath)) {
    return yield* new PullRequestForgeError({
      detail: `repositoryPath must be absolute, not ${repositoryPath}.`,
    });
  }
  return repositoryPath;
});

const isNoRepository = Schema.is(VcsUnsupportedOperationError);

/** With `head`, git itself says so. Without it, looking for the folder's host fails first. */
const notARepository = (error: { readonly reason?: unknown; readonly cause?: unknown }) =>
  error.reason === "not_a_repository" || isNoRepository(error.cause);

export const forkCreateDetail = (
  error: { readonly message: string; readonly reason?: unknown; readonly cause?: unknown },
  repositoryPath: string | undefined,
) =>
  !notARepository(error)
    ? error.message
    : repositoryPath === undefined
      ? `This thread's folder is not a repository. Nothing was pushed. ${PASS_PATH}`
      : `${repositoryPath} is not a repository. Nothing was pushed.`;
