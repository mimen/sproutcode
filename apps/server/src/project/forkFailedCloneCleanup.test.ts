import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { SourceControlRepositoryError } from "@t3tools/source-control-core/server/SourceControlRepositoryError";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { forkCleanupFailedGitClone } from "./forkFailedCloneCleanup.ts";

it.effect("discards partial files on a Git failure and strips stale checkout advice (AC1)", () =>
  Effect.gen(function* () {
    const discarded: Array<string> = [];
    const error = new SourceControlRepositoryError({
      operation: "cloneRepository",
      provider: SourceControlProviderKind.make("github"),
      detail:
        "Clone failed during checkout. You can inspect what was checked out with 'git status'.",
      cause: { _tag: "GitCommandError", detail: "lfs failed" },
    });

    const result = yield* forkCleanupFailedGitClone(error, "/tmp/repo", (path) =>
      Effect.sync(() => {
        discarded.push(path);
      }),
    ).pipe(Effect.flip);

    assert.deepEqual(discarded, ["/tmp/repo"]);
    assert.strictEqual(result.detail, "Clone failed during checkout.");
  }),
);

it.effect(
  "never deletes a destination folder when Git refused a non-empty directory or on non-Git errors (AC1)",
  () =>
    Effect.gen(function* () {
      const discarded: Array<string> = [];
      const discard = (path: string) =>
        Effect.sync(() => {
          discarded.push(path);
        });

      const nonEmpty = new SourceControlRepositoryError({
        operation: "cloneRepository",
        provider: SourceControlProviderKind.make("github"),
        detail: "fatal: destination path '/tmp/repo' already exists and is not an empty directory.",
        cause: { _tag: "GitCommandError", detail: "non-empty" },
      });
      yield* forkCleanupFailedGitClone(nonEmpty, "/tmp/repo", discard).pipe(Effect.flip);

      const nonGit = new SourceControlRepositoryError({
        operation: "cloneRepository",
        provider: SourceControlProviderKind.make("github"),
        detail: "Destination folder is not empty.",
      });
      yield* forkCleanupFailedGitClone(nonGit, "/tmp/repo", discard).pipe(Effect.flip);

      assert.deepEqual(discarded, []);
    }),
);
