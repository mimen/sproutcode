/** Where the reply sits once it scrolls into view: below the top fade, like a minimap jump. */
export const FORK_BOT_REPLY_VIEW_OFFSET = 48;
/** Matches `resolveTimelineIsAtEnd` so a short reply at the bottom keeps live follow active. */
const AT_END_TOLERANCE_PX = 40;

export function forkReplyJumpLeavesEnd(
  state:
    | {
        readonly contentLength?: number;
        readonly scrollLength?: number;
        readonly positionAtIndex?: (index: number) => number;
      }
    | null
    | undefined,
  index: number,
  rowCount: number,
): boolean {
  if (
    state &&
    typeof state.contentLength === "number" &&
    typeof state.scrollLength === "number" &&
    typeof state.positionAtIndex === "function" &&
    Number.isFinite(state.contentLength) &&
    Number.isFinite(state.scrollLength)
  ) {
    const targetTop = Math.max(0, state.positionAtIndex(index) - FORK_BOT_REPLY_VIEW_OFFSET);
    const bottomTop = Math.max(0, state.contentLength - state.scrollLength);
    return bottomTop - targetTop > AT_END_TOLERANCE_PX;
  }
  return index < rowCount - 1;
}
