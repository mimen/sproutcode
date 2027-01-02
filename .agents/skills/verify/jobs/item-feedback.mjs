// More or less like this, on a question, an update and a task (proof job item-feedback). It is said
// about being sent the item: the question stays open, and only the bots read it.
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import { startApp } from "./drive.mjs";

const drive = await startApp();
const { home, page, right, until, open, words, say, shot } = drive;
const ask = (query) => {
  const database = new NodeSqlite.DatabaseSync(NodePath.join(home, "userdata", "statev2.sqlite"), {
    readOnly: true,
  });
  try {
    return database.prepare(query).all();
  } finally {
    database.close();
  }
};
const given = () =>
  ask(
    "SELECT type, title, rating, reason, scope, words FROM fork_item_feedback ORDER BY rated_at",
  ).map((row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)));
const asked = () =>
  ask(
    "SELECT status FROM orchestration_v2_projection_turn_items WHERE type = 'user_input_request'",
  ).map(({ status }) => status);
const QUESTION = "Pick when the doors open";
const NEWS = "The heating is fixed";
const TASK = "Show your ID for the card reader";
const WORDS = "Only ask when it costs money";
const origin = new URL(page.url()).origin;
const thumb = () =>
  page.getByRole("button", { name: /^(More|Less|More or less) like this$/ }).first();
const less = () => page.getByRole("dialog").getByText("Less like this").first();
try {
  await open("expense-organizer");
  await say(
    `use t3_ask_user ${JSON.stringify({
      questions: [
        {
          title: QUESTION,
          header: "Doors",
          question: "When should the doors open on Saturday?",
          context: "Ines reads at 7 and would like to greet people first.",
          options: [
            { label: "Open at 6:30", description: "Half an hour to say hello." },
            { label: "Keep 7:00", description: "Nobody comes in early." },
          ],
        },
      ],
    })}`,
  );
  await until(() => asked().length === 1, 30);
  await page.waitForTimeout(1500);
  await say(
    `use t3_bot_status ${JSON.stringify({
      status: "One for you",
      updates: [
        { text: NEWS, kinds: ["Repairs"] },
        { text: "The print shop moved to March", kinds: ["Deliveries"] },
      ],
    })}`,
  );
  await until(() => ask("SELECT 1 FROM fork_items WHERE type = 'update'").length === 2, 30);
  await page.waitForTimeout(1500);
  await say(
    `use t3_user_task_give ${JSON.stringify({
      title: TASK,
      kind: "computer",
      part: "Hold it up.",
      minutes: 10,
      why: "identity",
      doneWhen: "It is settled.",
      did: ["Collected the papers"],
      stopped: "It needs you.",
    })}`,
  );
  await until(() => ask("SELECT 1 FROM fork_items WHERE type = 'task'").length === 1, 30);

  await page.goto(`${origin}/bots/questions`);
  await page.getByText(QUESTION).first().click({ timeout: 15_000 });
  await thumb().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(900);
  await shot("1-rest");
  await page.keyboard.press("r");
  await less().waitFor({ timeout: 5_000 });
  await page.waitForTimeout(400);
  await shot("2-menu");
  await page.keyboard.press("l");
  right(
    "Less counts with the first press",
    await until(() => given()[0]?.rating === "less", 10),
    given(),
  );
  await page.waitForTimeout(400);
  await shot("3-less");
  await page.getByPlaceholder("In your own words").fill(WORDS);
  await page.keyboard.press("Enter");
  right("own words go with it", await until(() => given()[0]?.words === WORDS, 10), given());
  await page.waitForTimeout(800);
  await shot("4-given");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.keyboard.press("r");
  await page.waitForTimeout(700);
  await shot("5-given-menu-dark");
  await page.keyboard.press("1");
  right(
    "a reason is one press, and keeps the words",
    await until(() => given()[0]?.reason === "Not worth asking" && given()[0]?.words === WORDS, 10),
    given(),
  );
  await page.emulateMedia({ colorScheme: "light" });
  right("the question is still open, unanswered", asked().join() === "waiting", asked());
  await page.waitForTimeout(800);
  await page.keyboard.press("z");
  right("Z takes it back", await until(() => given().length === 0, 10), given());
  await page.waitForTimeout(500);
  await page.keyboard.press("m");
  await page.keyboard.press("l");
  await page.waitForTimeout(1500);
  right("M and L alone leave no rating on a question", given().length === 0, given());
  await page.keyboard.press("r");
  await less().waitFor({ timeout: 5_000 });
  await page.keyboard.press("m");
  right("after R, M says more", await until(() => given()[0]?.rating === "more", 10), given());

  const at = () => page.getByText("When should the doors open").first().boundingBox();
  const before = await at();
  await page.keyboard.press("z");
  await until(() => given().length === 0, 10);
  await page.waitForTimeout(500);
  right("nothing on the page moves for it", before.y === (await at()).y, [before, await at()]);

  await page.getByText("Open at 6:30").first().click();
  await page.waitForTimeout(400);
  if (asked()[0] === "waiting")
    await page.getByRole("button", { name: "Send reply" }).click({ timeout: 5_000 });
  if (!(await until(() => asked()[0] !== "waiting", 15))) throw new Error("never answered");
  await page.goto(`${origin}/bots/questions`);
  await page.getByText("More", { exact: true }).last().click({ timeout: 15_000 });
  await page.getByText("History", { exact: true }).last().click();
  await page.getByText(QUESTION).first().click({ timeout: 15_000 });
  await thumb().click({ timeout: 10_000 });
  await less().click();
  await page.keyboard.press("2");
  right(
    "an answered question takes it, from History",
    await until(() => given()[0]?.reason === "Explain it better", 10),
    given(),
  );
  await page.waitForTimeout(900);
  await shot("10-history");
  await page.keyboard.press("z");
  right("and gives it back there", await until(() => given().length === 0, 10), given());

  await page.goto(`${origin}/bots/questions`);
  await page.getByText(NEWS).first().click({ timeout: 15_000 });
  await page
    .getByRole("button", { name: /Got it/ })
    .first()
    .waitFor({ timeout: 10_000 });
  await page.waitForTimeout(900);
  await shot("6-update");
  await thumb().click();
  await less().click();
  await page.waitForTimeout(500);
  await shot("7-update-less");
  right("an update waits while its reasons are open", given().length === 0, given());
  await page.getByText("Everything from").first().click();
  right(
    "then it is rated, and leaves",
    await until(() => given().some(({ type, scope }) => type === "update" && scope === "bot"), 15),
    given(),
  );
  await page.waitForTimeout(900);
  await shot("8-update-done");
  await page.keyboard.press("z");
  right(
    "Undo brings it back",
    await until(
      () =>
        !given().some(({ type }) => type === "update") &&
        ask("SELECT 1 FROM fork_items WHERE type = 'update' AND state = 'unread'").length === 2,
      10,
    ),
    given(),
  );

  await page.goto(`${origin}/bots/tasks`);
  await page.getByText(TASK).first().click({ timeout: 15_000 });
  await thumb().click({ timeout: 10_000 });
  await less().click();
  await page.waitForTimeout(500);
  await shot("9-task-less");
  await page.keyboard.press("Escape");
  right(
    "a task takes it, and stays open",
    (await until(() => given().some(({ type }) => type === "task"), 10)) &&
      ask("SELECT state FROM fork_items WHERE type = 'task'")[0].state === "ready",
    given(),
  );
  await open("plain");
  await say("use t3_list_requests {}");
  right(
    "every agent reads it, also one that is no bot",
    await until(async () => /"feedback":\[/.test(await words()), 30),
    (await words()).slice(-700),
  );
} catch (error) {
  await shot("stopped").catch(() => {});
  throw error;
} finally {
  await drive.stop();
}
drive.finish();
