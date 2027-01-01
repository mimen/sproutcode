// The access card when its answer comes early, and beside an ordinary request (proof job
// access-beside). It runs next to access-card, which walks the sign-ins.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { accessAgent } from "./access-agent.mjs";
import { startApp } from "./drive.mjs";

const drive = await startApp();
const { home, page, right, until, open, words, stored, callTool, shot } = drive;
const { card, seen, shows, press, next, close, status } = accessAgent(drive);
try {
  await open("plain");

  // Pressed while the turn that asked still runs. That turn and the next both end without a word.
  const linger = NodePath.join(home, "linger");
  NodeFS.writeFileSync(linger, "");
  const shutter = { label: "Shutter remote", reason: "Open the shop front" };
  await drive.say(
    `use request_secret ${JSON.stringify({ ...shutter, card: { enter: "none", button: "Allow it" } })}`,
  );
  await shows("Allow it");
  await press("Allow it");
  await shows("The agent is working on it");
  NodeFS.rmSync(linger);
  // The turn that asked is over, and the one with the answer runs.
  await page.waitForTimeout(3000);
  const held = await shows("The agent is working on it", 1);
  next();
  right(
    "a card answered during the turn that asked can be used again once the agent stops",
    held && (await shows("Allow it", 20)),
    (await words()).slice(-500),
  );

  // Beside an ordinary request, which the composer answers.
  await callTool("t3_ask_user", {
    questions: [
      {
        header: "Lanterns",
        question: "Which lanterns?",
        title: "Pick the paper lanterns",
        context: "Both are in stock.",
        confirm: false,
        options: [
          { label: "Round", description: "Forty of them" },
          { label: "Square", description: "Thirty of them" },
        ],
      },
    ],
  });
  const requests = page.locator("[data-fork-requests-box]");
  await requests.getByText("Pick the paper lanterns").click();
  await page.waitForTimeout(1000);
  await shot("beside-a-request");
  const ordinary = () =>
    stored(
      "SELECT status AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'user_input_request' ORDER BY ordinal DESC LIMIT 1",
    );
  await press("Allow it");
  await shows("The agent is working on it");
  right(
    "pressing the card leaves an ordinary request open on the composer",
    ordinary() === "waiting" && (await page.locator("[data-fork-answer-panel]").count()) === 1,
    { ordinary: ordinary() },
  );
  next(close("Shutter open"));
  await seen("Shutter open");
  await page.keyboard.press("Escape");
  await callTool("request_secret", { ...shutter, card: { enter: "none", button: "Allow it" } });
  await page.mouse.move(600, 300);
  await page.mouse.wheel(0, -8000);
  await page.waitForTimeout(500);
  await requests.getByText(/Shutter remote/).click();
  right(
    "its line under Requests scrolls to the card",
    await until(
      () =>
        card
          .last()
          .evaluate((form) => {
            const { top, bottom } = form.getBoundingClientRect();
            const composer = [...document.querySelectorAll("[contenteditable=true]")].at(-1);
            return top > 0 && bottom < composer.getBoundingClientRect().top;
          })
          .catch(() => false),
      8,
    ),
    (await words()).slice(-500),
  );
  await requests.getByText("Pick the paper lanterns").click();
  await page.waitForTimeout(800);
  await page.keyboard.press("Alt+1");
  // Picking sends nothing by itself.
  await page.keyboard.press("Enter");
  right(
    "answering the request leaves the card open",
    (await until(() => ordinary() === "completed", 20)) && status() === "pending",
    { ordinary: ordinary(), status: status() },
  );
} finally {
  await drive.stop();
}
drive.finish();
