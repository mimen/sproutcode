import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { settleField } from "./forkFieldInView";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("brings a field back that the first move put behind the keyboard", () => {
  const keyboard = 336;
  const covered = 852 - keyboard;
  // The keyboard lifted the list, which still reports where it was before.
  let position = 1_000;
  let reported = position - keyboard;
  const field = { at: 900, height: 70 };
  const place = () => ({
    top: field.at - position,
    bottom: field.at - position + field.height,
  });
  settleField({
    measure: (then) => then(place()),
    coveredFrom: () => covered,
    scroll: (by) => {
      position = reported + by;
      reported = position;
    },
  });
  expect(place().top).toBeGreaterThan(covered);
  vi.runAllTimers();
  expect(place().bottom).toBeLessThan(covered);
  expect(place().top).toBeGreaterThan(120);
});
