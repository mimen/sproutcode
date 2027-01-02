import { expect, it, vi } from "vite-plus/test";

import { act, fakeTimers, render } from "../../test/render";
import { useSettledMinute } from "./useSettledMinute";

const WAKES = Date.parse("2040-01-02T09:03:00Z");
const pass = (minutes: number) => act(() => vi.advanceTimersByTimeAsync(minutes * 60_000));

it("renders again at the minute that changes the answer, and at no other", async () => {
  using _timers = fakeTimers({ now: new Date("2040-01-02T09:00:10Z") });
  const seen: boolean[] = [];
  function Snoozed() {
    const nowMs = useSettledMinute((at) => String(at < WAKES));
    seen.push(nowMs < WAKES);
    return null;
  }
  await using _screen = await render(<Snoozed />);
  const first = seen.length;
  await pass(2);
  expect(seen).toHaveLength(first);
  await pass(1);
  expect(seen.length).toBeGreaterThan(first);
  expect(seen.at(-1)).toBe(false);
  const woken = seen.length;
  await pass(5);
  expect(seen).toHaveLength(woken);
});
