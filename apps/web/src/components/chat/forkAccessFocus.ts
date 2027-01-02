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

/** Takes the cursor from an empty reply box, or from nowhere. Anything else the user is at keeps it. */
export function takeFocusForAccess(page: Document) {
  const at = page.activeElement;
  const box = at?.closest('[data-testid="composer-editor"]');
  if (!at || at === page.body || (box && !box.textContent?.trim())) focusAccessField(page);
}
