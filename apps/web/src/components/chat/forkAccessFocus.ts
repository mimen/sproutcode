/** How long the keys must have been still before the app moves the cursor to a password. */
const STILL_MS = 2_000;

interface Typing {
  at: number;
  /** In a reply box, and not sent since. Words that were deleted again still count. */
  isWriting: boolean;
}
const typed = new WeakMap<Document, Typing>();

const boxOf = (target: unknown) =>
  target instanceof Element ? target.closest('[data-testid="composer-editor"]') : null;

/** Notes a key that writes something, wherever it goes. */
export function noteTyping({ key, target }: Pick<KeyboardEvent, "key" | "target">, page: Document) {
  const isWriting = boxOf(target) ? key !== "Enter" : (typed.get(page)?.isWriting ?? false);
  typed.set(page, { at: performance.now(), isWriting });
}

/** Another thread came up, or the message was sent, so nobody is in the middle of one. */
export const forgetWriting = (page: Document) =>
  void typed.set(page, { at: typed.get(page)?.at ?? -Infinity, isWriting: false });

/**
 * Puts the cursor in the field for a password or a code that is open on the composer. False without
 * one. Wherever the app moves the cursor by itself it asks this first: in the reply box, what the
 * user types or pastes next would become a message.
 */
export function focusAccessField(page: Document) {
  const field = page.querySelector<HTMLElement>(
    "[data-fork-answer-panel] [data-access-card] input:not(:disabled)",
  );
  field?.focus();
  return field !== null;
}

/**
 * Takes the cursor from an empty reply box, or from nowhere, once the keys are still. Someone who
 * writes a message keeps it, or their words would go into the password. Returns what calls it off.
 */
export function takeFocusForAccess(page: Document): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const take = () => {
    const at = page.activeElement;
    const box = boxOf(at);
    if (at && at !== page.body && !(box && !box.textContent?.trim())) return;
    const typing = typed.get(page);
    if (typing?.isWriting) return;
    const wait = (typing?.at ?? -Infinity) + STILL_MS - performance.now();
    if (wait > 0) timer = setTimeout(take, wait);
    else focusAccessField(page);
  };
  take();
  return () => clearTimeout(timer);
}
