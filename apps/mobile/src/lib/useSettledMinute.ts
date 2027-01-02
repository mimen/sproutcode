// fork: inbox. Clocks for a screen that is too large to render once a minute.
import { minuteTick } from "@t3tools/client-runtime/clock";
import { nextSnoozeWakeAfter } from "@t3tools/client-runtime/state/thread-list";
import { useState, useSyncExternalStore } from "react";

import { minuteTickToEpochMs, useNowAfter } from "./clock";

const nowMs = () => minuteTickToEpochMs(minuteTick.getSnapshot());

function createSettledMinute() {
  let held = nowMs();
  return {
    read(answer: (nowMs: number) => string) {
      const now = nowMs();
      if (held !== now && answer(held) !== answer(now)) held = now;
      return held;
    },
  };
}

/**
 * The last minute at which `answer` came out as it does now. It is for a large screen that needs the
 * time for one small thing: it renders again when that changes, and not once a minute, which costs
 * battery. `answer` runs on every render and every minute, so it has to be cheap.
 */
export function useSettledMinute(answer: (nowMs: number) => string): number {
  const [minute] = useState(createSettledMinute);
  const read = () => minute.read(answer);
  return useSyncExternalStore(minuteTick.subscribe, read, read);
}

/**
 * The time as far as snoozes need it. It advances the moment one expires and at no
 * other, for a screen that is too large to render once a minute.
 */
export function useSnoozeNowMs(
  snoozes: ReadonlyArray<{ readonly snoozedUntil?: string | null }>,
): number {
  const [latestMs, setLatestMs] = useState(() => Date.now());
  const nowMs = Math.max(latestMs, useNowAfter(nextSnoozeWakeAfter(snoozes, latestMs)));
  if (nowMs !== latestMs) setLatestMs(nowMs);
  return nowMs;
}
