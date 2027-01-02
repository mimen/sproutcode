import { arrangeForkTasks, type ForkTaskEntry, type ForkTaskGroup } from "./forkTasks.ts";

/**
 * Fork: Tasks as a folder beside those of the Inbox, by how each is done. It lists the kinds the page
 * has, also one this app does not know. One with nothing in it is left out, unless it is open.
 */
export const forkTaskFolder = (
  awake: readonly ForkTaskEntry[],
  groups: readonly ForkTaskGroup[],
  open: string | undefined,
) => ({
  count: awake.length,
  parts: arrangeForkTasks(awake, groups).flatMap(({ kind, count }) =>
    count > 0 || kind === open ? [{ kind, count }] : [],
  ),
});
