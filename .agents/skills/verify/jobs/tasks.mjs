// Checks what a bot hands the user: any bot not turned off can, the user finishes it on the Tasks page,
// and the bot's own thread hears of it (proof job tasks). Leaves the pictures a pull request needs.
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import { startApp } from "./drive.mjs";

const job = await startApp();
const { page, right, until, open, say, shot, home, threads } = job;
const origin = new URL(page.url()).origin;
const ask = (query, ...values) => {
  const database = new NodeSqlite.DatabaseSync(NodePath.join(home, "userdata", "statev2.sqlite"), {
    readOnly: true,
  });
  try {
    return database.prepare(query).all(...values);
  } finally {
    database.close();
  }
};
const saved = () => ask("SELECT count(*) AS n FROM fork_tasks")[0].n;
const heard = (thread, words) =>
  ask(
    "SELECT count(*) AS n FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'user_message' AND instr(payload_json, ?) > 0",
    threads[thread],
    words,
  )[0].n;

const day = (ahead) => {
  const date = new Date(Date.now() + ahead * 86_400_000);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
};
const base = {
  doneWhen: "It is settled.",
  did: ["Collected the papers"],
  stopped: "It needs you.",
};
const refund = {
  title: "Get the double water charge refunded",
  kind: "conversation",
  part: "Call Dana and ask for one of the two charges back.",
  doneWhen: "You have a refund date and a case number.",
  minutes: 15,
  did: [
    "Matched both payments to the bank statement",
    "Filled in the refund form, which was turned down",
    "Got the number of the person who can approve it",
  ],
  why: "identity",
  stopped: "They only discuss an account with its owner.",
  contact: { name: "Dana Whitlock", company: "Alder Water", phone: "(415) 555-0132" },
  hours: "Weekdays 8 AM to 4:30 PM",
  facts: [
    { label: "Account", value: "40-2291-7" },
    { label: "Charged twice", value: "January 4" },
  ],
  script: "Hi Dana, I was charged twice on January 4. Could you refund one of the two?",
  questions: ["When does the refund arrive?", "What is the case number?"],
};
const expenses = [
  {
    ...base,
    title: "Confirm the insurance on a recorded line",
    kind: "conversation",
    part: "Confirm it.",
    minutes: 15,
    why: "voice",
    contact: { name: "Marcus Bell", phone: "(415) 555-0171" },
    deadline: { date: day(9), lost: "The shop is not covered." },
  },
  {
    ...base,
    title: "Show your ID on camera for the card reader",
    kind: "computer",
    part: "Hold it up.",
    minutes: 10,
    why: "identity",
  },
  {
    ...base,
    title: "Read and sign the tax return",
    kind: "computer",
    part: "Sign it.",
    minutes: 45,
    why: "identity",
    ready: false,
    deadline: { date: day(20), lost: "There is a late fee." },
  },
];
const invoices = [
  {
    ...base,
    title: "Ask Priya to hold the shop rent",
    kind: "conversation",
    part: "Ask her.",
    minutes: 20,
    why: "voice",
    contact: { name: "Priya Anand", phone: "(415) 555-0118" },
  },
  {
    ...base,
    title: "Sign the lease with the online notary",
    kind: "computer",
    part: "Sign it.",
    minutes: 25,
    why: "identity",
    person: "Helen Voss",
  },
  {
    ...base,
    title: "Return the wrong shelf brackets",
    kind: "errand",
    part: "Take them back.",
    minutes: 15,
    why: "place",
    place: { name: "Orchard Hardware", address: "12 Orchard Street" },
    deadline: { date: day(3), lost: "The refund." },
    bring: ["The receipt"],
  },
  {
    ...base,
    title: "Pick up the repaired lantern press",
    kind: "errand",
    part: "Pick it up.",
    minutes: 10,
    why: "place",
    place: { name: "Linden Electric" },
  },
  {
    ...base,
    title: "Measure the back room for shelves",
    kind: "hands",
    part: "Measure it.",
    minutes: 20,
    why: "hands",
    place: { name: "Shop" },
  },
  {
    ...base,
    title: "Set up the new kiln",
    kind: "hands",
    part: "Set it up.",
    minutes: 120,
    why: "hands",
    place: { name: "Shop" },
    person: "Jonah Reyes",
  },
];
/** Has a bot hand over a task, through the same tool a real agent uses. */
const give = async (task) => {
  const before = saved();
  await say(`use t3_user_task_give ${JSON.stringify(task)}`);
  return until(() => saved() > before, 20);
};
const main = page.locator("[data-slot=sidebar-inset]");
const see = (words) =>
  main
    .getByText(words, { exact: true })
    .first()
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
const goTasks = () =>
  page.locator('a[href^="/bots/tasks"]').filter({ hasText: "Tasks" }).first().click();

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/bots/tasks`);
  right("the page says when there are no tasks", await see("No tasks"));
  await shot("tasks-empty");

  await page.goto(`${origin}/settings/bots`);
  await page.getByRole("button", { name: "All", exact: true }).first().click({ timeout: 10_000 });
  await page.getByRole("menuitemcheckbox", { name: "Bot Doctor" }).click();
  await page.waitForTimeout(700);
  await shot("tasks-setting");
  await page.keyboard.press("Escape");
  await open("bot-doctor");
  await say(`use t3_user_task_give ${JSON.stringify(refund)}`);
  await until(async () => (await job.words()).includes("may not hand the user tasks"), 20);
  right("a bot the user turned off is refused", saved() === 0, saved());

  await open("expense-organizer");
  right("any other bot can hand over a task", await give(refund), await job.words());
  await say(`use t3_user_task_give ${JSON.stringify(refund)}`);
  await until(async () => (await job.words()).includes("already have this task"), 20);
  right("but not the same one twice", saved() === 1, saved());
  const reported = { id: "EO-1", kind: "do", summary: "Call Dana", context: "Ask for it back." };
  await say(`use t3_bot_status ${JSON.stringify({ items: [reported], status: "Waiting" })}`);
  right(
    "a bot can't put a task in its status report instead",
    await until(async () => (await job.words()).includes("goes on the user's Tasks page"), 20),
  );
  for (const task of expenses) await give(task);
  await open("invoice-sender");
  for (const task of invoices) await give(task);
  right("ten tasks were handed over", saved() === 10, saved());

  await goTasks();
  right("they are on the Tasks page", await see(refund.title));
  await page.waitForTimeout(700);
  await shot("tasks");
  await main.getByRole("button", { name: "All bots" }).click();
  await page.waitForTimeout(500);
  await shot("tasks-bot-filter");
  await page
    .getByRole("button", { name: /Expense Organizer/ })
    .last()
    .click();
  right(
    "a bot's name narrows the list to its tasks",
    (await main.locator('a[href*="task="]').count()) === 4,
    await main.locator('a[href*="task="]').count(),
  );
  await page.waitForTimeout(300);
  await shot("tasks-one-bot");
  await main
    .getByRole("button", { name: /Expense Organizer/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /All bots/ })
    .last()
    .click();

  await main.getByText(refund.title).click();
  await see("Dana Whitlock");
  await page.waitForTimeout(500);
  await shot("task-open");
  await main.getByLabel("When does the refund arrive?").fill("January 20");
  await main.getByPlaceholder("How did it go?").fill("Dana was kind");
  // What was typed is still there after a look at something else.
  await main.getByRole("link", { name: "Tasks" }).click();
  await main.getByText(refund.title).click();
  right(
    "typed answers survive leaving the task",
    (await main.getByLabel("When does the refund arrive?").inputValue()) === "January 20",
  );
  await main.getByRole("button", { name: "Done", exact: true }).click();
  await main.getByRole("button", { name: "Undo", exact: true }).first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(300);
  await shot("task-done");
  await main.getByRole("button", { name: "Undo", exact: true }).first().click();
  await page.waitForTimeout(12_000);
  right(
    "undone in time, the bot never hears of it",
    heard("expense-organizer", "[Task done") === 0 && (await see(refund.title)),
  );
  await main.getByText(refund.title).click();
  right(
    "and what was written is there again",
    (await main.getByLabel("When does the refund arrive?").inputValue()) === "January 20",
  );
  await main.getByRole("button", { name: "Done", exact: true }).click();
  await main.getByRole("button", { name: "Undo", exact: true }).first().waitFor({ timeout: 8000 });
  // The server stops before it could tell the bot, which must not lose the answer.
  await job.restart();
  right(
    "the bot hears the answer, also after a restart",
    await until(() => heard("expense-organizer", "January 20") > 0, 40),
  );

  await page.goto(`${origin}/bots/tasks`);
  await see("Return the wrong shelf brackets");
  await main.getByText("Return the wrong shelf brackets").click();
  await main.getByRole("button", { name: "Hand back" }).click();
  await main.getByRole("button", { name: "Something is missing" }).click();
  await main.getByPlaceholder("Reason (optional)").fill("The receipt is not in the bag.");
  await page.waitForTimeout(300);
  await shot("task-hand-back");
  await main.getByRole("button", { name: "Hand back", exact: true }).click();
  right(
    "a task handed back reaches its bot with the reason",
    await until(() => heard("invoice-sender", "The receipt is not in the bag.") > 0, 30),
  );

  await page.goto(`${origin}/bots/tasks`);
  await see("Pick up the repaired lantern press");
  await main.getByRole("checkbox", { name: /repaired lantern press/ }).hover();
  await page.waitForTimeout(300);
  await shot("tasks-check-hover");
  const circle = main.getByRole("checkbox", { name: /repaired lantern press/ });
  const spot = await circle.boundingBox();
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height + 14);
  await page.waitForTimeout(800);
  right("a click under the circle does not finish the task", await circle.isVisible());
  await circle.click();
  right(
    "a task is checked off from the list, and its bot hears of it",
    await until(() => heard("invoice-sender", "Pick up the repaired lantern press") > 1, 30),
    heard("invoice-sender", "Pick up the repaired lantern press"),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/bots/tasks`);
  await see("Ask Priya to hold the shop rent");
  await page.waitForTimeout(700);
  await shot("tasks-narrow");
  await main.getByText("Ask Priya to hold the shop rent").click();
  await see("Priya Anand");
  await page.waitForTimeout(500);
  await shot("task-open-narrow");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`${origin}/bots/tasks`);
  await see("Ask Priya to hold the shop rent");
  await page.waitForTimeout(700);
  await shot("tasks-dark");
} catch (error) {
  await shot("failed").catch(() => undefined);
  right(`it got to the end: ${String(error).slice(0, 400)}`, false);
} finally {
  await job.stop();
}
job.finish();
