import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

/**
 * The chat without the places where the requests that are over were asked. They are dropped from the
 * finished rows, because the message before a request is kept from folding by the request itself, and
 * answering must not change that.
 */
export function forkChatRows(rows: MessagesTimelineRow[]): MessagesTimelineRow[] {
  const shown = rows.filter(
    (row) => row.kind !== "work" || !row.groupedEntries.every(({ forkAsked }) => forkAsked),
  );
  return shown.length === rows.length ? rows : shown;
}
