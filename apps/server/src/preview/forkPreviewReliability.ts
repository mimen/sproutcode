import type { CDPSession } from "playwright-core";

import * as ServerBrowserPage from "./ServerBrowserPage.ts";

interface DismissibleDialog {
  readonly type: string;
  readonly dismiss: () => Promise<void>;
}

/**
 * Dismisses blocking JS dialogs (alert, confirm, prompt) before reloading or navigating so
 * Chromium does not leave the page permanently wedged. Leaves `beforeunload` (which recovers
 * on its own) and `auth` (handled by `settleOnAuth`) untouched.
 */
export async function forkLeaveBusyPage(
  tab: { dialog: DismissibleDialog | null },
  cdp: CDPSession,
  broadcastControl: () => void,
  budgetMs?: number,
): Promise<void> {
  const dialog = tab.dialog;
  if (dialog) {
    if (dialog.type !== "alert" && dialog.type !== "confirm" && dialog.type !== "prompt") return;
    await dialog.dismiss().catch(() => undefined);
    if (tab.dialog === dialog) {
      tab.dialog = null;
      broadcastControl();
    }
  }
  await ServerBrowserPage.stopUnresponsiveScript(cdp, budgetMs);
}
