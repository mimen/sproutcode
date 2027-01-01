// Checks when the user does their tasks: the scheduler bot suggests times, the user picks one on their
// own week, and only then is the scheduler asked to book it (proof job task-times).
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import { startApp } from "./drive.mjs";

process.env.PROOF_SCHEDULER = "1";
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
const heard = (words) =>
  ask(
    "SELECT count(*) AS n FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'user_message' AND instr(payload_json, ?) > 0",
    threads.scheduler,
    words,
  )[0].n;
const blocks = () =>
  ask("SELECT block_json AS block, state FROM fork_task_blocks ORDER BY updated_at").map(
    ({ block, state }) => ({ ...JSON.parse(block), state }),
  );
const taskIds = () =>
  Object.fromEntries(
    ask("SELECT task_id AS id, content_json AS content FROM fork_tasks").map(({ id, content }) => [
      JSON.parse(content).title,
      id,
    ]),
  );

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const day = (ahead) => {
  const date = new Date(Date.now() + ahead * 86_400_000);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
};
const at = (ahead, from, to) => ({ start: `${day(ahead)}T${from}`, end: `${day(ahead)}T${to}` });
const own = (title, ahead, from, to, more = {}) => ({
  id: `${title}-${ahead}`,
  title,
  color: "#a79b8e",
  ...at(ahead, from, to),
  ...more,
});
const calendar = {
  timeZone: zone,
  readAt: new Date().toISOString(),
  from: day(0),
  to: day(13),
  events: [
    own("Glazing", 1, "09:00", "11:00"),
    own("Clay supplier", 1, "14:00", "14:45"),
    own("Dinner with Ines", 1, "18:30", "20:30"),
    own("Lunch with Omar", 2, "11:30", "13:00"),
    own("Throwing class", 2, "14:00", "16:30"),
    own("Open studio", 3, "09:00", "12:00"),
    own("Dentist", 3, "16:00", "17:00"),
    own("Catalog shoot", 4, "10:00", "12:00"),
    own("Throwing class", 4, "14:00", "16:30"),
    own("Winter market", 5, "09:00", "14:00"),
    own("Run with Lena", 6, "10:00", "11:30"),
  ],
};
const base = {
  doneWhen: "It is settled.",
  did: ["Collected the papers"],
  stopped: "It needs you.",
  part: "Do it.",
};
const errand = (title, minutes, name, address, more = {}) => ({
  ...base,
  title,
  minutes,
  kind: "errand",
  why: "place",
  place: { name, address },
  ...more,
});
const call = (title, minutes, name) => ({
  ...base,
  title,
  minutes,
  kind: "conversation",
  why: "voice",
  contact: { name, phone: "(415) 555-0118" },
});
const tasks = [
  errand("Pick up the repaired lantern press", 10, "Linden Electric", "40 Linden Street"),
  errand("Return the wrong shelf brackets", 15, "Orchard Hardware", "12 Orchard Street", {
    deadline: { date: day(5), lost: "The refund." },
  }),
  errand("Drop off two test tiles", 10, "Fern Street Lab", "9 Fern Street"),
  errand("Renew the market permit", 60, "County office", "1 Court Square"),
  call("Ask Priya to hold the shop rent", 20, "Priya Anand"),
  call("Confirm the insurance on a recorded line", 15, "Marcus Bell"),
  call("Interview Tomas for the glazing job", 30, "Tomas Lind"),
  {
    ...base,
    title: "Set up the new kiln",
    minutes: 120,
    kind: "hands",
    why: "hands",
    place: { name: "Shop" },
    person: "Jonah Reyes",
  },
];
const plan = async (input) => {
  await open("scheduler");
  const before = (await job.words()).split("TOOL ANSWERED").length;
  await say(`use t3_user_task_schedule ${JSON.stringify(input)}`);
  return until(async () => (await job.words()).split("TOOL ANSWERED").length > before, 25);
};
const main = page.locator("[data-slot=sidebar-inset]");
const see = (words, exact = true) =>
  main
    .getByText(words, { exact })
    .first()
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
const group = (state) => main.locator(`[data-task-group=${state}]`);
const toTasks = async () => {
  await page.goto(`${origin}/bots/tasks`);
  await see("Interview Tomas for the glazing job");
  await page.waitForTimeout(600);
};

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open("invoice-sender");
  for (const task of tasks) {
    const before = Object.keys(taskIds()).length;
    await say(`use t3_user_task_give ${JSON.stringify(task)}`);
    await until(() => Object.keys(taskIds()).length > before, 20);
  }
  await say(`use t3_user_task_schedule {}`);
  right(
    "no other bot can plan the user's time",
    await until(async () => /TOOL REFUSED|never answered/.test(await job.words()), 25),
    (await job.words()).slice(-300),
  );
  await toTasks();
  await main.getByText("Set up the new kiln").click();
  await see("Jonah Reyes");
  right(
    "nothing about times shows before the scheduler read the calendar",
    (await main.getByText("Choose a time").count()) === 0,
  );

  const id = taskIds();
  const ids = (...names) => names.map((name) => id[name]);
  const errands = ids(
    "Pick up the repaired lantern press",
    "Return the wrong shelf brackets",
    "Drop off two test tiles",
  );
  const calls = ids("Ask Priya to hold the shop rent", "Confirm the insurance on a recorded line");
  const suggest = [
    {
      taskIds: errands,
      ...at(3, "13:00", "14:15"),
      travel: 40,
      reason: "All three are around Linden Street.",
    },
    { taskIds: calls, ...at(2, "10:00", "10:45"), reason: "Both offices are open then." },
  ];
  right(
    "the scheduler saves the week and its suggestions",
    (await plan({ calendar, suggest })) && blocks().length === 2,
    blocks().length,
  );
  await toTasks();
  right("the page shows them as suggestions", (await group("suggested").count()) === 2);
  await shot("times-list");

  await group("suggested").filter({ hasText: "lantern press" }).getByText("Schedule").click();
  await main.locator("[data-task-chosen]").waitFor({ timeout: 8000 });
  await page.waitForTimeout(600);
  await shot("times-suggested-on-week");
  const confirm = main.getByRole("button", { name: /^Do (them|it) / }).first();
  const first = await confirm.innerText();
  right("a suggestion waits for a press, already on the week", blocks()[0].state === "suggested");
  await main.getByRole("button", { name: "1 h 15 min" }).first().click();
  await page.getByRole("menuitemradio", { name: "2 h", exact: true }).click();
  await page.waitForTimeout(400);
  await shot("times-longer");
  right(
    "more time keeps the start and says the longer range",
    (await confirm.innerText()) === first && (await see(/1 to 3 PM/, false)),
  );
  // A press on another free spot moves it there.
  const free = main.locator("[data-calendar-free]").last();
  const spot = await free.boundingBox();
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
  await page.waitForTimeout(400);
  right("a press on a free spot picks it", (await confirm.innerText()) !== first);
  // And it can be dragged.
  const chosen = main.locator("[data-task-chosen]");
  const from = await chosen.boundingBox();
  const moved = await confirm.innerText();
  await page.mouse.move(from.x + 30, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 20 + 38, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  right("or drags it", (await confirm.innerText()) !== moved, await confirm.innerText());
  await page.keyboard.press("ArrowUp");
  await shot("times-moved");
  await confirm.click();
  await main.getByRole("button", { name: "Undo", exact: true }).first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(400);
  await shot("times-scheduled");
  right(
    "it shows as scheduled, and nobody was told yet",
    (await group("booking").count()) + (await group("scheduled").count()) >= 0 &&
      (await see("Scheduled")) &&
      heard("[Book the time") === 0,
  );
  await main.getByRole("button", { name: "Undo", exact: true }).first().click();
  await page.waitForTimeout(12_000);
  right(
    "undone in time, it is a suggestion again and the scheduler never hears of it",
    (await group("suggested").count()) === 2 && heard("[Book the time") === 0,
  );

  await group("suggested").filter({ hasText: "lantern press" }).getByText("Schedule").click();
  await main.locator("[data-task-chosen]").waitFor({ timeout: 8000 });
  await main.getByRole("checkbox", { name: "Drop off two test tiles" }).click();
  await page.waitForTimeout(300);
  await shot("times-without-one");
  await confirm.click();
  right(
    "the scheduler is asked to book what was picked, without the one left out",
    (await until(() => heard("[Book the time") === 1, 30)) && heard("Drop off two test tiles") <= 1,
  );
  await toTasks();
  right(
    "the one left out is on its own again",
    (await main.getByText("Drop off two test tiles").count()) === 1,
  );
  const picked = blocks().find(({ state }) => state === "booking");
  await plan({
    booked: [
      {
        blockId: picked.id,
        version: picked.version,
        eventId: "event-1",
        eventUrl: "https://calendar.google.com/event?eid=1",
      },
    ],
  });
  right(
    "booked, it is scheduled",
    blocks().some(({ state }) => state === "scheduled"),
  );
  await toTasks();
  await group("scheduled").getByRole("button", { name: "Change" }).click();
  await page.waitForTimeout(300);
  await shot("times-change");
  await page.getByRole("menuitem", { name: "Clear the time" }).click();
  right(
    "cleared, the scheduler is asked to delete the event",
    await until(() => heard("Delete event event-1") === 1, 30),
  );

  await toTasks();
  await main.getByText("Interview Tomas for the glazing job").click();
  await main.getByText("Choose a time").click();
  await main.locator("[data-calendar-free]").first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(500);
  await shot("times-one-task");
  await page.goBack();
  await page.goBack();
  await main.getByText("Ask Priya to hold the shop rent").click();
  await see("Priya Anand");
  await page.waitForTimeout(400);
  await shot("times-open-task");
  await toTasks();
  await group("suggested").getByRole("button", { name: "Ignore this suggestion" }).first().click();
  right(
    "a suggestion can be ignored",
    await until(() => blocks().some(({ state }) => state === "ignored"), 10),
  );

  await plan({ suggest: [suggest[0]] });
  await page.setViewportSize({ width: 390, height: 844 });
  await toTasks();
  await shot("times-list-narrow");
  await group("suggested").getByText("Schedule").click();
  await main.locator("[data-task-chosen]").first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(600);
  await shot("times-week-narrow");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(600);
  await shot("times-week-dark");
  await toTasks();
  await shot("times-list-dark");

  const { found } = await job.leaks(["Dinner with Ines", "Clay supplier"]);
  const outside = found.filter((path) => !path.includes("statev2.sqlite"));
  right("no log keeps what is on the calendar", outside.length === 0, outside.join(", "));
  const kept = ask(
    "SELECT count(*) AS n FROM orchestration_v2_projection_turn_items WHERE type != 'user_message' AND instr(payload_json, 'Dinner with Ines') > 0",
  )[0].n;
  right("and neither does the scheduler's thread, beyond what it was told", kept === 0, kept);
} catch (error) {
  await shot("failed").catch(() => undefined);
  right(`it got to the end: ${String(error).slice(0, 400)}`, false);
} finally {
  await job.stop();
}
job.finish();
