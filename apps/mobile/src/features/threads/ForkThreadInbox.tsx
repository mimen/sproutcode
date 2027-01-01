import { forkInboxEntryId } from "@t3tools/client-runtime/state/fork-inbox-list";

import type { ForkQuestions } from "../../state/use-fork-questions";
import { InboxThreadToast } from "../inbox/InboxToast";

/** Above the composer: the last answer with its Undo, or what became of the last words. */
export function ForkThreadInbox({ questions }: { readonly questions: ForkQuestions | undefined }) {
  if (!questions) return null;
  const { current } = questions;
  return <InboxThreadToast open={current && forkInboxEntryId(current.entry)} />;
}
