import { expect, it } from "vite-plus/test";

import {
  answerCardMaxHeight,
  answerCardStartsFolded,
  answerContextRoom,
  answersCoverAction,
  DAYS_SHARE,
  daysOverAnswers,
  draftCardRoom,
  wholeLines,
  wholeRows,
  offsetToSee,
  offsetToShow,
} from "./forkAnswerCardLayout";

const at = (windowHeight: number, more: object = {}) =>
  answerCardMaxHeight({
    windowHeight,
    keyboardHeight: 0,
    top: 105,
    bottom: 30,
    rowHeight: 44,
    filesHeight: 0,
    ...more,
  });

it("scrolls its answers before it covers what they change, down to two of them", () => {
  const small = { top: 74, bottom: 8, keep: 264 };
  expect(at(667, small)).toBe(667 - 74 - 8 - 24 - 264 - 44);
  // A page with more room gives the answers no less than they had.
  expect(at(932, { keep: 200 })).toBe(Math.min(at(932), 932 - 105 - 30 - 24 - 200 - 44));
  expect(at(568, { ...small, keep: 400 })).toBe(210);
});

it("keeps some chat in view, and the row with Send on screen", () => {
  // A tall phone stops at 600, and a small one at 70 percent of its height.
  expect(at(932)).toBe(600 - 44);
  expect(at(667)).toBe(Math.floor(667 * 0.7) - 44);
  // Four lines of text and files take their room from the card, not from the screen.
  expect(at(852, { rowHeight: 152, filesHeight: 80 })).toBe(Math.floor(852 * 0.7) - 152 - 80);
  for (const windowHeight of [568, 667, 852]) {
    const input = { keyboardHeight: 336, rowHeight: 152, filesHeight: 0 };
    const card = at(windowHeight, input);
    // Its name and the way to close it are all that is left on the smallest.
    expect(card === 46 || card + 152 + 336 + 105 + 30 < windowHeight).toBe(true);
  }
});

it("cuts no message and no line of a draft while one fits", () => {
  // Newest first. The third would be sliced, so it waits for a scroll.
  expect(wholeRows([58, 40, 58], 130)).toBe(98);
  expect(wholeRows([58, 40, 58], 156)).toBe(156);
  expect(wholeRows([90], 60)).toBeNull();
  const field = (room: number, fontScale = 1) =>
    wholeLines({ room, line: 24 * fontScale, padding: 14, most: 5 });
  expect(field(400)).toBe(5 * 24 + 14);
  expect(field(100)).toBe(3 * 24 + 14);
  // Large text has room for its first line and what is above it, however little there is.
  expect(field(20, 2.2)).toBe(Math.ceil(24 * 2.2 + 14));
});

it("gives a short card to the message, then to what was said last, and to the note at the end", () => {
  const room = (card: number, more: object = {}) =>
    draftCardRoom({
      card,
      fixed: 120,
      line: 45,
      padding: 14,
      most: 5,
      field: 400,
      newest: 130,
      note: 90,
      ...more,
    });
  const full = 5 * 45 + 14;
  expect(room(120 + full + 220)).toEqual({ fieldMax: full, showsNote: true, conversation: 130 });
  expect(room(120 + full + 219)).toEqual({ fieldMax: full, showsNote: false, conversation: 219 });
  // Three lines and a bit are three lines, and the bit is too little for anything else.
  expect(room(120 + 170)).toEqual({ fieldMax: 149, showsNote: false, conversation: 21 });
  // Without a conversation the note stays as long as it fits, and a short message leaves it room.
  expect(room(120 + full + 90, { newest: 0 }).showsNote).toBe(true);
  expect(room(120 + 59 + 220, { field: 59 })).toMatchObject({ showsNote: true, conversation: 130 });
});

it("gives the days what the answers leave, and no days where two answers would not be in sight", () => {
  const over = (body: number, more: object = {}) =>
    daysOverAnswers({ body, least: 240, answers: 250, fontScale: 1, ...more });
  // As on an iPhone 16 and an SE.
  expect(over(460, { answers: 180 })).toBe(280);
  expect(over(460)).toBe(240);
  expect(over(376)).toBe(240);
  // The day of a clash over seven hours, on an SE with its bar, its row and its name.
  const se = at(667, { share: DAYS_SHARE, top: 74, bottom: 16 }) - 46;
  expect(over(se, { least: 90 + 7.25 * 22 })).toBe(249.5);
  expect(over(340)).toBeNull();
  // An invite has hours to give away before its day goes.
  expect(over(340, { fewest: 180 })).toBe(222);
  expect(over(290, { fewest: 180 })).toBeNull();
  expect(over(460, { fontScale: 1.94 })).toBeNull();
});

it("scrolls the context alone, or everything when the options leave it no room", () => {
  expect(answerContextRoom({ maxHeight: 556, around: 300, context: 700 })).toBe(256);
  expect(answerContextRoom({ maxHeight: 420, around: 400, context: 700 })).toBeNull();
  // A short one that fits stays where it is.
  expect(answerContextRoom({ maxHeight: 420, around: 370, context: 40 })).toBe(50);
  expect(answerContextRoom({ maxHeight: 420, around: 430, context: 0 })).toBeNull();
});

it("starts a task's card open where the page stays readable over it, and as one line on a call", () => {
  const starts = (more: object) =>
    answerCardStartsFolded({
      isReadMeanwhile: false,
      options: 5,
      windowHeight: 852,
      fontScale: 1,
      ...more,
    });
  expect(starts({})).toBe(false);
  expect(starts({ isReadMeanwhile: true })).toBe(true);
  expect(starts({ windowHeight: 667 })).toBe(true);
  expect(starts({ fontScale: 1.9 })).toBe(true);
});

it("folds the answers only where they would lie over the button of the page", () => {
  const covers = (more: object) =>
    answersCoverAction({ hasAction: true, openHeight: 260, room: 300, ...more });
  expect(covers({})).toBe(false);
  expect(covers({ room: 240 })).toBe(true);
  // A page with nothing to press scrolls over them, and one not laid out yet is not judged.
  expect(covers({ room: 240, hasAction: false })).toBe(false);
  expect(covers({ room: null })).toBe(false);
});

it("makes an answer whole when it is picked, and moves nothing when it is", () => {
  const view = { height: 190, content: 260 };
  const decline = { top: 130, height: 64 };
  // As on an iPhone 16 once the tag under the answers took its room.
  expect(offsetToSee(decline, view, 0)).toBe(4);
  expect(offsetToSee(decline, view, 30)).toBe(30);
  expect(offsetToSee({ top: 0, height: 64 }, view, 30)).toBe(0);
  // One that is taller than the view stays at the line it was tapped on.
  const tall = { top: 60, height: 300 };
  const long = { height: 190, content: 600 };
  expect(offsetToSee(tall, long, 0)).toBe(60);
  expect(offsetToSee(tall, long, 120)).toBe(120);
  expect(offsetToSee(tall, long, 300)).toBe(170);
});

it("keeps the picked answer whole while the keyboard leaves room for less", () => {
  const view = { height: 130, content: 260 };
  expect(offsetToShow({ top: 40, height: 64 }, view)).toBe(0);
  expect(offsetToShow({ top: 104, height: 64 }, view)).toBe(104);
  // The last one ends the list, and no room is left empty under it.
  expect(offsetToShow({ top: 190, height: 64 }, view)).toBe(130);
});
