import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished } from "vite-plus/test";

import type { ForkTaskFailure } from "../../state/fork-tasks";
import { useForkTaskFinish } from "./useForkTaskFinish";

/** A page with one button, and a server that answers when told to. */
function open() {
  const seen = { sent: 0, left: 0, missed: [] as ForkTaskFailure[], isFocused: true };
  let answer: (result: ForkTaskFailure | null) => void = () => {};
  function Page() {
    const { sending, failure, finish } = useForkTaskFinish({
      isFocused: () => seen.isFocused,
      onDone: () => (seen.left += 1),
      onMissed: (missed) => seen.missed.push(missed),
    });
    const send = () => {
      seen.sent += 1;
      return new Promise<ForkTaskFailure | null>((resolve) => (answer = resolve));
    };
    return (
      <button onClick={() => void finish(send)}>
        {sending ? "sending" : (failure?.reason ?? "ready")}
      </button>
    );
  }
  const at = document.createElement("div");
  document.body.append(at);
  const root = createRoot(at);
  onTestFinished(() => {
    act(() => root.unmount());
    at.remove();
  });
  act(() => root.render(<Page />));
  const button = at.querySelector("button")!;
  return {
    seen,
    button,
    press: (times = 1) => act(() => Array.from({ length: times }, () => button.click())),
    answers: (result: ForkTaskFailure | null) => act(async () => answer(result)),
  };
}

it("sends once for two quick presses, and leaves only when the server has it", async () => {
  const page = open();
  page.press(2);
  expect(page.seen).toMatchObject({ sent: 1, left: 0 });
  await page.answers(null);
  // A press while the page slides out ends nothing else and brings no error.
  page.press();
  expect(page.seen).toMatchObject({ sent: 1, left: 1, missed: [] });
});

it("keeps the page with the error when the save failed, ready for another press", async () => {
  const page = open();
  page.press();
  await page.answers({ reason: "failed" });
  expect(page.seen).toMatchObject({ left: 0, missed: [] });
  expect(page.button.textContent).toBe("failed");
  page.press();
  expect(page.seen.sent).toBe(2);
});

it("tells of a failed save where the user has gone on", async () => {
  const page = open();
  page.press();
  page.seen.isFocused = false;
  await page.answers({ reason: "failed" });
  expect(page.seen).toMatchObject({ left: 0, missed: [{ reason: "failed" }] });
});
