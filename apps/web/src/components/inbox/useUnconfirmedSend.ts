import { useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { useEffect } from "react";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { spendInboxClicks } from "./inboxClicks";
import { inboxSession } from "./inboxSession";

/** The drafts whose card is on screen, by entry id, which say themselves what became of a send. */
const onScreen = new Map<string, number>();

/** A card that closed with its send comes back right after the news of it. */
const CARD_RETURNS_MS = 600;

/** Says what became of a send, unless its card is on screen and says it already. */
export function tellUnlessOnCard(about: string | undefined, tell: () => void): void {
  if (about === undefined) return tell();
  setTimeout(() => {
    if (!onScreen.has(about)) tell();
  }, CARD_RETURNS_MS);
}

/** Set while nobody can tell whether a draft went out, with the way to say that it did not. */
export function useUnconfirmedSend(entry: ForkInboxEntry | null) {
  const view = useOwnerWindow();
  const version = entry && forkInboxVersionId(entry);
  const id = entry && forkInboxEntryId(entry);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a toast, outside React, has to know that this card says the same
  useEffect(() => {
    if (id === null) return;
    onScreen.set(id, (onScreen.get(id) ?? 0) + 1);
    return () => {
      const left = (onScreen.get(id) ?? 1) - 1;
      if (left > 0) onScreen.set(id, left);
      else onScreen.delete(id);
    };
  }, [id]);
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
