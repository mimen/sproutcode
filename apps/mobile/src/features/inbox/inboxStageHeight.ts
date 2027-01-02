/** Fork: how tall the one large piece of an Inbox page is. */
export const INBOX_STAGE = 288;
const LEAST = 200;
/** What stays free between the card it is in and the answers under it. */
const GAP = 12;

/** What is left for it, with the whole card in sight above the answers on the reply box. */
export const inboxStageRoom = (input: {
  /** What the page shows of itself between its bar and the reply box. */
  readonly room: number;
  /** What is on the page before the card. */
  readonly above: number;
  /** The card without the large piece. */
  readonly rest: number;
}): number => Math.round(input.room - input.above - input.rest - GAP);

/** A picture's height in the room that is left. At its least the page scrolls instead. */
export const inboxStageHeight = (left: number | null): number =>
  left === null ? INBOX_STAGE : Math.min(INBOX_STAGE, Math.max(LEAST, left));
