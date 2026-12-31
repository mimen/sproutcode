import { createContext, use } from "react";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

/**
 * The open requests the composer shows whole, one id on each line, so that the chat draws nothing for
 * them. A string, so that the timeline renders again only when it changes.
 */
export const ForkComposerRequestsContext = createContext("");

/**
 * The chat without the rows of those requests. They are dropped from the finished rows, because the
 * message before an open request is kept from folding by the request itself.
 */
export function useForkChatRows(rows: MessagesTimelineRow[]): MessagesTimelineRow[] {
  const ids = use(ForkComposerRequestsContext);
  if (!ids) return rows;
  const onComposer = new Set(ids.split("\n"));
  const shown = rows.filter(
    (row) =>
      row.kind !== "work" ||
      !row.groupedEntries.every(({ projectedItem }) => {
        const item = projectedItem?.item;
        return item?.type === "user_input_request" && onComposer.has(item.requestId);
      }),
  );
  return shown.length === rows.length ? rows : shown;
}
