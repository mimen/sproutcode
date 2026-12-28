import type { BotInboxCount } from "@t3tools/client-runtime/state/fork-bots-section";
import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import {
  forkThreadOwnerIds,
  sidebarRowStatusCompact,
  type SidebarRowLayout,
  type SidebarRowToken,
} from "@t3tools/client-runtime/thread-row-layout";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ComponentProps, ReactNode } from "react";

import type { SidebarSection } from "../Sidebar.logic";
import { BotInboxBadge } from "./ForkInboxBadge";
import { ForkThreadBotMark, ForkThreadOwners } from "./ForkThreadOwnerMark";
import { ForkDriftedTitle } from "./ForkTitleDrift";
import { sidebarRowItemFlexClassName } from "./sidebarRowLayout";

type RowThread = ComponentProps<typeof ForkThreadBotMark>["thread"] & {
  readonly id: ThreadId;
} & Parameters<typeof forkShowsTitleDrift>[0] &
  Parameters<typeof forkThreadOwnerIds>[0];

/** What a card's list item sets for the row inside it. Icon only keeps the words for screen readers. */
export const rowClassName = (layout: SidebarRowLayout) =>
  sidebarRowStatusCompact(layout) && "[&_[data-status-text]]:sr-only";

/** The name a row draws: a bot's icon before it, its marks after. */
export const rowTitle = (
  title: ReactNode,
  row: {
    readonly thread: RowThread;
    readonly inbox?: BotInboxCount | undefined;
  },
  isRenaming: boolean,
  stretches: boolean,
) => (
  <>
    <ForkThreadBotMark thread={row.thread} />
    {!isRenaming && forkShowsTitleDrift(row.thread) ? (
      <ForkDriftedTitle
        environmentId={row.thread.environmentId}
        threadId={row.thread.id}
        className={sidebarRowItemFlexClassName(
          { id: "title", form: null, key: "title" },
          stretches,
        )}
      >
        {title}
      </ForkDriftedTitle>
    ) : (
      title
    )}
    {row.inbox && !isRenaming ? <BotInboxBadge {...row.inbox} /> : null}
  </>
);

/** A pin draws where the layout puts it, and not at all under a pinned group's heading. */
export const forkShowsPin = (row: {
  readonly variant: string;
  readonly section?: SidebarSection | undefined;
  readonly layout: SidebarRowLayout;
}) =>
  !(row.variant === "outline" && row.section === "pinned") &&
  !row.layout.hidden.some((token) => token.id === "pin");

/** The layout items only the fork has. */
export function forkRowItem(
  token: SidebarRowToken,
  row: {
    readonly thread: RowThread;
    readonly pin: ReactNode;
  },
): ReactNode {
  if (token.id === "pin") return row.pin;
  if (token.id !== "owner") return null;
  const ownerIds = forkThreadOwnerIds(row.thread);
  return ownerIds.length === 0 ? null : (
    <ForkThreadOwners
      environmentId={row.thread.environmentId}
      ownerIds={ownerIds}
      names={token.form === "wide"}
    />
  );
}
