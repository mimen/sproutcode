// fork: comma-drafts. What the user changed in a message draft and has not sent, on every client.
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { type CommaDraftEdit, formatEmailAddressList } from "./forkBots.ts";
import type { ForkInboxJob } from "./forkInboxActions.ts";
import type { ForkInboxDraftItem } from "./forkInboxText.ts";

/** A draft as its agent wrote it, and the cards it took the place of. */
export type ForkDraftSource = { readonly environmentId: string } & Pick<
  ForkInboxDraftItem,
  "threadId" | "text" | "subject" | "to" | "cc"
> & { readonly turnItemId: string; readonly replaces?: readonly string[] | undefined };

export const forkDraftSource = (
  environmentId: string,
  item: ForkInboxDraftItem,
): ForkDraftSource => ({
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
export interface ForkDraftFields {
  readonly text: string;
  readonly subject: string;
  readonly toText: string;
  readonly ccText: string;
}

export interface ForkStoredDraftEdit {
  /** Only what the user changed. */
  readonly fields: Partial<ForkDraftFields>;
  /** What those fields were when the user changed them. */
  readonly of: Partial<ForkDraftFields>;
  readonly at: number;
  /** Its agent has these words, so a text it writes next takes their place. */
  readonly given?: boolean | undefined;
}
export type ForkDraftEdits = ReadonlyMap<string, ForkStoredDraftEdit>;

/** One that was sent or discarded on another device is never heard of again here. */
const KEPT_MS = 30 * 24 * 60 * 60_000;
const NAMES = ["text", "subject", "toText", "ccText"] as const;

/** One edit as a device kept it, or null where it is too old or not one. */
export function readForkDraftEdit(saved: unknown, nowMs: number): ForkStoredDraftEdit | null {
  const edit = saved as ForkStoredDraftEdit | null | undefined;
  return edit?.fields && edit.of && edit.at > nowMs - KEPT_MS ? edit : null;
}

const keyOf = (
  { environmentId, threadId }: Pick<ForkDraftSource, "environmentId" | "threadId">,
  turnItemId: string,
) => JSON.stringify([environmentId, threadId, turnItemId]);

const written = (draft: ForkDraftSource): ForkDraftFields => ({
  text: draft.text,
  subject: draft.subject ?? "",
  toText: formatEmailAddressList(draft.to),
  ccText: formatEmailAddressList(draft.cc),
});

const isBehind = (edit: ForkStoredDraftEdit, now: ForkDraftFields) =>
  NAMES.some((name) => edit.fields[name] !== undefined && edit.of[name] !== now[name]);

/** The edit of this draft, or of one it took the place of. */
function find(edits: ForkDraftEdits, draft: ForkDraftSource) {
  for (const id of [draft.turnItemId, ...[...(draft.replaces ?? [])].reverse()]) {
    const key = keyOf(draft, id);
    const edit = edits.get(key);
    if (edit) return edit.given && isBehind(edit, written(draft)) ? null : { key, edit };
  }
  return null;
}

export interface ForkDraftEdit extends ForkDraftFields {
  readonly isEdited: boolean;
  /** Its agent has written what the user changed anew since. */
  readonly isBehind: boolean;
}

/** The draft with what the user changed in it. */
export function forkDraftEdit(edits: ForkDraftEdits, draft: ForkDraftSource): ForkDraftEdit {
  const now = written(draft);
  const edit = find(edits, draft)?.edit;
  return {
    ...now,
    ...edit?.fields,
    isEdited: edit !== undefined,
    isBehind: edit !== undefined && isBehind(edit, now),
  };
}

/**
 * Every edit on this device, shared by a draft's thread and the Inbox. One stays until its draft is
 * sent or discarded, also while the agent writes the draft anew. Nothing of it goes to Comma before.
 */
export function createForkDraftEdits(input: {
  readonly registry: AtomRegistry.AtomRegistry;
  /** Keeps one edit on the device, or lets go of it. */
  readonly write: (key: string, edit: ForkStoredDraftEdit | null, all: ForkDraftEdits) => void;
}) {
  const { registry } = input;
  const editsAtom = Atom.make<ForkDraftEdits>(new Map()).pipe(Atom.keepAlive);
  /** Changed since the start, so what the device had of them is older. */
  const changed = new Set<string>();

  const store = (key: string, edit: ForkStoredDraftEdit | null) => {
    const next = new Map(registry.get(editsAtom));
    if (edit) next.set(key, edit);
    else next.delete(key);
    changed.add(key);
    registry.set(editsAtom, next);
    input.write(key, edit, next);
  };
  const read = (draft: ForkDraftSource) => forkDraftEdit(registry.get(editsAtom), draft);

  const edit = (draft: ForkDraftSource, change: Partial<ForkDraftFields>) => {
    const now = written(draft);
    const found = find(registry.get(editsAtom), draft);
    const fields: Partial<Record<keyof ForkDraftFields, string>> = {
      ...found?.edit.fields,
      ...change,
    };
    const of: Partial<Record<keyof ForkDraftFields, string>> = {};
    for (const name of NAMES) {
      if (fields[name] === now[name]) delete fields[name];
      if (fields[name] !== undefined)
        of[name] = found?.edit.fields[name] === undefined ? now[name] : found.edit.of[name]!;
    }
    const key = keyOf(draft, draft.turnItemId);
    if (found && found.key !== key) store(found.key, null);
    // oxlint-disable-next-line effecttsgo/global-date -- when the user typed, outside Effect
    store(key, Object.keys(fields).length > 0 ? { fields, of, at: Date.now() } : null);
  };

  return {
    editsAtom,
    read,
    edit,
    /** Shows what the agent wrote. */
    drop(draft: ForkDraftSource) {
      for (const id of [draft.turnItemId, ...(draft.replaces ?? [])])
        if (registry.get(editsAtom).has(keyOf(draft, id))) store(keyOf(draft, id), null);
    },
    /** What the user changed went out, was discarded, or went to the agent with the user's words. */
    settle(job: ForkInboxJob) {
      if (job.type === "draft") {
        if (job.action.type === "send" || job.action.type === "discard")
          store(keyOf(job, job.turnItemId), null);
      } else if (job.type === "message" && job.talk?.draftText !== undefined) {
        const key = keyOf(job, job.talk.requestId);
        const kept = registry.get(editsAtom).get(key);
        if (kept?.fields.text === job.talk.draftText) store(key, { ...kept, given: true });
      }
    },
    /** Puts the text of a send that did not go out back on its card, where nothing newer is. */
    giveBack(job: ForkInboxJob) {
      if (job.type !== "draft" || job.action.type !== "send" || !job.written) return;
      const { action, written: asWritten } = job;
      const draft = { ...asWritten, ...job };
      if (read(draft).isEdited) return;
      edit(draft, {
        text: action.text,
        ...(action.subject === undefined ? {} : { subject: action.subject }),
        ...(action.to ? { toText: formatEmailAddressList(action.to) } : {}),
        ...(action.cc ? { ccText: formatEmailAddressList(action.cc) } : {}),
      });
    },
    /** An edit as the Inbox reads it, for what goes to the agent with the user's words. */
    readForInbox(environmentId: string, item: ForkInboxDraftItem): CommaDraftEdit | null {
      const { isEdited, text, subject, toText, ccText } = read(
        forkDraftSource(environmentId, item),
      );
      return isEdited
        ? {
            version: item.draftUpdatedAt,
            text,
            subject,
            originalSubject: item.subject,
            toText,
            ccText,
            originalTo: item.to,
            originalCc: item.cc,
          }
        : null;
    },
    /** All the device has now, which another window may have written. */
    replace: (edits: ForkDraftEdits) => registry.set(editsAtom, edits),
    /** What the device had at the start, under what the user did since. */
    restore: (edits: ForkDraftEdits) =>
      registry.update(editsAtom, (now) => {
        const next = new Map(now);
        for (const [key, edit] of edits) if (!changed.has(key)) next.set(key, edit);
        return next;
      }),
  };
}
