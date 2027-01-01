import type {
  ForkCommaDraftHistoryResult,
  ForkCommaDraftVersion,
} from "@t3tools/contracts/forkCommaDrafts";
import { create } from "zustand";

export interface CommaDraftSource {
  readonly environmentId: string;
  readonly threadId: string;
  readonly turnItemId: string;
  readonly version?: ForkCommaDraftVersion | undefined;
  readonly text: string;
  readonly recipientAddress: string;
  readonly platform: string;
  readonly subject?: string | undefined;
  readonly to?: readonly string[] | undefined;
  readonly cc?: readonly string[] | undefined;
}

export interface CommaDraftEdit {
  readonly text: string;
  readonly subject?: string;
  readonly toText?: string;
  readonly ccText?: string;
}

/** Everything that would make an edit belong to another message: who it goes to, and its version. */
export const commaDraftKey = (draft: CommaDraftSource) =>
  JSON.stringify([
    draft.environmentId,
    draft.threadId,
    draft.turnItemId,
    draft.version?.draftId,
    draft.version?.draftUpdatedAt,
    draft.platform,
    draft.recipientAddress,
    draft.subject,
    draft.to,
    draft.cc,
  ]);

/** What the user changed in a draft and has not sent, shared by its thread and the Inbox. */
export const useCommaDraftEdits = create<{
  readonly edits: ReadonlyMap<string, CommaDraftEdit & { readonly base: string }>;
  /** What the agent wrote, by the version that saving the user's words over it made. */
  readonly originals: ReadonlyMap<string, string>;
}>(() => ({ edits: new Map(), originals: new Map() }));

/** The user's edit of this draft. A new text from Comma starts it over. */
export function commaDraftEdit(
  edits: ReadonlyMap<string, CommaDraftEdit & { readonly base: string }>,
  draft: CommaDraftSource,
): CommaDraftEdit {
  const stored = edits.get(commaDraftKey(draft));
  return stored?.base === draft.text ? stored : { text: draft.text };
}

export function editCommaDraft(draft: CommaDraftSource, change: Partial<CommaDraftEdit>) {
  useCommaDraftEdits.setState(({ edits }) => ({
    edits: new Map(edits).set(commaDraftKey(draft), {
      ...commaDraftEdit(edits, draft),
      ...change,
      base: draft.text,
    }),
  }));
}

/** Remembers what the agent wrote once Comma has the user's words instead. */
export function keepCommaDraftOriginal(saved: CommaDraftSource, original: string) {
  useCommaDraftEdits.setState(({ originals }) => ({
    originals: new Map(originals).set(commaDraftKey(saved), original),
  }));
}

/** Puts the agent's words back. Returns whether Comma still has the user's. */
export function undoCommaDraftEdit(draft: CommaDraftSource, original: string): boolean {
  useCommaDraftEdits.setState(({ edits }) => {
    const next = new Map(edits);
    next.delete(commaDraftKey(draft));
    if (original !== draft.text)
      next.set(commaDraftKey(draft), { text: original, base: draft.text });
    return { edits: next };
  });
  return original !== draft.text;
}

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
