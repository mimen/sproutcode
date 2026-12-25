import { SourceControlRepositoryError } from "@t3tools/source-control-core/server/SourceControlRepositoryError";
import * as Effect from "effect/Effect";

const NON_EMPTY_DIR_RE = /already exists and is not an empty directory/i;
const INSPECT_ADVICE_RE = /\s*You can inspect what was checked out[\s\S]*$/i;

function hasGitCommandCause(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current != null; depth += 1) {
    if (typeof current === "object" && "_tag" in current && current._tag === "GitCommandError") {
      return true;
    }
    current = typeof current === "object" && "cause" in current ? current.cause : null;
  }
  return false;
}

/**
 * Cleans up a partial clone immediately when Git itself fails, except when Git refused a
 * non-empty folder, so later Retry or Remove project never deletes a hand-made checkout (AC1).
 */
export const forkCleanupFailedGitClone = Effect.fn("ProjectCloneTracker.cleanupFailedGitClone")(
  function* <E>(
    error: E,
    destinationPath: string,
    discardClone: (path: string) => Effect.Effect<void, unknown>,
  ) {
    const detail =
      error instanceof SourceControlRepositoryError
        ? error.detail
        : error instanceof Error
          ? error.message
          : "";
    if (!hasGitCommandCause(error) || NON_EMPTY_DIR_RE.test(detail)) {
      return yield* Effect.fail(error);
    }
    yield* discardClone(destinationPath).pipe(Effect.ignore);
    if (error instanceof SourceControlRepositoryError && INSPECT_ADVICE_RE.test(error.detail)) {
      return yield* Effect.fail(
        new SourceControlRepositoryError({
          operation: error.operation,
          provider: error.provider,
          detail: error.detail.replace(INSPECT_ADVICE_RE, "").trimEnd(),
          cause: error.cause,
        }) as unknown as E,
      );
    }
    return yield* Effect.fail(error);
  },
);
