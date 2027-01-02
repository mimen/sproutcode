// Checks what the Tasks list does with a task put away, one that waits on its bot, and the circle of
// one whose outcomes its bot wrote (proof job task-list).
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import { startApp } from "./drive.mjs";

const job = await startApp();
const { page, right, until, open, say, shot, home } = job;
const origin = new URL(page.url()).origin;
const database = new NodeSqlite.DatabaseSync(NodePath.join(home, "userdata", "statev2.sqlite"), {
  readOnly: true,
});
const all = () => database.prepare("SELECT * FROM fork_tasks").all();
const row = (title) => all().find(({ content_json }) => JSON.parse(content_json).title === title);
const task = (title, kind, more) => ({
  title,
  kind,
  part: "Do it.",
  doneWhen: "It is settled.",
  minutes: 15,
  did: ["Collected the papers"],
  stopped: "It needs you.",
  ...more,
});
const shop = { why: "place", place: { name: "Orchard Hardware", address: "12 Orchard Street" } };
const call = (name) => ({ why: "voice", contact: { name, phone: "(415) 555-0118" } });
const tasks = [
  task("Return the wrong shelf brackets", "errand", {
    ...shop,
    question: "Did they take them back?",
    outcomes: [{ label: "They took them back" }, { label: "They were closed" }],
  }),
  task("Get the double charge refunded", "conversation", {
    ...call("Dana Whitlock"),
    outcomes: [
      {
        label: "I got the refund",
        questions: [{ id: "date", label: "Arrives on", question: "When does it arrive?" }],
      },
      { label: "They said no" },
    ],
  }),
  task("Ask Priya to hold the shop rent", "conversation", call("Priya Anand")),
  task("Renew the market permit", "errand", shop),
];
const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
const pay = (payee, amount, reason, method, to, more = {}) =>
  task(`Pay ${payee}`, "payment", {
    why: "identity",
    minutes: 5,
    deadline: { date: soon, lost: "A late fee." },
    payment: {
      payee,
      amount,
      currency: "USD",
      for: reason,
      method,
      to,
      payeeDetails: "known",
      ...more,
    },
  });
const payments = [
  pay("Juno Park", "84", "Cabinet hinges", "Venmo", "@juno-park"),
  pay("Lena Ortiz", "310.50", "Window display materials", "Zelle", "(415) 555-0118"),
  {
    ...pay(
      "Halyard Sound",
      "1250",
      "Sound for the reading",
      "Zelle",
      "halyard.sound@newbank.example",
      {
        payeeDetails: "changed",
        payeeNote:
          "The last four went to pay@halyard.example. The new one came by email from Dana.",
      },
    ),
    outcomes: [{ label: "Paid" }, { label: "Ask Halyard to confirm it", confirms: true }],
  },
];
const main = page.locator("[data-slot=sidebar-inset]");
const toTasks = async () => {
  await page.goto(`${origin}/bots/tasks`);
  await main.getByText("Get the double charge refunded").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
};

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open("invoice-sender");
  for (const given of tasks) {
    const before = all().length;
    await say(`use t3_user_task_give ${JSON.stringify(given)}`);
    await until(() => all().length > before, 20);
  }
  right("four tasks were handed over", all().length === 4, all().length);
  const openTask = async (title) => {
    await toTasks();
    await main.locator('a[href*="task="]').filter({ hasText: title }).first().click();
    // The card takes no click in its first half second.
    await page.waitForTimeout(700);
  };
  const snooze = async (title) => {
    await openTask(title);
    await main.getByRole("button", { name: "Snooze" }).first().click();
    await page.getByRole("menuitem").first().click();
    return until(() => row(title).snoozed_until !== null, 10);
  };
  await snooze("Renew the market permit");
  await openTask("Ask Priya to hold the shop rent");
  await main.getByTestId("composer-editor").click();
  await page.keyboard.type("Until when?");
  await main.getByRole("button", { name: "Send reply" }).click();
  await until(() => row("Ask Priya to hold the shop rent").waiting_since !== null, 10);
  await toTasks();
  const away = main.getByRole("region", { name: "Snoozed" });
  right(
    "a snoozed task is off the list and out of the count",
    (await main.getByText("Renew the market permit").count()) === 1 &&
      (await away.getByText("Renew the market permit").count()) === 1 &&
      (await page.locator('a[href^="/bots/tasks"]').first().innerText()).includes("3"),
  );
  right(
    "one the user asked about says it waits on its bot",
    (await main.getByText("Waiting on its bot").count()) === 1,
  );
  await shot("list-snoozed-waiting");
  await away.getByRole("button", { name: /Bring back/ }).click();
  right(
    "it can be brought back before its time",
    (await until(() => row("Renew the market permit").snoozed_until === null, 10)) &&
      (await until(async () => (await away.count()) === 0, 10)),
  );

  await main.getByRole("checkbox", { name: /They took them back/ }).click();
  await main.getByRole("button", { name: "Undo", exact: true }).first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(300);
  await shot("list-checked-outcome");
  right(
    "the circle picks the first outcome, and says which",
    JSON.parse(row("Return the wrong shelf brackets").result_json).outcome ===
      "They took them back" && (await main.getByText("They took them back").count()) > 0,
  );
  await main.getByRole("checkbox", { name: /I got the refund/ }).click();
  await page.waitForURL(/task=/, { timeout: 8000 });
  right(
    "an outcome with something to fill in opens the task instead",
    row("Get the double charge refunded").state === "ready",
  );
  await page.goto(`${origin}/bots/tasks?kind=conversation`);
  await main.getByText("Get the double charge refunded").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  await shot("list-one-kind");
  right(
    "a link to one kind shows only that one",
    (await main.getByRole("heading", { level: 1 }).innerText()) === "Conversations" &&
      (await main.getByText("Renew the market permit").count()) === 0 &&
      (await main.getByText("Return the wrong shelf brackets").count()) === 0,
  );
  await main.getByText("Get the double charge refunded").first().click();
  await page.waitForURL(/task=/, { timeout: 8000 });
  await main.getByRole("link", { name: "Conversations" }).click();
  right(
    "and is where the way back from a task leads",
    await until(() => page.url().endsWith("?kind=conversation"), 8),
    page.url(),
  );
  await page.goto(`${origin}/bots/tasks?kind=garden`);
  right(
    "a kind nobody knows opens the whole page",
    await until(async () => (await main.getByText("Renew the market permit").count()) === 1, 10),
  );
  await open("invoice-sender");
  await say(
    `use t3_user_task_give ${JSON.stringify(pay("Ada", "9", "A", "Wire", "000123456789"))}`,
  );
  right(
    "a payment with a full account number is refused",
    await until(async () => (await job.words()).includes("Leave out the full card"), 20),
  );
  for (const given of payments) {
    const before = all().length;
    await say(`use t3_user_task_give ${JSON.stringify(given)}`);
    await until(() => all().length > before, 20);
  }
  await page.goto(`${origin}/bots/tasks?kind=payment`);
  await main.getByText("Juno Park").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  await shot("list-payments");
  right(
    "a payment says who and how much, and first of all that its details changed",
    (await main.getByText("$1,250.00").count()) === 1 &&
      (await main.getByText("Changed details").count()) === 1 &&
      (await main.getByText("Sound for the reading").count()) === 0,
  );
  await main.getByRole("checkbox", { name: /Pay Juno Park/ }).click();
  right(
    "one press finishes it as paid",
    (await until(() => row("Pay Juno Park").state === "done", 10)) &&
      (await until(async () => (await main.getByText("Paid", { exact: true }).count()) > 0, 10)),
    row("Pay Juno Park").state,
  );
  await page.goto(`${origin}/bots/tasks`);
  await main.getByText("Lena Ortiz").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  await shot("list-with-payments");
  await page.setViewportSize({ width: 390, height: 844 });
  await snooze("Renew the market permit");
  await toTasks();
  await away.scrollIntoViewIfNeeded();
  await shot("list-snoozed-narrow");
} catch (error) {
  await shot("failed").catch(() => undefined);
  right(`it got to the end: ${String(error).slice(0, 400)}`, false);
} finally {
  database.close();
  await job.stop();
}
job.finish();
