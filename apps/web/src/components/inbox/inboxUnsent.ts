import type { ForkInboxJob } from "@t3tools/client-runtime/state/fork-inbox-actions";
import type { ForkInboxSavedSubmission } from "@t3tools/client-runtime/state/fork-inbox-session";

import { randomUUID } from "../../lib/utils";

type Saved = readonly ForkInboxSavedSubmission<ForkInboxJob>[];

const PREFIX = "t3code:inbox:unsent:";
/** Longer than the undo window: by then a window that is still open has sent its own. */
const ABANDONED_MS = 10_000;
/** Each window has its own list, so two of them never overwrite each other. */
const OWN_KEY = `${PREFIX}${randomUUID()}`;

let left = false;
let last: Saved = [];

export function saveInboxUnsent(submissions: Saved): void {
  last = submissions;
  if (submissions.length === 0) return localStorage.removeItem(OWN_KEY);
  localStorage.setItem(OWN_KEY, JSON.stringify({ at: Date.now(), left, submissions }));
}

/** Says that this window is going, so the next one need not wait to take over. */
export function leaveInboxUnsent(): void {
  left = true;
  if (last.length > 0) saveInboxUnsent(last);
}

/** Takes what closed windows left behind. Returns how long until more can be taken, or null. */
export function takeInboxUnsent(take: (saved: Saved) => void): number | null {
  let next: number | null = null;
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(PREFIX) || key === OWN_KEY) continue;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null") as {
        readonly at: number;
        readonly left: boolean;
        readonly submissions: Saved;
      };
      const wait = saved.left ? 0 : saved.at + ABANDONED_MS - Date.now();
      if (wait > 0) {
        next = Math.min(next ?? Infinity, wait);
        continue;
      }
      if (Array.isArray(saved.submissions)) take(saved.submissions);
    } catch {
      // This app wrote it. One it cannot read is worth less than starting up.
    }
    // Not before this window has stored it under its own name. Sent twice, it still counts once.
    setTimeout(() => localStorage.removeItem(key), 0);
  }
  return next;
}
