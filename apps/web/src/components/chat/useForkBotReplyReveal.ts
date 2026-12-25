import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { LegendListRef } from "@legendapp/list/react";
import { type RefObject, useEffect, useRef, useState } from "react";

import { useQuietThreadShell } from "~/state/entities";
import { botReplied } from "@t3tools/client-runtime/state/fork-bots-section";
import { FORK_BOT_REPLY_VIEW_OFFSET, forkReplyJumpLeavesEnd } from "./forkBotReplyReveal";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

/**
 * Fork: opening a bot thread whose reply the user has not seen yet scrolls to that reply, not
 * the bottom, which may hold later runs other bots started. Releases live follow only when the
 * jump genuinely leaves the end of the thread (AA5).
 */
export function useForkBotReplyReveal(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly rows: ReadonlyArray<MessagesTimelineRow>;
  readonly listRef: RefObject<LegendListRef | null>;
  readonly ready: boolean;
  readonly onLeaveEnd?: () => void;
}) {
  const shell = useQuietThreadShell(input.threadRef);
  const key = input.threadRef === null ? null : scopedThreadKey(input.threadRef);
  const [target, setTarget] = useState<{
    readonly key: string | null;
    readonly messageId: string | null;
    readonly decided: boolean;
  }>({ key: null, messageId: null, decided: false });
  let current = target;
  if (target.key !== key || (!target.decided && shell !== null)) {
    current = {
      key,
      messageId: shell !== null && botReplied(shell) ? (shell.botReply?.messageId ?? null) : null,
      decided: shell !== null,
    };
    setTarget(current);
  }
  const revealed = useRef<string | null>(null);
  const { messageId } = current;
  const { listRef, onLeaveEnd, ready, rows } = input;
  const rowCount = rows.length;
  const index =
    messageId === null
      ? -1
      : rows.findIndex((row) => row.kind === "message" && row.message.id === messageId);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the external virtual list once its rows include the reply
  useEffect(() => {
    if (!ready || index < 0 || messageId === null) return;
    const once = `${key}\n${messageId}`;
    if (revealed.current === once) return;
    revealed.current = once;
    const list = listRef.current;
    if (forkReplyJumpLeavesEnd(list?.getState?.(), index, rowCount)) {
      onLeaveEnd?.();
    }
    void list?.scrollToIndex({
      index,
      animated: false,
      viewOffset: FORK_BOT_REPLY_VIEW_OFFSET,
    });
  }, [ready, index, messageId, key, listRef, onLeaveEnd, rowCount]);
}
