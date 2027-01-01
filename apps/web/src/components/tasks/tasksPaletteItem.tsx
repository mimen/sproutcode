import type { useNavigate } from "@tanstack/react-router";
import { SquareCheckIcon } from "lucide-react";

import { type CommandPaletteActionItem, ITEM_ICON_CLASS } from "../CommandPalette.logic";

/** fork: tasks. Opens the Tasks page from the command palette. */
export const tasksPaletteItem = (
  title: string,
  navigate: ReturnType<typeof useNavigate>,
): CommandPaletteActionItem => ({
  kind: "action",
  value: "action:tasks",
  searchTerms: ["tasks", "to do", "calls", "conversations", "errands", "bots"],
  title,
  icon: <SquareCheckIcon className={ITEM_ICON_CLASS} />,
  run: async () => {
    await navigate({ to: "/bots/tasks", search: {} });
  },
});
