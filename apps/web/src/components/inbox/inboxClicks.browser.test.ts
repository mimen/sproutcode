import { expect, it, vi } from "vite-plus/test";

import { fakeTimers } from "../../../test/render";
import { INBOX_SETTLE_MS, isInboxSettling, spendInboxClicks } from "./inboxClicks";

it("uses up presses in the window that moved on, such as a pop-out, and in no other", () => {
  using _timers = fakeTimers();
  const frame = document.body.appendChild(document.createElement("iframe"));
  using _frame = { [Symbol.dispose]: () => frame.remove() };
  const popout = frame.contentWindow!;
  const presses: string[] = [];
  const make = (view: Window, name: string) => {
    const button = view.document.body.appendChild(view.document.createElement("button"));
    button.addEventListener("click", () => presses.push(name));
    button.addEventListener("keydown", ({ key }) => presses.push(name + key));
    return {
      click: () => button.click(),
      key: (key: string, repeat = false) =>
        button.dispatchEvent(new KeyboardEvent("keydown", { key, repeat, bubbles: true })),
      [Symbol.dispose]: () => button.remove(),
    };
  };
  using inPopout = make(popout, "popout");
  using inMain = make(window, "main");

  spendInboxClicks(popout, true);
  inPopout.click();
  inPopout.key("Enter");
  inPopout.key("2");
  inPopout.key("a");
  inMain.click();
  expect(presses.splice(0)).toEqual(["popouta", "main"]);

  // A key held down stays one press for as long as it is held.
  vi.advanceTimersByTime(INBOX_SETTLE_MS - 1);
  inPopout.key("Enter", true);
  vi.advanceTimersByTime(INBOX_SETTLE_MS - 1);
  expect(isInboxSettling(popout)).toBe(true);
  vi.advanceTimersByTime(1);
  expect(isInboxSettling(popout)).toBe(false);
  inPopout.click();
  inPopout.key("Enter");
  expect(presses).toEqual(["popout", "popoutEnter"]);
});
