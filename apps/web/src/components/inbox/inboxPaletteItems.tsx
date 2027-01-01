import {
  FORK_INBOX_FOLDERS,
  forkInboxPlaceLabels,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import type { useNavigate } from "@tanstack/react-router";
import type { useMessages } from "gt-react";

import { type CommandPaletteActionItem, ITEM_ICON_CLASS } from "../CommandPalette.logic";
import { InboxPlaceIcon } from "./InboxPlaceIcon";

/** fork: inbox. Opens one place of the Inbox from the command palette. */
export const inboxPaletteItems = (
  m: ReturnType<typeof useMessages>,
  navigate: ReturnType<typeof useNavigate>,
): CommandPaletteActionItem[] => {
  const labels = forkInboxPlaceLabels(m);
  return FORK_INBOX_FOLDERS.flatMap(({ id, parts }) => [id, ...parts])
    .filter((place) => place !== "inbox")
    .map((place) => ({
      kind: "action",
      value: `action:inbox:${place}`,
      searchTerms: ["inbox", labels[place]],
      title: labels[place],
      icon: <InboxPlaceIcon place={place} className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({ to: "/bots/questions", search: { place } });
      },
    }));
};
