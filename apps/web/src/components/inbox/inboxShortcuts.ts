import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";

import { resolveShortcutCommand, shortcutLabelForCommand } from "../../keybindings";
import { isEditableFocused } from "../../lib/editableFocus";

const PAGE = { inboxPageOpen: true };

/** Whether a key opens the filter: nothing is being typed, and no menu or dialog has the keys. */
export function opensInboxFilter(event: KeyboardEvent, keybindings: ResolvedKeybindingsConfig) {
  if (event.defaultPrevented || event.repeat || event.isComposing) return false;
  const editableFocus = isEditableFocused(event.target);
  if (editableFocus || document.querySelector('[data-slot$="popup"]:not([data-app-modal])'))
    return false;
  return (
    resolveShortcutCommand(event, keybindings, { context: { ...PAGE, editableFocus } }) ===
    "inbox.filter"
  );
}

export const inboxFilterShortcut = (keybindings: ResolvedKeybindingsConfig) =>
  shortcutLabelForCommand(keybindings, "inbox.filter", { context: PAGE });
