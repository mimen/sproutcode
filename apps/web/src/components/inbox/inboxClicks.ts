/** What is on screen this briefly was not read, so a press on it was meant for what was there before. */
export const INBOX_SETTLE_MS = 500;
const POINTER = ["pointerdown", "mousedown", "click"] as const;

const stop = (event: Event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};
let settling: ReturnType<typeof setTimeout> | null = null;

/**
 * Uses the pointer up for a moment, as something else opens. The buttons of the next item are not
 * where those of the last one were, so the second click of a double click could send its message.
 */
export function spendInboxClicks() {
  if (settling !== null) clearTimeout(settling);
  else for (const type of POINTER) window.addEventListener(type, stop, true);
  settling = setTimeout(() => {
    settling = null;
    for (const type of POINTER) window.removeEventListener(type, stop, true);
  }, INBOX_SETTLE_MS);
}
