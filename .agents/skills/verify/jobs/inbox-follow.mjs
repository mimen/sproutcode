// Two threads ask to ship one pull request: the second one waits, and hears how the first one ended
// (proof job inbox-follow). Both tools, the card and the server's messages are the real ones.
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import { startApp } from "./drive.mjs";

process.env.PROOF_GITHUB = "1";
const drive = await startApp();
const { home, page, right, until, open, words, threads, say, shot } = drive;
// The pictures are public, so nothing of the real GitHub may get into them.
const outside = [];
await page.route(/^https?:\/\/([^/]+\.)?github(usercontent)?\.com\//, (route) => {
  outside.push(route.request().url());
  return route.abort();
});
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
const first = threads["bot-doctor"];
const second = threads["expense-organizer"];
const asked = (thread) =>
  read(
    "SELECT count(*) AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'user_input_request'",
    thread,
  );
const heard = (thread, text) =>
  read(
    "SELECT count(*) AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'user_message' AND instr(payload_json, ?) > 0",
    thread,
    text,
  );
const ask = (question, context) =>
  say(
    `use t3_ask_user ${JSON.stringify({
      questions: [
        {
          title: "Ship the referral list",
          header: "Referral list",
          question,
          context,
          options: [{ label: "Ship it", description: "I merge it and release it" }],
          pullRequest: { repository: "acme/lantern-shop", number: 12, ships: ["Ship it"] },
        },
      ],
    })}`,
  );
const WAITS = "Expenses is waiting for this too";
const ships = "Ship the list of friends who used your link?";
try {
  await open("bot-doctor");
  await ask(ships, "Guests see who signed up with their link. Every check passes.");
  right("the first question is posted", await until(() => asked(first) === 1, 30), asked(first));
  await page.getByText(ships).first().waitFor({ timeout: 15_000 });
  right("nobody waits for it yet", !(await words()).includes("waiting for this too"));
  const title = "Show guests who used their link";
  right(
    "the card has the pull request as GitHub has it",
    await until(async () => (await words()).includes(title), 20),
    (await words()).slice(-600),
  );
  await shot("follow-nobody");

  await open("expense-organizer");
  await ask("Merge the referral list?", "It holds up the January report.");
  right(
    "the second agent is told that its question was not posted, and what is asked already",
    await until(async () => /NOT POSTED[^]*Ship the list of friends/.test(await words()), 30),
    (await words()).slice(-600),
  );
  right("and it is not in the Inbox", asked(second) === 0, asked(second));

  await open("bot-doctor");
  right(
    "the card says who waits, with nothing to press",
    (await until(async () => (await words()).includes(WAITS), 15)) &&
      (await page.getByRole("button", { name: WAITS }).count()) === 0,
    (await words()).slice(-600),
  );
  await page.getByText(title).first().waitFor({ timeout: 15_000 });
  await shot("follow-thread");
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/bots/questions`);
  await page.getByText("Ship the referral list").first().click({ timeout: 15_000 });
  await page.getByText(WAITS).first().waitFor({ timeout: 15_000 });
  await page.getByText(title).first().waitFor({ timeout: 15_000 });
  await shot("follow-inbox");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(600);
  await shot("follow-inbox-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await shot("follow-inbox-narrow");
  await page.setViewportSize({ width: 1280, height: 860 });

  // A third one, and then the answer in words, which approves nothing for anyone.
  await open("invoice-sender");
  await ask("Merge the referral list today?", "It holds up an invoice.");
  await until(async () => (await words()).includes("NOT POSTED"), 30);
  await open("bot-doctor");
  await until(async () => (await words()).includes("2 others are waiting for this too"), 15);
  await page.getByText(title).first().waitFor({ timeout: 15_000 });
  await shot("follow-thread-two");
  await page.waitForTimeout(1000);
  await page.keyboard.press("Alt+1");
  await page.keyboard.press("Enter");
  const told = "approves nothing for you";
  right(
    "both hear the answer, and that it approves nothing for them",
    await until(
      () => heard(second, told) === 1 && heard(threads["invoice-sender"], told) === 1,
      60,
    ),
    [heard(second, told), heard(threads["invoice-sender"], told), (await words()).slice(-500)],
  );
  await open("expense-organizer");
  await page.waitForTimeout(1500);
  await shot("follow-told");
  right("the page asked nothing of the real GitHub", outside.length === 0, outside);
  right(
    "a question asked after that is posted",
    await ask("Merge the referral list?", "It still holds up the report.").then(() =>
      until(() => asked(second) === 1, 30),
    ),
    asked(second),
  );
} catch (error) {
  await shot("stopped").catch(() => {});
  throw error;
} finally {
  await drive.stop();
}
drive.finish();
