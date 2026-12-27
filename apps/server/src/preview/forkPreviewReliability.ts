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

/**
 * Triggers a non-blocking busy-page rescue before enqueueing navigation/reload/takeover
 * when the control queue already has work running, the caller is allowed to act, and no
 * dialog is currently open (U3). When the queue is idle, does nothing so normal paths stay
 * unchanged.
 */
export function forkRescueIfBusy(
  tab: { readonly control: { readonly isBusy: boolean }; dialog: DismissibleDialog | null },
  cdp: CDPSession,
  allowed: boolean,
  broadcastControl: () => void,
): void {
  if (!tab.control.isBusy || !allowed || tab.dialog) return;
  void forkLeaveBusyPage(tab, cdp, broadcastControl).catch(() => undefined);
}
