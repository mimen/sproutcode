import { msg } from "gt-react";

export const FORK_INBOX_SETTINGS_SEARCH_ITEMS = [
  {
    id: "fork-send-on-pick",
    title: msg("Send a choice when you pick it"),
    to: "/settings/chat",
    searchTerms: [msg("answer question request option next automatically inbox agent undo")],
  },
] as const;
