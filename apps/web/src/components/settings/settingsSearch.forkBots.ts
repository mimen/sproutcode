import { msg } from "gt-react";

export const FORK_BOTS_SETTINGS_SEARCH_ITEMS = [
  {
    id: "fork-bots-directory",
    title: msg("Bots directory"),
    to: "/settings/bots",
    scope: "environment-defaults",
    searchTerms: [msg("bots bot briefs folder path standing job agent")],
  },
  {
    id: "fork-task-bots",
    title: msg("Bots that hand you tasks"),
    to: "/settings/bots",
    scope: "environment-defaults",
    searchTerms: [msg("tasks page human errand call allow bots")],
  },
  {
    id: "fork-bot-fallbacks",
    title: msg("When a subscription runs out"),
    to: "/settings/bots",
    scope: "environment-defaults",
    searchTerms: [msg("usage limit fallback switch provider model login wait bots")],
  },
  {
    id: "fork-bot-hub-url",
    title: msg("Hub endpoint"),
    to: "/settings/bots",
    scope: "environment-defaults",
    searchTerms: [msg("hub ingest run post bot runs health job")],
  },
  {
    id: "fork-bot-hub-bearer",
    title: msg("Hub bearer"),
    to: "/settings/bots",
    scope: "environment-defaults",
    searchTerms: [msg("hub token bearer 1password op reference")],
  },
  {
    id: "fork-bots-map",
    title: msg("Bots map"),
    to: "/settings/bots",
    searchTerms: [msg("fleet graph links groups lead who hands work to")],
  },
] as const;
