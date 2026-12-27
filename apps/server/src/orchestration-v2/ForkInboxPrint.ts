import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import * as Effect from "effect/Effect";

import type * as PullRequestService from "../pullRequest/PullRequestService.ts";

/**
 * Fork: tells whether the code that merged is the code the user approved. A rebase moves lines and
 * makes new commits, so neither commit ids nor whole patches can say. The lines a file gains and
 * loses can.
 */

export type ForkPrints = Readonly<Record<string, string>>;

/** Past this the prints would weigh more than the request that carries them. */
const MAX_FILES = 200;
const MAX_PAGES = 40;

export function patchPrints(patch: string): ForkPrints {
  const files = new Map<string, string[]>();
  let lines: string[] | undefined;
  let inHunk = false;
  for (const line of patch.split("\n")) {
    const header = /^diff --git (?:"?a\/.*?"?) "?b\/(.*?)"?$/.exec(line);
    if (header) {
      lines = files.get(header[1]!) ?? [];
      files.set(header[1]!, lines);
      inHunk = false;
    } else if (line.startsWith("@@")) inHunk = true;
    else if (
      inHunk ? /^[+-]/.test(line) : /^(?:new|deleted|old) (?:file )?mode |^rename /.test(line)
    )
      lines?.push(line);
    // Its hashes are all a binary file's patch says, and a rebase keeps them.
    else if (!inHunk && line.startsWith("Binary files ")) lines?.push(line);
  }
  return Object.fromEntries(
    [...files].map(([path, changed]) => [path, canonicalJsonDigest(changed).slice(0, 16)]),
  );
}

export const changedPrints = (approved: ForkPrints, landed: ForkPrints) =>
  [...new Set([...Object.keys(approved), ...Object.keys(landed)])]
    .filter((path) => approved[path] !== landed[path])
    .sort();

/** Undefined where the host withholds part of the diff: half a comparison would vouch for the rest. */
export const readPrints = Effect.fn("ForkInboxPrint.read")(function* (
  pullRequests: Pick<PullRequestService.PullRequestService["Service"], "diff">,
  reference: PullRequestRef,
) {
  const patches: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const slice = yield* pullRequests.diff({ ...reference, ...(cursor ? { cursor } : {}) });
    if (slice.truncated || slice.omittedFileStats?.length) return undefined;
    patches.push(slice.patch);
    if (slice.nextCursor === null) {
      const prints = patchPrints(patches.join("\n"));
      return Object.keys(prints).length <= MAX_FILES ? prints : undefined;
    }
    cursor = slice.nextCursor;
  }
  return undefined;
});
