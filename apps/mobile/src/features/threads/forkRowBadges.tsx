import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";

import { ForkInboxCount } from "../home/ForkInboxCount";
import { ForkTitleDrift } from "./ForkTitleDrift";
import { selectedThreadRowColors } from "./thread-list-row-appearance";

/** fork: inbox, title-drift. What the fork shows at the end of a row's first line, or null. */
export function forkRowBadges(
  row: {
    readonly thread: EnvironmentThreadShell;
    readonly inboxCount?: number;
    readonly selected?: boolean;
    readonly selectionMode?: boolean;
    readonly preview?: boolean;
  },
  onRegenerateTitle: () => void,
) {
  const drifted = forkShowsTitleDrift(row.thread);
  if (!drifted && !row.inboxCount) return null;
  return (
    <>
      {drifted ? (
        <ForkTitleDrift
          iconTintClassName={
            row.selected ? selectedThreadRowColors.iconTintClassName : "accent-warning-foreground"
          }
          disabled={row.selectionMode === true || row.preview === true}
          onRegenerate={onRegenerateTitle}
        />
      ) : null}
      {row.inboxCount ? <ForkInboxCount count={row.inboxCount} /> : null}
    </>
  );
}
