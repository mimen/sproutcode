import {
  finishThreadMessageJump,
  pendingThreadMessageJump,
  subscribeThreadMessageJump,
} from "@t3tools/client-runtime/thread-message-jump";
import {
  type ThreadFeedEntry,
  threadFeedEntryMatchesSource,
} from "@t3tools/client-runtime/work-log/thread-feed";
import type { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type Dispatch, type SetStateAction, useSyncExternalStore } from "react";

import { scopedThreadKey } from "../../lib/scopedEntities";
import type { ThreadFeedRow } from "./pending-thread-feed";

/**
 * fork: inbox. A jump to a question or another item of a bot. The screen decides whether a jump's
 * target is loaded, and one that doesn't know the fork's items ends the jump before the list saw
 * it. So the list keeps the target itself until it has scrolled there.
 */
const KEEP_MS = 30_000;
let kept: { readonly threadKey: string; readonly id: MessageId; readonly at: number } | null = null;
const listeners = new Set<() => void>();

export function keptJump(threadKey: string): MessageId | null {
  const asked = pendingThreadMessageJump(threadKey);
  if (asked !== null && asked !== kept?.id)
    kept = asked.startsWith("item:") ? { threadKey, id: asked, at: Date.now() } : null;
  return kept?.threadKey === threadKey && Date.now() - kept.at < KEEP_MS ? kept.id : null;
}

export function endKeptJump(threadKey: string): void {
  kept = null;
  finishThreadMessageJump(threadKey);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const stop = subscribeThreadMessageJump(listener);
  return () => {
    listeners.delete(listener);
    stop();
  };
}

/** The list's props, aimed at the kept item once the list holds it. */
export function useForkFeedJump<
  Props extends {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly feed: ReadonlyArray<ThreadFeedEntry>;
    readonly jumpToMessageId?: MessageId | null;
    readonly onJumpedToMessage?: () => void;
  },
>(props: Props): Props {
  const threadKey = scopedThreadKey(props.environmentId, props.threadId);
  const id = useSyncExternalStore(subscribe, () => keptJump(threadKey));
  if (id === null || !props.feed.some((entry) => threadFeedEntryMatchesSource(entry, id)))
    return props;
  return { ...props, jumpToMessageId: id, onJumpedToMessage: () => endKeptJump(threadKey) };
}

/** Opens a matching work row before the native list measures the jump destination. */
export function expandForkFeedJump<
  State extends { readonly expandedWorkRows: Record<string, boolean> },
>(
  entry: ThreadFeedRow | undefined,
  target: MessageId | null,
  expandedWorkRows: State["expandedWorkRows"],
  setState: Dispatch<SetStateAction<State>>,
): void {
  const activity = entry?.type === "activity-group" ? entry.activities[0] : undefined;
  const item = activity?.projectedItem.item;
  if (
    activity &&
    !expandedWorkRows[activity.id] &&
    (target?.startsWith("item:fork:inbox:") ||
      item?.type === "command_execution" ||
      item?.type === "file_change")
  ) {
    setState((current) => ({
      ...current,
      expandedWorkRows: { ...current.expandedWorkRows, [activity.id]: true },
    }));
  }
}
