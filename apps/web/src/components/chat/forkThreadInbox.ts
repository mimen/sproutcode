import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextType } from "react";
import { create } from "zustand";
import { useForkInbox } from "../../state/forkInbox";
import type { ChatCanvasContext } from "./ChatCanvasContext";
import { THREAD_DETAILS_CARD_GAP } from "./threadDetailsCardLayout";
import type { useForkQuestions } from "./useForkQuestions";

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

/** The Inbox of one thread, without what was just answered here and the list still has. */
export function useForkThreadInbox({
  threadRef,
  isOver,
}: Pick<ReturnType<typeof useForkQuestions>, "threadRef" | "isOver">) {
  const { open, snoozed, nowMs } = useForkInbox();
  const belongs = (entry: { environmentId: string; threadId: string; key: string }) =>
    entry.environmentId === threadRef?.environmentId &&
    entry.threadId === threadRef.threadId &&
    !isOver(entry.key);
  return { open: open.filter(belongs), snoozed: snoozed.filter(belongs), nowMs };
}
