import { forkInboxTone } from "./forkInboxList.ts";
import { arrangeForkTasks, type ForkTaskEntry, type ForkTaskGroup } from "./forkTasks.ts";

/** Past its last day or on it, by this device's calendar. */
const isDueToday = ({ deadline }: ForkTaskEntry, nowMs: number) =>
  deadline !== undefined && forkInboxTone(deadline.date, nowMs) === "late";

/**
 * Fork: Tasks as a folder beside those of the Inbox, by how each is done. It lists the kinds the page
 * has, also one this app does not know. One with nothing in it is left out, unless it is open.
 */
export function forkTaskFolder(
  awake: readonly ForkTaskEntry[],
  groups: readonly ForkTaskGroup[],
  nowMs: number,
  open: string | undefined,
) {
  const due = (tasks: readonly ForkTaskEntry[]) =>
    tasks.filter((task) => isDueToday(task, nowMs)).length;
  return {
    today: due(awake),
    parts: arrangeForkTasks(awake, groups)
      .filter(({ kind, count }) => count > 0 || kind === open)
      .map(({ kind, tasks, groups: timed }) => ({
        kind,
        today: due([...timed.flatMap((group) => group.tasks), ...tasks]),
      })),
  };
}
