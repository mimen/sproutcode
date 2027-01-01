import { InboxThreadToast } from "../inbox/InboxToast";

/** Above the composer: the last answer with its Undo. */
export function ForkThreadInbox({ isShown }: { readonly isShown: boolean }) {
  return isShown ? <InboxThreadToast /> : null;
}
