// A secure card, driven the way a person and an agent use it (proof job secure-cards). The values are
// made up, and the last step looks for them in everything the server wrote.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { startApp } from "./drive.mjs";

const VALUES = { printer: "lantern-printer-7391", parts: "lantern-parts-5520" };
const drive = await startApp();
const { app, home, page, context, threads, right, until, open, words, card, say, callTool } = drive;
const { shot, stored, restart, hash } = drive;
try {
  await open("plain");
  await callTool("request_secret", {
    label: "Label printer password",
    reason: "To print the paper labels for the lantern shop.",
    delivery: "file",
  });
  await page.waitForTimeout(2500);
  await shot("turn-ended");
  right(
    "the agent's turn ends and the card stays",
    (await card("Label printer password").count()) === 1 && /"pending"/.test(await words()),
    (await words()).slice(-400),
  );
  await callTool("request_secret", {
    label: "Parts store key",
    reason: "To look up lantern parts.",
  });
  await callTool("request_secret", {
    label: "label printer  password",
    reason: "To print the paper labels. The password is on the printer's sticker.",
    delivery: "file",
  });
  right(
    "asking again for the same thing revises its card, and another secret gets its own",
    (await page.locator('form[data-v2-item-type="secret_request"]').count()) === 2 &&
      (await words()).includes("on the printer's sticker"),
    (await words()).slice(-600),
  );

  await say("Fold the red ones first");
  await until(async () => (await words()).includes("Hello from the made-up agent."), 20);
  await restart();
  await open("plain");
  await page.waitForTimeout(1500);
  await shot("after-restart");
  right(
    "both cards are there after a message, a server restart and a reload",
    (await page.locator('form[data-v2-item-type="secret_request"]').count()) === 2,
    (await words()).slice(-400),
  );

  await callTool("t3_ask_user", {
    questions: [
      {
        header: "Lanterns",
        question: "Order forty lanterns?",
        title: "Order the paper lanterns",
        context: "They cost $80.",
        options: [
          { label: "Order", description: "Buy them" },
          { label: "Wait", description: "Not yet" },
        ],
      },
    ],
  });
  const requests = page.locator("[data-fork-requests-box]");
  await page.mouse.move(600, 300);
  await page.mouse.wheel(0, -8000);
  await page.waitForTimeout(500);
  await requests.getByText(/Enter label printer/i).click();
  const inView = () =>
    card("printer's sticker").evaluate((form) => {
      const { top, bottom } = form.getBoundingClientRect();
      const composer = [...document.querySelectorAll("[contenteditable=true]")].at(-1);
      return top > 0 && bottom < composer.getBoundingClientRect().top;
    });
  right(
    "its line under Requests scrolls to the card, which is answered in the chat",
    (await until(() => inView().catch(() => false), 8)) &&
      (await words()).includes("Answer it in the chat"),
    (await words()).slice(-500),
  );
  await requests.getByText("Order the paper lanterns").click();
  await page.waitForTimeout(1200);
  await shot("both-open");
  // A choice that pays waits for Send.
  await page.keyboard.press("Alt+1");
  await page.getByRole("button", { name: "Submit message" }).click();
  const question = () =>
    stored(
      "SELECT status AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'user_input_request' ORDER BY ordinal DESC LIMIT 1",
    );
  const pending = () =>
    stored(
      "SELECT count(*) AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'secret_request' AND json_extract(payload_json, '$.secretStatus') = 'pending'",
    );
  right(
    "answering an ordinary request on the composer leaves both secure cards open",
    (await until(() => question() === "completed", 20)) &&
      pending() === 2 &&
      (await page.locator('form[data-v2-item-type="secret_request"]').count()) === 2,
    { question: question(), pending: pending() },
  );
  await shot("question-answered");
  await page.waitForTimeout(1500);
  await page.keyboard.press("Escape");

  const printer = card("printer's sticker");
  await printer.locator("input").fill(VALUES.printer);
  await printer.getByRole("button", { name: "Continue" }).click();
  right(
    "the answer wakes the agent, which reads the value from its file",
    await until(async () => (await words()).includes(`USED FILE ${hash(VALUES.printer)}`), 30),
    (await words()).slice(-600),
  );
  await page.waitForTimeout(800);
  await shot("answered");
  right(
    "answering one card leaves the other open",
    (await card("Parts store key").count()) === 1,
    (await words()).slice(-400),
  );
  await card("Parts store key").locator("input").fill(VALUES.parts);
  await card("Parts store key").getByRole("button", { name: "Continue" }).click();
  right(
    "a T3 tool takes the one-use ref the second answer brings",
    await until(async () => /USED REF TOOL ANSWERED/.test(await words()), 30),
    (await words()).slice(-600),
  );

  right(
    "the messages that carry the answers stay behind their cards",
    !/secret-ref:|\[Secret saved ·/.test(await words()),
    (await words()).slice(-600),
  );
  await callTool("request_secret", { label: "Courier code", reason: "To book the courier." });
  await card("Courier code").getByRole("button", { name: "Decline" }).click();
  right(
    "a decline wakes the agent too",
    await until(async () => (await words()).includes("WENT ON WITHOUT IT"), 30),
    (await words()).slice(-400),
  );

  await callTool("request_secret", { label: "Old till code", reason: "To close the till." });
  const id = [...(await words()).matchAll(/"requestId":\s*"(turn-item:secret-request:[^"]+)"/g)].at(
    -1,
  )?.[1];
  await callTool("t3_update_request", {
    requestId: id,
    revision: 1,
    withdrawReason: "The till was closed by hand.",
  });
  right(
    "the agent can withdraw a card",
    await until(async () => (await card("Old till code").count()) === 0, 10),
    (await words()).slice(-600),
  );

  // Another window still shows the card when its thread is archived.
  await callTool("request_secret", { label: "Safe code", reason: "To count the cash." });
  const stale = await context.newPage();
  await stale.goto(page.url());
  const safe = stale
    .locator('form[data-v2-item-type="secret_request"]')
    .filter({ hasText: "Safe code" });
  // A long conversation can open above the card, and then the pill leads to it.
  await until(async () => {
    if (await safe.isVisible()) return true;
    await stale
      .getByRole("button", { name: /Safe code/ })
      .last()
      .click({ timeout: 500 })
      .catch(() => undefined);
    return false;
  }, 20);
  await page.getByText("Inbox", { exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(1500);
  await shot("inbox");
  right(
    "an idle agent's card is in the Inbox",
    (await words()).includes("Safe code"),
    await words(),
  );
  NodeFS.writeFileSync(NodePath.join(home, "archive"), threads.plain);
  const lastCard = () =>
    stored(
      "SELECT json_extract(payload_json, '$.secretStatus') AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'secret_request' ORDER BY ordinal DESC LIMIT 1",
    );
  app.kill("SIGUSR2");
  right(
    "archiving the thread closes its card",
    await until(() => lastCard() === "cancelled", 15),
    lastCard(),
  );

  const { found, kept } = await drive.leaks(Object.values(VALUES));
  // The agent's own file holds the first, and the saved MCP server the second.
  const allowed = found.filter((path) => /secrets\/(files\/)?[^/]+$/.test(path));
  right(
    "neither value is in the database, a log, a transcript or the browser's storage",
    allowed.length > 0 && allowed.length === found.length && !kept,
    found,
  );
} finally {
  await drive.stop();
}
drive.finish();
