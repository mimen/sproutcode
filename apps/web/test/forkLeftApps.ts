import { afterEach } from "vite-plus/test";

import type { Screen } from "./render";

/** As long as the last wait of a test that ran out of time can take, and less than a hook may. */
const LONGEST_END_MS = 10_000;

/** The apps on the page, and when each one's test is through with it. */
const open = new Map<Screen, Promise<void>>();

/** Knows from here on whether the test closed what it rendered. */
export function trackApp(screen: Screen) {
  const close = screen[Symbol.asyncDispose];
  const ended = Promise.withResolvers<void>();
  open.set(screen, ended.promise);
  Object.assign(screen, {
    [Symbol.asyncDispose]: async () => {
      try {
        await close.call(screen);
      } finally {
        open.delete(screen);
        ended.resolve();
      }
    },
  });
}

/**
 * A test that ran out of time goes on by itself. Its app would stand beside the next test's, take
 * its clicks, and its cleanup would empty the next test's fake server. So its app is closed here,
 * which fails whatever it still waits for, and the next test starts once it has cleaned up.
 */
afterEach(async ({ task }) => {
  if (task.result?.state !== "fail" || open.size === 0) return;
  const left = [...open];
  for (const [screen] of left) {
    await screen.unmount();
    screen.container.remove();
  }
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  await Promise.race([Promise.all(left.map(([, ended]) => ended)), wait(LONGEST_END_MS)]);
  // What was acquired before the app is released right after it.
  await wait(0);
});
