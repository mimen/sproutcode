import { isEditableFocused } from "../../lib/editableFocus";

/** What is on screen this briefly was not read, so a press on it was meant for what was there before. */
export const INBOX_SETTLE_MS = 500;
const POINTER = ["pointerdown", "mousedown", "click"] as const;

const stop = (event: Event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

interface Settling {
  timer: ReturnType<typeof setTimeout>;
  readonly onKeyDown: ((event: KeyboardEvent) => void) | null;
}
const settling = new Map<Window, Settling>();

export const isInboxSettling = (view: Window) => settling.has(view);

/** The keys that answer: Enter, and a number that picks an option rather than being typed. */
function answers(event: KeyboardEvent) {
  if (event.key === "Enter") return !event.shiftKey;
  if (!/^Digit[1-9]$/.test(event.code) && !/^[1-9]$/.test(event.key)) return false;
  return event.altKey || event.ctrlKey || !isEditableFocused(event.target);
}

/**
 * Uses the pointer up for a moment, as something else opens. The buttons of the next item are not
 * where those of the last one were, so the second click of a double click could send its message.
 * With `keys`, the keys that answer are used up too, and one held down for as long as it is held.
 */
export function spendInboxClicks(view: Window = window, keys = false) {
  const release = () => {
    settling.delete(view);
    for (const type of POINTER) view.removeEventListener(type, stop, true);
    if (onKeyDown) view.removeEventListener("keydown", onKeyDown, true);
  };
  const earlier = settling.get(view);
  if (earlier) {
    clearTimeout(earlier.timer);
    if (earlier.onKeyDown) view.removeEventListener("keydown", earlier.onKeyDown, true);
  } else for (const type of POINTER) view.addEventListener(type, stop, true);
  const onKeyDown = keys
    ? (event: KeyboardEvent) => {
        if (!answers(event)) return;
        stop(event);
        const current = settling.get(view);
        if (!event.repeat || !current) return;
        clearTimeout(current.timer);
        current.timer = setTimeout(release, INBOX_SETTLE_MS);
      }
    : null;
  if (onKeyDown) view.addEventListener("keydown", onKeyDown, true);
  settling.set(view, { timer: setTimeout(release, INBOX_SETTLE_MS), onKeyDown });
}
