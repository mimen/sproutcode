import { expect, it } from "vite-plus/test";

import { inboxStageHeight } from "./inboxStageHeight";

it("makes the large picture as tall as leaves the small ones free above the answers", () => {
  // An iPhone 16 with two lines of text and two answers, as measured on a simulator.
  const page = { room: 450, above: 111, rest: 120 };
  const stage = inboxStageHeight(page);
  expect(stage).toBe(207);
  expect(page.above + stage + page.rest).toBeLessThan(page.room);
  // With room to spare it has its full height, and with too little the page scrolls.
  expect(inboxStageHeight({ ...page, room: 700 })).toBe(288);
  expect(inboxStageHeight({ ...page, above: 300 })).toBe(200);
});
