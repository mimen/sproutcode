import { minuteTick } from "@t3tools/client-runtime/clock";
import { useState, useSyncExternalStore } from "react";

/** The minute tick is a UTC time with its `Z` cut off. */
const nowMs = () => Date.parse(`${minuteTick.getSnapshot()}Z`);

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
 * The last minute at which `answer` came out as it does now. It is for a large view that needs the
 * time for one small thing, such as what is still snoozed: it renders again when that changes, and
 * not once a minute. `answer` runs on every render and every minute, so it has to be cheap.
 */
export function useSettledMinute(answer: (nowMs: number) => string): number {
  const [minute] = useState(createSettledMinute);
  const read = () => minute.read(answer);
  return useSyncExternalStore(minuteTick.subscribe, read, read);
}
