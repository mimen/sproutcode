import type { TurnItemId } from "@t3tools/contracts/baseSchemas";
import { useEffect, useRef } from "react";
import type { TimelineEntry } from "../../session-logic";
import { revealForkAgentRow } from "./forkAgentView";
import type { MessagesTimelineHistoryControls } from "./MessagesTimeline";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

type Pending = {
  itemId: TurnItemId;
  thread: string;
  tried: Set<string>;
  loading: boolean;
};

/** The row each request and draft is on, and the way to one on a page that is not loaded. */
export function useForkInboxTargets(
  rows: readonly MessagesTimelineRow[],
  jump: (index: number) => void,
  thread: string,
  entries: readonly TimelineEntry[],
  history: MessagesTimelineHistoryControls | undefined,
) {
  const targets = new Map<string, number>();
  rows.forEach((row, index) => {
    if (row.kind === "fork-agent-message") targets.set(row.message.itemId, index);
    if (row.kind === "work")
      for (const entry of row.groupedEntries) {
        const item = entry.projectedItem?.item;
        if (item?.type === "comma_draft" || item?.type === "user_input_request")
          targets.set(item.id, index);
      }
    // A secure card is a row of its own, which stays below the conversation while it is open.
    if (row.kind === "event" && row.projectedItem.item.type === "secret_request")
      targets.set(row.projectedItem.item.id, index);
  });
  const request = useRef<Pending | null>(null);
  const loadPage = (pending: Pending) => {
    if (!history || pending.thread !== thread) {
      request.current = null;
      return;
    }
    if (history.loading) {
      pending.loading = true;
      return;
    }
    const cursors = entries.flatMap((entry) => {
      if (entry.kind !== "work") return [];
      const deferred = entry.entry.projectedItem?.item.deferredWork;
      return deferred?.deferredTurn ? [deferred.cursor] : [];
    });
    const key = JSON.stringify([entries[0]?.id, history.gaps?.at(-1)?.seamItemId, cursors]);
    if (!history.hasMoreHistory && !history.gaps?.length && !cursors.length) {
      request.current = null;
      return;
    }
    if (pending.tried.has(key)) {
      if (pending.loading) request.current = null;
      return;
    }
    pending.loading = false;
    pending.tried.add(key);
    history.onLoadEarlier(pending.itemId);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A detached history page can itself contain a deferred turn. Reveal after the row mounts.
  useEffect(() => {
    const pending = request.current;
    if (!pending) return;
    if (pending.thread !== thread || history?.error) {
      request.current = null;
      return;
    }
    const destination = targets.get(pending.itemId);
    if (destination !== undefined) {
      request.current = null;
      jump(destination);
      return;
    }
    loadPage(pending);
  });
  const load = history
    ? (itemId: TurnItemId) => {
        const pending = { thread, itemId, tried: new Set<string>(), loading: false };
        request.current = pending;
        // A filter can leave out one that is loaded. The effect above finds it then.
        if (revealForkAgentRow(thread, itemId) !== "revealed") loadPage(pending);
      }
    : undefined;
  return {
    targets,
    jump: (index: number) => {
      request.current = null;
      jump(index);
    },
    load,
  };
}
