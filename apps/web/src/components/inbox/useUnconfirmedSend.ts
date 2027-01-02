import { useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { spendInboxClicks } from "./inboxClicks";
import { inboxSession } from "./inboxSession";

/** Set while nobody can tell whether a draft went out, with the way to say that it did not. */
export function useUnconfirmedSend(entry: ForkInboxEntry | null) {
  const view = useOwnerWindow();
  const version = entry && forkInboxVersionId(entry);
  const isUnconfirmed = useAtomValue(
    inboxSession.stateAtom,
    ({ unconfirmed }) => version !== null && unconfirmed.has(version),
  );
  if (version === null || !isUnconfirmed) return undefined;
  return {
    onRelease: () => {
      inboxSession.release(version);
      // Send comes back right where this was pressed.
      spendInboxClicks(view);
    },
  };
}
