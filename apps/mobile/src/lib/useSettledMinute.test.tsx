import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { useSettledMinute, useSnoozeNowMs } from "./useSettledMinute";

const START = new Date("2040-01-02T09:00:10Z");
const WAKES = "2040-01-02T09:03:20.000Z";

it("renders a screen when a minute or a snooze changes something, and at no other", () => {
  vi.useFakeTimers({ now: START });
  const root = createRoot(document.createElement("div"));
  onTestFinished(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });
  const seen = { minute: [] as boolean[], snooze: [] as boolean[] };
  function Minute() {
    const nowMs = useSettledMinute((at) => String(at < Date.parse("2040-01-02T09:02:00Z")));
    seen.minute.push(nowMs < Date.parse("2040-01-02T09:02:00Z"));
    return null;
  }
  function Snooze() {
    seen.snooze.push(useSnoozeNowMs([{ snoozedUntil: WAKES }]) < Date.parse(WAKES));
    return null;
  }
  act(() =>
    root.render(
      <>
        <Minute />
        <Snooze />
      </>,
    ),
  );
  const pass = (seconds: number) => act(() => void vi.advanceTimersByTime(seconds * 1_000));
  const counts = () => [seen.minute.length, seen.snooze.length] as const;
  const [minute, snooze] = counts();
  pass(60);
  expect(counts()).toEqual([minute, snooze]);
  pass(60);
  expect(seen.minute.at(-1)).toBe(false);
  expect(counts()[1]).toBe(snooze);
  // Twenty seconds into a minute, and not at the next one.
  pass(69);
  expect(seen.snooze.at(-1)).toBe(true);
  pass(2);
  expect(seen.snooze.at(-1)).toBe(false);
  const after = counts();
  pass(300);
  expect(counts()).toEqual(after);
});
