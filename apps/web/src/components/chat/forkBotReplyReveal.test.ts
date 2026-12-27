import { expect, it } from "vite-plus/test";

import { forkReplyJumpLeavesEnd } from "./forkBotReplyReveal";

it("releases follow only when jumping to an unseen bot reply leaves the end of the timeline (AA5)", () => {
  // Reply sits well above later runs -> leaves the end.
  expect(
    forkReplyJumpLeavesEnd(
      { contentLength: 3_000, scrollLength: 800, positionAtIndex: () => 400 },
      2,
      10,
    ),
  ).toBe(true);

  // Short reply at the very end -> stays within the 40px at-end band, keeps live follow active.
  expect(
    forkReplyJumpLeavesEnd(
      { contentLength: 1_200, scrollLength: 800, positionAtIndex: () => 420 },
      9,
      10,
    ),
  ).toBe(false);
});
