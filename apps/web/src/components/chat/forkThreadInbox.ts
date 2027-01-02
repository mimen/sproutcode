import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { forkInboxHeld, viewForkInbox } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import { forkInboxEntryId } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkShownEntry } from "@t3tools/client-runtime/state/fork-shown-requests";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextType } from "react";
import { create } from "zustand";
import { useSettledMinute } from "../../hooks/useSettledMinute";
import { useForkInboxSource } from "../../state/forkInbox";
import type { ChatCanvasContext } from "./ChatCanvasContext";
import { THREAD_DETAILS_CARD_GAP } from "./threadDetailsCardLayout";

type Canvas = NonNullable<ContextType<typeof ChatCanvasContext>>;

/** The box's heading and its first line. */
const MIN_HEIGHT = 112;

/** What the details card leaves of its column, above a preview floating there. Null when too little. */
export function forkRequestsRoom(
  { detailsCardPlacement: column, layout: { frame } }: Canvas,
  cardHeight: number,
) {
  if (!column) return null;
  const gap = THREAD_DETAILS_CARD_GAP;
  const beside =
    frame && frame.x + frame.width > column.x - gap && frame.x < column.x + column.width + gap;
  const height = beside ? Math.min(column.height, frame.y - gap - column.y) : column.height;
  const room = height - cardHeight - gap;
  return room < MIN_HEIGHT ? null : room;
}

const useShownBoxes = create<Readonly<Record<string, boolean>>>(() => ({}));

export const setForkRequestsBoxShown = (threadRef: ScopedThreadRef, shown: boolean) =>
  useShownBoxes.setState({ [scopedThreadKey(threadRef)]: shown });

export const useForkRequestsBoxShown = (threadRef: ScopedThreadRef) =>
  useShownBoxes((shown) => shown[scopedThreadKey(threadRef)] === true);

/** The Inbox of one thread and what it shows of others, without what was just answered here. */
export function useForkThreadInbox({
  threadRef,
  shown,
  isOver,
}: {
  readonly threadRef: ScopedThreadRef | null;
  readonly shown: readonly (ForkShownEntry | null)[];
  readonly isOver: (key: string) => boolean;
}) {
  const { data, session } = useForkInboxSource();
  const shownIds = new Set(shown.flatMap((entry) => (entry ? [forkInboxEntryId(entry)] : [])));
  // Only what this thread has, since it is sorted again each time the minute is asked about.
  const mine = {
    ...data,
    updates: [],
    briefings: [],
    entries: data.entries.filter(
      (entry) =>
        (entry.environmentId === threadRef?.environmentId &&
          entry.threadId === threadRef.threadId) ||
        shownIds.has(forkInboxEntryId(entry)),
    ),
  };
  const viewAt = (nowMs: number) =>
    viewForkInbox(mine, session.closed, nowMs, forkInboxHeld(session));
  const nowMs = useSettledMinute((at) => {
    const view = viewAt(at);
    return JSON.stringify(
      [view.open, view.snoozed, view.deprioritized.open, view.deprioritized.snoozed].map(
        (entries) => entries.map(forkInboxEntryId),
      ),
    );
  });
  const { open, snoozed, deprioritized } = viewAt(nowMs);
  const belongs = (entry: { environmentId: string; threadId: string; key: string }) =>
    entry.environmentId === threadRef?.environmentId &&
    entry.threadId === threadRef.threadId &&
    !isOver(entry.key);
  /**
   * Its own in the order of the Inbox, and the others in the order they were shown, also those of a
   * bot the Inbox keeps out of the way.
   */
  const all = (entries: typeof open, aside: typeof open): typeof open => [
    ...entries.filter(belongs),
    ...shown.flatMap((entry) =>
      entry &&
      !isOver(entry.key) &&
      [...entries, ...aside].some((one) => forkInboxEntryId(one) === forkInboxEntryId(entry))
        ? [entry]
        : [],
    ),
  ];
  return {
    open: all(open, deprioritized.open),
    snoozed: all(snoozed, deprioritized.snoozed),
  };
}
