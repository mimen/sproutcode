// fork: inbox.
import { reuseUnchanged } from "@t3tools/client-runtime/state/server-config-projection";
import { useState } from "react";

/** The value from before while the new one says the same, for a large screen that renders with it. */
export function useUnchanged<Value>(value: Value): Value {
  const [kept, setKept] = useState(value);
  const next = reuseUnchanged(kept, value);
  if (next !== kept) setKept(next);
  return next;
}
