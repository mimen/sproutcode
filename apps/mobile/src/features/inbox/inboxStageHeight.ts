/** Fork: how tall the one large piece of the Inbox's viewer is. */
export const INBOX_STAGE = 288;
const LEAST = 200;
/** What stays free between the viewer and the answers under it. */
const GAP = 12;

/**
 * As tall as leaves the whole viewer, with its caption and its strip, in sight above the answers on
 * the reply box. At its least the page scrolls instead.
 */
export const inboxStageHeight = (input: {
  /** What the page shows of itself between its bar and the reply box. */
  readonly room: number;
  /** What is on the page before the viewer. */
  readonly above: number;
  /** The viewer without the large piece. */
  readonly rest: number;
}): number =>
  Math.round(Math.min(INBOX_STAGE, Math.max(LEAST, input.room - input.above - input.rest - GAP)));
