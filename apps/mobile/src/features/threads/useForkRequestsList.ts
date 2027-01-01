import { useState } from "react";

interface OpenList<Item> {
  readonly threadKey: string;
  readonly isOpen: boolean;
  readonly picked: Item | null;
}

/** The list as another thread finds it: one screen shows many, and the list goes with its own. */
export const listInThread = <Item>(
  list: OpenList<Item> | null,
  threadKey: string,
): OpenList<Item> | null => (list?.threadKey === threadKey ? list : null);

/**
 * Fork: the sheet with everything a thread asks, from the tap that opens it until it has left the
 * screen. What was picked in it is kept until then, since nothing may open over a sheet.
 */
export function useForkRequestsList<Item>(threadKey: string) {
  const [stored, setList] = useState<OpenList<Item> | null>(null);
  const list = listInThread(stored, threadKey);
  // Left behind, it would hold back the next thread's card and come up again on the way back.
  if (stored !== list) setList(list);
  return {
    /** On screen, or still leaving it. */
    isListing: list !== null,
    isOpen: list?.isOpen === true,
    show: () => setList({ threadKey, isOpen: true, picked: null }),
    pick: (picked: Item) => setList((now) => now && { ...now, isOpen: false, picked }),
    /** The sheet is gone. Returns what was picked in it. */
    finish: (): Item | null => {
      setList(null);
      return list?.picked ?? null;
    },
  };
}
