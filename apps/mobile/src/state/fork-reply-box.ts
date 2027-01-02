import type { ForkInboxReplyBox } from "@t3tools/client-runtime/state/fork-inbox-actions";

import {
  clearComposerDraft,
  getComposerDraftSnapshot,
  mergeComposerDraftContent,
  scheduleUnusedComposerAttachmentCleanup,
} from "./use-composer-drafts";

/**
 * Sends what a reply box holds and empties it. Until the words are out its files stay, here and on
 * the server, since Undo puts all of it back in the box, after anything typed there since.
 */
export function sendFromReplyBox(draftKey: string, send: (box: ForkInboxReplyBox) => void) {
  const { text, attachments, context } = getComposerDraftSnapshot(draftKey);
  send({
    onUndo: () =>
      void mergeComposerDraftContent(draftKey, {
        text,
        attachments,
        ...(context ? { context } : {}),
      }).catch(() => undefined),
    onSent: () => scheduleUnusedComposerAttachmentCleanup(attachments),
  });
  clearComposerDraft(draftKey, { deferAttachmentCleanup: true });
}
