import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import * as Schema from "effect/Schema";
import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import type { PendingUserInput } from "../../session-logic";

const KEY = "t3code:inbox:closed-questions";
/** Far more than are ever open at once, so only ones that are long over are forgotten. */
const LIMIT = 300;
const Saved = Schema.Array(Schema.String);

let closed: readonly string[] | null = null;
function readClosed() {
  if (closed) return closed;
  try {
    closed = getLocalStorageItem(KEY, Saved) ?? [];
  } catch {
    closed = [];
  }
  return closed;
}

/** Other words in the question or on its options make it another question, as in the chat. */
export const forkQuestionId = (threadRef: ScopedThreadRef, request: PendingUserInput) => {
  const { question, options } = request.questions[0]!;
  return JSON.stringify([
    scopedThreadKey(threadRef),
    request.requestId,
    question,
    ...options.map(({ label }) => label),
  ]);
};

/** The user closed or folded it, so it stays that way until they open it. */
export const isQuestionClosed = (id: string) => readClosed().includes(id);

export function closeQuestion(id: string) {
  if (isQuestionClosed(id)) return;
  closed = [...readClosed(), id].slice(-LIMIT);
  try {
    setLocalStorageItem(KEY, closed, Saved);
  } catch {
    // It stays closed until the app does.
  }
}
