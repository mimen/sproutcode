import type { PendingUserInput } from "../../session-logic";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

/** A task or a sign-in, which still has its own card in the chat. Any other request is on the composer. */
export const isOnCard = ({
  forkTask,
  forkSignInInstanceId,
}: Pick<PendingUserInput["questions"][number], "forkTask" | "forkSignInInstanceId">) =>
  forkTask === true || forkSignInInstanceId !== undefined;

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
