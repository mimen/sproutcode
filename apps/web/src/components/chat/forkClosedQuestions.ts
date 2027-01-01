import { withClosedAnswering } from "@t3tools/client-runtime/state/fork-answering";
import * as Schema from "effect/Schema";
import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";

const KEY = "t3code:inbox:closed-questions";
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

/** The user closed or folded it, so it stays that way until they open it. */
export const isQuestionClosed = (id: string) => readClosed().includes(id);

export function closeQuestion(id: string) {
  if (isQuestionClosed(id)) return;
  closed = withClosedAnswering(readClosed(), id);
  try {
    setLocalStorageItem(KEY, closed, Saved);
  } catch {
    // It stays closed until the app does.
  }
}
