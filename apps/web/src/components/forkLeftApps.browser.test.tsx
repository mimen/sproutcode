import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";

let cleanedUp = false;

// It goes on after its time is up, as any test does that waits for something slow.
// oxlint-disable-next-line t3code/no-test-timeout-or-unreasoned-skip -- running out of time is what this is about
it.fails("runs out of time with its app open", async () => {
  using _server = { [Symbol.dispose]: () => void (cleanedUp = true) };
  await using _app = await render(<p>left over</p>);
  await expect.element(page.getByText("never there"), { timeout: 2_000 }).toBeVisible();
}, 300);

it("starts on an empty page, after the cleanup of the test before it", () => {
  expect(document.body.textContent).not.toContain("left over");
  expect(cleanedUp).toBe(true);
});
