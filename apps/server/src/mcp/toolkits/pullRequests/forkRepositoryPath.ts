// fork: pr-repository -- opens a PR from a checkout outside the thread's own project folder.
import * as Effect from "effect/Effect";
import type * as Path from "effect/Path";

import { PullRequestForgeError } from "./tools.ts";

const PASS_PATH = "Pass repositoryPath, the absolute path of the checkout that has the branch.";

/** The folder a PR opens from: the one the agent names, or else the thread's own. */
export const forkPullRequestCwd = Effect.fn("PullRequestsToolkit.forkPullRequestCwd")(function* <R>(
  repositoryPath: string | undefined,
  own: Effect.Effect<string, PullRequestForgeError, R>,
  { fullAccess, path }: { readonly fullAccess: boolean; readonly path: Path.Path },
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
  if (!fullAccess) {
    return yield* new PullRequestForgeError({
      detail: "repositoryPath needs Full access. This thread opens PRs from its own project only.",
    });
  }
  if (!path.isAbsolute(repositoryPath)) {
    return yield* new PullRequestForgeError({
      detail: `repositoryPath must be absolute, not ${repositoryPath}.`,
    });
  }
  return repositoryPath;
});

export const forkCreateDetail = (
  error: { readonly message: string; readonly reason?: unknown },
  repositoryPath: string | undefined,
) =>
  error.reason !== "not_a_repository"
    ? error.message
    : repositoryPath === undefined
      ? `This thread's folder is not a repository. Nothing was pushed. ${PASS_PATH}`
      : `${repositoryPath} is not a repository. Nothing was pushed.`;
