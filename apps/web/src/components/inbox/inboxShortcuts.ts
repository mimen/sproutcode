import type { KeybindingCommand, ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";

import { resolveShortcutCommand, shortcutLabelForCommand } from "../../keybindings";
import { isEditableFocused } from "../../lib/editableFocus";

const OPEN = { inboxPageOpen: true, inboxUpdateOpen: true };

/** What takes Space and Enter for itself: a control, but not the line of what is open. */
const CONTROLS =
  "button, a[href], video, audio, iframe, summary, [role=button], [role=menuitem], [role=slider]";

/** A key that is held down, or still coming up, belongs to what was on screen when it went down. */
let held: string | null = null;
const isHeld = (event: KeyboardEvent) => held !== null && event.code === held;
const stop = (event: Event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};
const onHeldKeyDown = (event: KeyboardEvent) => {
  if (!isHeld(event)) return;
  if (event.repeat) stop(event);
  else release();
};
const onHeldKeyUp = (event: KeyboardEvent) => {
  if (!isHeld(event)) return;
  stop(event);
  release();
};
function release() {
  held = null;
  window.removeEventListener("keydown", onHeldKeyDown, true);
  window.removeEventListener("keyup", onHeldKeyUp, true);
  window.removeEventListener("blur", release);
}

/**
 * Uses a key up: until it is let go, nothing that opens in the meantime hears it. Without this a held
 * Space would press whatever has the focus next.
 */
export function spendInboxKey(event: KeyboardEvent) {
  event.preventDefault();
  release();
  held = event.code;
  window.addEventListener("keydown", onHeldKeyDown, true);
  window.addEventListener("keyup", onHeldKeyUp, true);
  window.addEventListener("blur", release);
}

/** The Inbox command of a key: nothing is being typed, and no menu or dialog has the keys. */
export function inboxCommandOf(
  event: KeyboardEvent,
  keybindings: ResolvedKeybindingsConfig,
  options: { readonly updateOpen: boolean },
): KeybindingCommand | null {
  if (event.defaultPrevented || event.repeat || event.isComposing) return null;
  const editableFocus = isEditableFocused(event.target);
  if (editableFocus || document.querySelector('[data-slot$="popup"]:not([data-app-modal])'))
    return null;
  const command = resolveShortcutCommand(event, keybindings, {
    context: { inboxPageOpen: true, inboxUpdateOpen: options.updateOpen, editableFocus },
  });
  if (!command?.startsWith("inbox.")) return null;
  if ((event.key === " " || event.key === "Enter") && event.target instanceof Element) {
    const control = event.target.closest(CONTROLS);
    if (control && !control.matches("[data-inbox-line][aria-current]")) return null;
  }
  return command;
}

export const inboxShortcut = (keybindings: ResolvedKeybindingsConfig, command: KeybindingCommand) =>
  shortcutLabelForCommand(keybindings, command, { context: OPEN });
