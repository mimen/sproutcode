// One thread shows another one's request, and the answer goes to the thread that asked (proof job
// inbox-shown). The list, both tools and the server's checks are the real ones.
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import { startApp } from "./drive.mjs";

const drive = await startApp();
const { home, page, right, until, open, words, threads, callTool, say, shot } = drive;
const read = (query, ...values) => {
  const database = new NodeSqlite.DatabaseSync(NodePath.join(home, "userdata", "statev2.sqlite"), {
    readOnly: true,
  });
  try {
    return database.prepare(query).get(...values)?.found;
  } finally {
    database.close();
  }
};
const owner = threads["bot-doctor"];
const asked = (field) =>
  read(
    `SELECT ${field} AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'user_input_request' ORDER BY ordinal DESC LIMIT 1`,
    owner,
  );
const runs = (thread) =>
  read(
    "SELECT count(*) AS found FROM orchestration_v2_projection_runs WHERE thread_id = ?",
    thread,
  );
try {
  await open("bot-doctor");
  await say(
    `use t3_ask_user ${JSON.stringify({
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
    })}`,
  );
  await until(() => asked("status") === "waiting", 30);
  const key = asked("json_extract(payload_json, '$.requestId')");

  await open("plain");
  await callTool("t3_list_requests", { elsewhere: true });
  right(
    "an agent lists what another thread asks",
    (await words()).includes(key),
    (await words()).slice(-500),
  );
  await callTool("t3_show_request", { requestIds: [key] });
  const card = page.locator("[data-fork-answer-panel]");
  right(
    "its thread shows the request and names the thread that asked",
    await until(
      async () => /Lanterns[^]*from[^]*Bot Doctor[^]*Which lanterns\?/.test(await card.innerText()),
      15,
    ),
    await card.innerText().catch(() => "no card"),
  );
  await shot("shown");
  // A card that just opened takes no click for a moment.
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: "Back to the chat" }).click();
  await card.waitFor({ state: "hidden" });
  await callTool("t3_update_request", { requestId: key, revision: 1, settledAs: "Round" });
  right(
    "the agent that shows it cannot settle it",
    asked("status") === "waiting" && (await words()).includes("TOOL REFUSED"),
    (await words()).slice(-500),
  );

  const before = { here: runs(threads.plain), owner: runs(owner) };
  await page.getByRole("button", { name: /^Open the first of/ }).click();
  await page.waitForTimeout(1000);
  await page.keyboard.press("Alt+1");
  await page.keyboard.press("Enter");
  right(
    "the answer reaches the thread that asked and starts its work",
    await until(() => asked("status") === "completed" && runs(owner) > before.owner, 30),
    { status: asked("status"), runs: runs(owner) },
  );
  right(
    "the thread that showed it does nothing with the answer",
    runs(threads.plain) === before.here &&
      asked("json_extract(payload_json, '$.forkAnsweredIn')") === threads.plain,
    { runs: runs(threads.plain), before },
  );
  await page.reload();
  right(
    "one line of it stays where it was answered",
    await until(
      async () => /Pick the paper lanterns[^]*sent to[^]*Bot Doctor/.test(await words()),
      15,
    ),
    (await words()).slice(-500),
  );
  await shot("answered-here");
  await open("bot-doctor");
  await page.waitForTimeout(1500);
  await shot("answered-in-its-own-thread");
} finally {
  await drive.stop();
}
drive.finish();
