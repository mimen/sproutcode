import type { LegendListRef } from "@legendapp/list/react-native";
import {
  type ForkFeedPassages,
  forkFeedPassages,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { type RefObject, useEffect } from "react";

import { feedScrollers } from "../../state/fork-card-typing";

/** Which messages each open question follows, and the way to move the list for a card in it. */
export function useForkFeedPassages(input: {
  readonly threadKey: string;
  readonly feed: Parameters<typeof forkFeedPassages>[0];
  readonly listRef: RefObject<LegendListRef | null>;
}): ForkFeedPassages {
  const { listRef, threadKey } = input;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets a card that is being edited move the native list
  useEffect(() => {
    const scroll = (by: number) => {
      const list = listRef.current;
      if (list) void list.scrollToOffset({ offset: list.getState().scroll + by, animated: true });
    };
    feedScrollers.set(threadKey, scroll);
    return () => {
      if (feedScrollers.get(threadKey) === scroll) feedScrollers.delete(threadKey);
    };
  }, [listRef, threadKey]);
  return forkFeedPassages(input.feed);
}

/** One step up, for the answer the user came back to read. */
export const LARGE_TEXT = 1.125;

/** The text style at another size, as props for what draws it. None keeps the page's own. */
export const forkTextAt = <T extends { readonly fontSize: number; readonly lineHeight: number }>(
  style: T,
  scale: number | undefined,
) =>
  scale === undefined
    ? {}
    : {
        textStyle: {
          ...style,
          fontSize: Math.round(style.fontSize * scale),
          lineHeight: Math.round(style.lineHeight * scale),
        },
      };

export const QUESTION_CARD = "overflow-hidden rounded-[20px] border border-border bg-card";
