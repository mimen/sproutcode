import type { ForkInboxJob } from "@t3tools/client-runtime/state/fork-inbox-actions";
import type { ForkInboxDraftItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { formatEmailAddressList } from "@t3tools/client-runtime/state/fork-bots";
import type { ForkCommaDraftHistoryResult } from "@t3tools/contracts/forkCommaDrafts";
import { create } from "zustand";

/** A draft as its agent wrote it, and the cards it took the place of. */
export type CommaDraftSource = { readonly environmentId: string } & Pick<
  ForkInboxDraftItem,
  "threadId" | "text" | "subject" | "to" | "cc"
> & { readonly turnItemId: string; readonly replaces?: readonly string[] | undefined };

export const commaDraftSource = (
  environmentId: string,
  item: ForkInboxDraftItem,
): CommaDraftSource => ({
  environmentId,
  threadId: item.threadId,
  turnItemId: item.id,
  replaces: item.forkReplaces,
  text: item.text,
  subject: item.subject,
  to: item.to,
  cc: item.cc,
});

/** The fields as the user sees them. */
interface Fields {
  readonly text: string;
  readonly subject: string;
  readonly toText: string;
  readonly ccText: string;
}

interface StoredEdit {
  /** Only what the user changed. */
  readonly fields: Partial<Fields>;
  /** What those fields were when the user changed them. */
  readonly of: Partial<Fields>;
  readonly at: number;
  /** Its agent has these words, so a text it writes next takes their place. */
  readonly given?: boolean | undefined;
}
type Edits = ReadonlyMap<string, StoredEdit>;

const PREFIX = "t3code:draft-edit:";
/** One that was sent or discarded on another device is never heard of again here. */
const KEPT_MS = 30 * 24 * 60 * 60_000;
const NAMES = ["text", "subject", "toText", "ccText"] as const;

const keyOf = (
  { environmentId, threadId }: Pick<CommaDraftSource, "environmentId" | "threadId">,
  turnItemId: string,
) => `${PREFIX}${JSON.stringify([environmentId, threadId, turnItemId])}`;

function readStored(key: string): StoredEdit | null {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null") as StoredEdit | null;
    return stored?.fields && stored.of && stored.at > Date.now() - KEPT_MS ? stored : null;
  } catch {
    return null;
  }
}

function readAll(): Edits {
  const edits = new Map<string, StoredEdit>();
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(PREFIX)) continue;
    const stored = readStored(key);
    if (stored) edits.set(key, stored);
    else localStorage.removeItem(key);
  }
  return edits;
}

/**
 * What the user changed in drafts and has not sent, shared by a draft's thread and the Inbox. It
 * stays on this device until the draft is sent or discarded.
 */
export const useCommaDraftEdits = create<{ readonly edits: Edits }>(() => ({ edits: readAll() }));

// Another window of the app shows the same draft.
window.addEventListener("storage", ({ key }) => {
  if (key === null || key.startsWith(PREFIX)) useCommaDraftEdits.setState({ edits: readAll() });
});

function store(key: string, edit: StoredEdit | null) {
  useCommaDraftEdits.setState(({ edits }) => {
    const next = new Map(edits);
    if (edit) next.set(key, edit);
    else next.delete(key);
    return { edits: next };
  });
  try {
    if (edit) localStorage.setItem(key, JSON.stringify(edit));
    else localStorage.removeItem(key);
  } catch {
    // It is kept until the app closes.
  }
}

const written = (draft: CommaDraftSource): Fields => ({
  text: draft.text,
  subject: draft.subject ?? "",
  toText: formatEmailAddressList(draft.to),
  ccText: formatEmailAddressList(draft.cc),
});

const isBehind = (edit: StoredEdit, now: Fields) =>
  NAMES.some((name) => edit.fields[name] !== undefined && edit.of[name] !== now[name]);

/** The edit of this draft, or of one it took the place of. */
function find(edits: Edits, draft: CommaDraftSource) {
  for (const id of [draft.turnItemId, ...(draft.replaces ?? []).toReversed()]) {
    const key = keyOf(draft, id);
    const edit = edits.get(key);
    if (edit) return edit.given && isBehind(edit, written(draft)) ? null : { key, edit };
  }
  return null;
}

export interface CommaDraftEdit extends Fields {
  readonly isEdited: boolean;
  /** Its agent has written what the user changed anew since. */
  readonly isBehind: boolean;
}

/** The draft with what the user changed in it. */
export function commaDraftEdit(edits: Edits, draft: CommaDraftSource): CommaDraftEdit {
  const now = written(draft);
  const edit = find(edits, draft)?.edit;
  return {
    ...now,
    ...edit?.fields,
    isEdited: edit !== undefined,
    isBehind: edit !== undefined && isBehind(edit, now),
  };
}

export function editCommaDraft(draft: CommaDraftSource, change: Partial<Fields>) {
  const now = written(draft);
  const found = find(useCommaDraftEdits.getState().edits, draft);
  const fields: Partial<Record<keyof Fields, string>> = { ...found?.edit.fields, ...change };
  const of: Partial<Record<keyof Fields, string>> = {};
  for (const name of NAMES) {
    if (fields[name] === now[name]) delete fields[name];
    if (fields[name] !== undefined)
      of[name] = found?.edit.fields[name] === undefined ? now[name] : found.edit.of[name]!;
  }
  const key = keyOf(draft, draft.turnItemId);
  if (found && found.key !== key) store(found.key, null);
  store(key, Object.keys(fields).length > 0 ? { fields, of, at: Date.now() } : null);
}

/** Shows what the agent wrote. */
export function dropCommaDraftEdit(draft: CommaDraftSource) {
  for (const id of [draft.turnItemId, ...(draft.replaces ?? [])])
    if (useCommaDraftEdits.getState().edits.has(keyOf(draft, id))) store(keyOf(draft, id), null);
}

/** What the user changed went out, was discarded, or went to the agent with the user's words. */
export function settleCommaDraftEdit(job: ForkInboxJob) {
  if (job.type === "draft") {
    if (job.action.type === "send" || job.action.type === "discard")
      store(keyOf(job, job.turnItemId), null);
  } else if (job.type === "message" && job.talk?.draftText !== undefined) {
    const key = keyOf(job, job.talk.requestId);
    const edit = useCommaDraftEdits.getState().edits.get(key);
    if (edit?.fields.text === job.talk.draftText) store(key, { ...edit, given: true });
  }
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
