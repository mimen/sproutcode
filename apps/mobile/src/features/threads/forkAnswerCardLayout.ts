/** Fork: how tall the card of an open question may be, above the row it is answered in. */

/** With the composer's own row. */
const MAX_HEIGHT = 600;
/** What is left of the screen keeps some of the chat in view, on a small phone and with large text. */
const MAX_SHARE = 0.7;
/** A day with its answers is worth a little more of it. */
export const DAYS_SHARE = 0.75;
/** Its name and the way around, which never leave. */
export const ANSWER_CARD_HEAD = 46;
const ROW_HEIGHT = 44;
const GAP = 24;
/** Its name, two answers to scroll through, and the tag of the one that is picked. */
const LEAST_ANSWERS = 210;
/** Less of the context than this is not worth a place of its own. */
const MIN_CONTEXT = 96;

/** Everything on top of the composer's row, so that Send stays on screen. */
export function answerCardMaxHeight(input: {
  readonly windowHeight: number;
  readonly keyboardHeight: number;
  /** The navigation bar. */
  readonly top: number;
  /** What the composer keeps free under itself. */
  readonly bottom: number;
  readonly rowHeight: number | null;
  /** Files above the text. */
  readonly filesHeight: number;
  /** What the answers are about and change as they are picked. They scroll before they cover it. */
  readonly keep?: number;
  /** The most of the screen, where that is not the usual. */
  readonly share?: number;
}): number {
  "worklet";
  const free =
    input.windowHeight - Math.max(0, input.keyboardHeight) - input.top - input.bottom - GAP;
  const whole = Math.min(MAX_HEIGHT, input.windowHeight * (input.share ?? MAX_SHARE), free);
  const around = (input.rowHeight ?? ROW_HEIGHT) + input.filesHeight;
  const most = Math.max(ANSWER_CARD_HEAD, Math.floor(whole - around));
  return input.keep === undefined
    ? most
    : Math.min(most, Math.max(LEAST_ANSWERS, Math.floor(free - input.keep - around)));
}

/** How much of `room` the first rows fill without cutting one, or null where not even one fits. */
export function wholeRows(heights: readonly number[], room: number): number | null {
  let filled = 0;
  for (const height of heights) {
    if (filled + height > room) break;
    filled += height;
  }
  return filled > 0 ? filled : null;
}

/** How tall a field is that shows only whole lines of its text, `most` of them at the most. */
export const wholeLines = (input: {
  readonly room: number;
  readonly line: number;
  /** Above and below the text. */
  readonly padding: number;
  readonly most: number;
}) =>
  Math.ceil(
    Math.max(1, Math.min(input.most, Math.floor((input.room - input.padding) / input.line))) *
      input.line +
      input.padding,
  );

/**
 * Who gets the room on a draft's card when there is little: first whole lines of the message, then
 * what was said last, if all of it fits, and the note about it only after both. The chat above has
 * the note too.
 */
export function draftCardRoom(input: {
  /** The card, and what always stays of it: who it goes to, an email's fields, notices, buttons. */
  readonly card: number;
  readonly fixed: number;
  readonly line: number;
  readonly padding: number;
  readonly most: number;
  /** How tall the field is now. It is shorter than it may be around a short message. */
  readonly field: number;
  /** The least of the conversation that makes sense, and the note. Zero where there is none. */
  readonly newest: number;
  readonly note: number;
}) {
  const room = input.card - input.fixed;
  const fieldMax = wholeLines({ ...input, room });
  const left = Math.max(0, room - Math.min(input.field, fieldMax));
  const showsNote = input.note > 0 && input.newest + input.note <= left;
  return { fieldMax, showsNote, conversation: left - (showsNote ? input.note : 0) };
}

/** The question and its first answers, which are in sight before anything scrolls. */
const FIRST_ANSWERS = 118;

/**
 * How tall the days over the answers are: what the answers leave, and at least as much as shows
 * what it is about. Where even that is too much they give way down to `fewest`. Null where that
 * leaves too few of the answers, or the text is too large for both.
 */
export function daysOverAnswers(input: {
  /** What the card has for both. */
  readonly body: number;
  readonly least: number;
  readonly fewest?: number;
  /** The answers with all there is to them. */
  readonly answers: number;
  readonly fontScale: number;
}): number | null {
  const { least, fewest = least } = input;
  const most = input.body - FIRST_ANSWERS * input.fontScale;
  if (input.fontScale > 1.4 || most < fewest) return null;
  return most < least ? most : Math.max(least, input.body - input.answers);
}

/** Where the answers scroll to once one is picked: as far as makes it whole, from where they are. */
export function offsetToSee(
  row: { readonly top: number; readonly height: number },
  view: { readonly height: number; readonly content: number },
  offset: number,
): number {
  const atTop = row.top;
  const atEnd = row.top + row.height - view.height;
  // One that is taller than the view stays where it was tapped, as long as it fills the view.
  const to = Math.max(Math.min(atTop, atEnd), Math.min(offset, Math.max(atTop, atEnd)));
  if (to === offset) return offset;
  return Math.max(0, Math.min(to, view.content - view.height));
}

/** How far the answers scroll so that the picked one is whole. Not at all while it already is. */
export function offsetToShow(
  row: { readonly top: number; readonly height: number },
  view: { readonly height: number; readonly content: number },
): number {
  if (row.top + row.height <= view.height) return 0;
  return Math.max(0, Math.min(row.top, view.content - view.height));
}

const OPTION = 48;
/** Its foot, the composer's row and what is under that. */
const REST = 110;
/** More than this of the screen, and the card stands on what it is about. */
const READABLE_SHARE = 0.55;

/**
 * Whether the card of a task starts as one line: where the page is read while the task is done, such
 * as what to say on a call, and where the card would leave too little of the page to read.
 */
export const answerCardStartsFolded = (input: {
  readonly isReadMeanwhile: boolean;
  readonly options: number;
  readonly windowHeight: number;
  readonly fontScale: number;
}): boolean =>
  input.isReadMeanwhile ||
  (ANSWER_CARD_HEAD + input.options * OPTION) * input.fontScale + REST >
    input.windowHeight * READABLE_SHARE;

/** Whether the open answers on a page's reply box would lie over the button the page ends with. */
export const answersCoverAction = (input: {
  readonly hasAction: boolean;
  /** The box with its answers. Null until either is laid out. */
  readonly openHeight: number | null;
  /** What the page leaves free under it. */
  readonly room: number | null;
}): boolean =>
  input.hasAction &&
  input.openHeight !== null &&
  input.room !== null &&
  input.openHeight > input.room;

/**
 * The room the context has to scroll in, between a question and options that stay put. Null when
 * they leave too little, and all of it scrolls together.
 */
export function answerContextRoom(input: {
  readonly maxHeight: number;
  /** The heights of what is around the context, and of the context itself. */
  readonly around: number;
  readonly context: number;
}): number | null {
  const room = Math.floor(input.maxHeight - input.around);
  return room < Math.min(input.context, MIN_CONTEXT) ? null : room;
}
