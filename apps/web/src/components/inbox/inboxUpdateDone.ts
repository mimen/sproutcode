import type { ForkInboxSessionState } from "@t3tools/client-runtime/state/fork-inbox-session";
import { create } from "zustand";

import { inboxSession } from "./inboxSession";

/** What the user last did with updates. It can be taken back after it was sent, too. */
export interface InboxUpdateDone {
  readonly choice: "gotIt" | "lower" | "less" | "more";
  /** What changed, in one line. */
  readonly text: string;
  /** What it was done to, where the text does not say. */
  readonly about?: string;
  readonly closes: readonly string[];
  readonly undo: () => Promise<boolean>;
}
export const useInboxUpdateDone = create<{ readonly done: InboxUpdateDone | null }>(() => ({
  done: null,
}));
/** Null once the user does something else, which has an Undo of its own. */
export const setInboxUpdateDone = (done: InboxUpdateDone | null) =>
  useInboxUpdateDone.setState({ done });

const isOf = (done: InboxUpdateDone, closes: readonly string[]) =>
  done.closes.length === closes.length && done.closes.every((id) => closes.includes(id));

/**
 * The last thing done, if it is still this one: nothing newer waits to be sent, and it did not come
 * back. What came back says why itself, and there is nothing left to undo.
 */
export function standingInboxDone(
  done: InboxUpdateDone | null,
  { pending, errors }: Pick<ForkInboxSessionState, "pending" | "errors">,
): InboxUpdateDone | null {
  const latest = pending.at(-1);
  if (!done || done.closes.some((id) => errors.has(id))) return null;
  return !latest || isOf(done, latest.closes) ? done : null;
}

/** Takes back the last thing the user did, sent or not. Returns whether there was one. */
export function undoInbox(state: Parameters<typeof standingInboxDone>[1]): boolean {
  const done = standingInboxDone(useInboxUpdateDone.getState().done, state);
  if (!done) return inboxSession.undoLatest();
  setInboxUpdateDone(null);
  // Out of reach, it still stands, and so does the way to take it back.
  void done.undo().then((undone) => {
    if (!undone && useInboxUpdateDone.getState().done === null) setInboxUpdateDone(done);
  });
  return true;
}
