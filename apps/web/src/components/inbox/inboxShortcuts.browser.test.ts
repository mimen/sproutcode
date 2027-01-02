import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { expect, it, vi } from "vite-plus/test";

import { inboxCommandOf, spendInboxKey } from "./inboxShortcuts";

const press = (target: Element, key: string, more: KeyboardEventInit = {}, type = "keydown") => {
  const code = key === " " ? "Space" : `Key${key.toUpperCase()}`;
  const event = new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true, ...more });
  target.dispatchEvent(event);
  return event;
};
/** What an open update, or an open request, makes of a key pressed on `target`. */
const commandOn = (target: Element, key: string, updateOpen = true, more?: KeyboardEventInit) => {
  let command: string | null = null;
  const listen = (event: KeyboardEvent) => {
    command = inboxCommandOf(event, DEFAULT_RESOLVED_KEYBINDINGS, { updateOpen });
  };
  window.addEventListener("keydown", listen);
  press(target, key, more);
  window.removeEventListener("keydown", listen);
  return command;
};
const add = (html: string) => {
  document.body.insertAdjacentHTML("beforeend", html);
  return document.body.lastElementChild!;
};

it("acts on an open update only, and never on a request, on typed words or for another control", () => {
  const keys = [" ", "p", "l", "m"];
  expect(keys.map((key) => commandOn(document.body, key))).toEqual([
    "inbox.gotIt",
    "inbox.lowerPriority",
    "inbox.lessLikeThis",
    "inbox.moreLikeThis",
  ]);
  expect(keys.map((key) => commandOn(document.body, key, false))).toEqual([null, null, null, null]);
  expect(keys.map((key) => commandOn(document.body, key, true, { repeat: true }))).toEqual([
    null,
    null,
    null,
    null,
  ]);
  // Feedback on a request starts with R, which only opens its menu.
  expect(commandOn(document.body, "r", false)).toBe("inbox.feedback");
  const box = add("<textarea></textarea>");
  expect([...keys, "a", "z", "r"].map((key) => commandOn(box, key))).toEqual(Array(7).fill(null));
  // Space presses the button that has the focus. The line of the open update is no other button.
  expect(commandOn(add("<button>Undo</button>"), " ")).toBeNull();
  expect(commandOn(add("<button data-inbox-line>Another</button>"), " ")).toBeNull();
  expect(commandOn(add('<button data-inbox-line aria-current="true">Open</button>'), " ")).toBe(
    "inbox.gotIt",
  );
});

it("uses a key up until it is let go, so what opens next never hears it", () => {
  const heard = vi.fn();
  const next = add("<button>Answer</button>");
  next.addEventListener("keydown", heard);
  next.addEventListener("keyup", heard);
  spendInboxKey(press(document.body, " "));
  expect(press(next, " ", { repeat: true }).defaultPrevented).toBe(true);
  expect(press(next, " ", {}, "keyup").defaultPrevented).toBe(true);
  expect(heard).not.toHaveBeenCalled();
  press(next, " ");
  expect(heard).toHaveBeenCalledOnce();
});
