import { useState } from "react";

/**
 * Keeps an expanded queue with its own thread. The control stays mounted when the thread
 * changes, so upstream's plain state would show the next thread's queue expanded too.
 */
export function useForkQueueExpanded(threadKey: string) {
  const [expandedThreadKey, setExpandedThreadKey] = useState<string | null>(null);
  const setShowAll = (next: boolean | ((previous: boolean) => boolean)) => {
    setExpandedThreadKey((previousKey) => {
      const resolved = typeof next === "function" ? next(previousKey === threadKey) : next;
      return resolved ? threadKey : previousKey === threadKey ? null : previousKey;
    });
  };
  return [expandedThreadKey === threadKey, setShowAll] as const;
}
