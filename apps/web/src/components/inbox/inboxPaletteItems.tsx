import {
  FORK_INBOX_FOLDERS,
  forkInboxPlaceLabels,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import type { useNavigate } from "@tanstack/react-router";
import { msg, type useMessages } from "gt-react";
import { SunIcon } from "lucide-react";

import { type CommandPaletteActionItem, ITEM_ICON_CLASS } from "../CommandPalette.logic";
import { InboxPlaceIcon } from "./InboxPlaceIcon";

/** fork: inbox. Opens Today, the Inbox and each of its places from the command palette. */
export const inboxPaletteItems = (
  m: ReturnType<typeof useMessages>,
  navigate: ReturnType<typeof useNavigate>,
): CommandPaletteActionItem[] => {
  const labels = forkInboxPlaceLabels(m);
  const places = FORK_INBOX_FOLDERS.flatMap(({ id, parts }) => [id, ...parts]).map(
    (place): CommandPaletteActionItem => ({
      kind: "action",
      value: place === "inbox" ? "action:inbox" : `action:inbox:${place}`,
      searchTerms: [
        "inbox",
        labels[place],
        ...(place === "inbox" ? ["questions", "decisions", "bots"] : []),
      ],
      title: labels[place],
      icon: <InboxPlaceIcon place={place} className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({ to: "/bots/questions", search: place === "inbox" ? {} : { place } });
      },
    }),
  );
  const today: CommandPaletteActionItem = {
    kind: "action",
    value: "action:today",
    searchTerms: ["today", "briefing", "priorities", "day"],
    title: m(msg("Today")),
    icon: <SunIcon className={ITEM_ICON_CLASS} />,
    run: async () => {
      await navigate({ to: "/bots/today" });
    },
  };
  return [today, ...places];
};
