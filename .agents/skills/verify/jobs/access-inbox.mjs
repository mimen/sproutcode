// The access card on an open Inbox page while its agent changes it in the middle of a turn (proof
// job access-inbox). Nothing is clicked between the changes.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { accessAgent } from "./access-agent.mjs";
import { startApp } from "./drive.mjs";

const drive = await startApp();
const { home, page, right, until, open, words, stored, callTool, shot, context } = drive;
const { card, shows, press, next, change } = accessAgent(drive);
const newest = (field) =>
  stored(
    `SELECT ${field} AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'secret_request' ORDER BY ordinal DESC LIMIT 1`,
  );
const revision = () => newest("json_extract(payload_json, '$.forkRevision')");
const running = () =>
  stored(
    "SELECT count(*) AS found FROM orchestration_v2_projection_runs WHERE thread_id = ? AND status = 'running'",
  ) === 1;
/** What the agent does next, and how long after the server had it the page showed it. */
const arrives = async (calls, look) => {
  const before = revision();
  next(...calls);
  await until(() => revision() !== before, 15);
  const at = Date.now();
  const came = await until(look, 6);
  return { came, ms: Date.now() - at, running: running() };
};
const soon = ({ came, ms, running: still }) => came && ms < 1_500 && still;
try {
  let listReads = 0;
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      listReads += String(payload).split("fork.inbox.list").length - 1;
    }),
  );
  await open("plain");
  const google = ["Google", "boxoffice@afterhours.example"];
  await callTool("request_secret", {
    label: google[0],
    reason: google[1],
    card: { enter: "none", button: "Start sign-in" },
  });
  const linger = NodePath.join(home, "linger");
  NodeFS.writeFileSync(linger, "");
  const today = await context.newPage();
  await today.goto(new URL("/bots/today", page.url()).href);
  await page.getByText("Inbox", { exact: true }).filter({ visible: true }).first().click();
  await page.getByText("Access to Google").first().click();
  await until(async () => (await card.count()) === 1, 10);
  await press("Start sign-in");
  await shows("The agent is working on it");
  await until(running, 10);
  // Without a briefing Today shows only how many requests are open.
  const counts = async (where) => /Inbox\n1\n/.test(await where.locator("body").innerText());
  const todayLists = () => counts(today);
  const listed = await until(todayLists, 10);
  const readsBefore = listReads;

  const number = await arrives(
    [
      change(...google, {
        enter: "none",
        show: { label: "Tap this number on your phone", number: "58" },
        waiting: "Waiting for your phone",
      }),
    ],
    async () => (await card.innerText()).includes("58"),
  );
  right("a number to tap reaches the open page while the turn goes on", soon(number), number);
  await shot("number");
  const error = await arrives(
    [change(...google, { enter: "none", button: "Try it again", error: "That prompt ran out." })],
    async () => (await card.innerText()).includes("That prompt ran out."),
  );
  right("an error does too", soon(error), error);
  const step = await arrives(
    [
      change(...google, {
        enter: "code",
        show: { label: "Code sent to the phone ending in 42" },
        expiresIn: 240,
      }),
    ],
    async () => (await card.innerText()).includes("ending in 42"),
  );
  right("the next step does too", soon(step), step);
  right(
    "the list row changes with it",
    await until(async () => (await words()).includes("Code for Google"), 3),
    (await words()).slice(0, 900),
  );
  const closed = await arrives(
    [["t3_update_request", { requestId: "$ID", revision: revision(), settledAs: "Signed in" }]],
    async () => (await words()).includes("Signed in") || (await card.count()) === 0,
  );
  right("a card its agent closes stops asking on the open page", soon(closed), closed);
  await shot("closed");
  right(
    "the Inbox count drops it, on Today too, before the turn ends",
    listed &&
      (await until(async () => !(await counts(page)) && !(await todayLists()), 3)) &&
      running(),
    { listed, today: (await today.locator("body").innerText()).slice(0, 400) },
  );
  const reads = listReads - readsBefore;
  right("each change reads the list a time or two, and the rest of the turn does not", reads <= 8, {
    reads,
  });
  NodeFS.rmSync(linger);
} finally {
  await drive.stop();
}
drive.finish();
