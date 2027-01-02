import {
  createForkDraftEdits,
  type ForkDraftEdits,
  type ForkStoredDraftEdit,
  readForkDraftEdit,
} from "@t3tools/client-runtime/state/fork-draft-edits";
import type { ForkCommaDraftHistoryResult } from "@t3tools/contracts/forkCommaDrafts";
import { create } from "zustand";
import { appAtomRegistry } from "../../rpc/atomRegistry";

const PREFIX = "t3code:draft-edit:";

function readAll(): ForkDraftEdits {
  const edits = new Map<string, ForkStoredDraftEdit>();
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(PREFIX)) continue;
    let stored: ForkStoredDraftEdit | null = null;
    try {
      stored = readForkDraftEdit(JSON.parse(localStorage.getItem(key) ?? "null"), Date.now());
    } catch {
      // Not one of ours.
    }
    if (stored) edits.set(key.slice(PREFIX.length), stored);
    else localStorage.removeItem(key);
  }
  return edits;
}

/** The user's changes to drafts, in the browser's storage until each draft is sent or discarded. */
export const draftEdits = createForkDraftEdits({
  registry: appAtomRegistry,
  write: (key, edit) => {
    try {
      if (edit) localStorage.setItem(PREFIX + key, JSON.stringify(edit));
      else localStorage.removeItem(PREFIX + key);
    } catch {
      // It is kept until the app closes.
    }
  },
});
draftEdits.replace(readAll());

// Another window of the app shows the same draft.
window.addEventListener("storage", ({ key }) => {
  if (key === null || key.startsWith(PREFIX)) draftEdits.replace(readAll());
});

const KEPT_CONVERSATIONS = 40;

/**
 * The conversations drafts have shown, newest last. Comma only reads one beside its open draft, so
 * this is all a sent message has to show around it.
 */
export const useCommaConversations = create<{
  readonly conversations: ReadonlyMap<string, ForkCommaDraftHistoryResult>;
}>(() => ({ conversations: new Map() }));

export const commaConversationKey = (environmentId: string, conversationId: string) =>
  JSON.stringify([environmentId, conversationId]);

export function keepCommaConversation(
  key: string,
  update: (current: ForkCommaDraftHistoryResult | undefined) => ForkCommaDraftHistoryResult,
) {
  useCommaConversations.setState(({ conversations }) => {
    const next = new Map(conversations);
    next.delete(key);
    next.set(key, update(conversations.get(key)));
    const [oldest] = next.keys();
    if (next.size > KEPT_CONVERSATIONS && oldest !== undefined) next.delete(oldest);
    return { conversations: next };
  });
}
