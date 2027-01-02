import { expect, it } from "vite-plus/test";

import {
  answerCardMaxHeight,
  answerCardStartsFolded,
  answerContextRoom,
  answersCoverAction,
  wholeLines,
  wholeRows,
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
