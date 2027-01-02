// A rule beside what an agent did (proof job rules): it opens, holds its record, and stops at once.
// Every rule, name and pull request here is made up.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import { startApp } from "./drive.mjs";

const drive = await startApp();
const { home, page, right, until, open, words, say, threads } = drive;
const file = NodePath.join(home, "userdata", "statev2.sqlite");
const database = (use, readOnly = true) => {
  const connection = new NodeSqlite.DatabaseSync(file, { readOnly });
  try {
    connection.exec("PRAGMA busy_timeout = 5000");
    return use(connection);
  } finally {
    connection.close();
  }
};
const all = (query) => database((connection) => connection.prepare(query).all());
const uses = () => all("SELECT rule_id, label, message_id FROM fork_rule_uses ORDER BY at");
const PULL = "https://github.com/acme/lantern-shop/pull";
const rules = NodePath.join(home, "bots", "_fleet", "rules.toml");
const write = (wordsOfFirst) =>
  NodeFS.writeFileSync(
    rules,
    `keeper = "bot-doctor"

[[rule]]
id = "r1"
name = "Small repairs"
for = "everyone"
words = "${wordsOfFirst}"
limits = ["Nothing a visitor would notice.", "Every check has passed.", "Never prices, orders or emails."]
since = 2026-12-14
answer = "Yes, just mend those. I only want to hear of what people can see."

[[rule]]
id = "r2"
name = "Lost parcels"
for = ["expense-organizer"]
words = "Refund a parcel the carrier says is lost, up to $20."
limits = ["Once for each order."]
since = 2026-12-20
`,
  );
NodeFS.mkdirSync(NodePath.dirname(rules), { recursive: true });
write("You can mend what is broken in the shop without asking me first.");
const replies = async (ask, parts) => {
  NodeFS.writeFileSync(NodePath.join(home, "reply"), JSON.stringify(parts));
  const ended = () =>
    all("SELECT count(*) AS n FROM orchestration_v2_projection_runs WHERE status = 'completed'")[0]
      .n;
  const before = ended();
  await say(ask);
  if (!(await until(() => ended() > before, 30))) throw new Error(`no answer to: ${ask}`);
  await page.waitForTimeout(900);
};
const chip = (name) => page.locator("button[data-rule]").filter({ hasText: name });
const opened = () => page.locator('[data-slot="popover-popup"], [data-slot="sheet-popup"]').last();
const close = async () => {
  await page.keyboard.press("Escape");
  await opened()
    .waitFor({ state: "hidden", timeout: 5_000 })
    .catch(() => {});
  await page.waitForTimeout(250);
};
const SIZES = [
  [1440, 900],
  [560, 900],
  [375, 667],
];
/** The same view at every size, light and dark. */
const shots = async (name, prepare = async () => {}) => {
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(600);
      await prepare(width);
      await page.waitForTimeout(500);
      await drive.shot(`${name}-${width}-${scheme}`);
      await close();
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);
};

/** Older work, as the record would have it, and the pull requests GitHub says are merged. */
const history = () =>
  database((connection) => {
    const [version] = connection
      .prepare("SELECT version FROM fork_rule_versions WHERE rule_id = 'r1'")
      .all();
    const add = connection.prepare(
      "INSERT INTO fork_rule_uses (rule_id, use_key, thread_id, message_id, passage, at, url, label, version) VALUES ('r1', ?, ?, ?, 'Small repairs', ?, ?, ?, ?)",
    );
    const past = [
      [58, "Spelling on the opening hours", "2026-12-31T16:10:00.000Z"],
      [57, "Broken photo on the red lantern", "2026-12-31T10:42:00.000Z"],
      [55, "Test for the cart total", "2026-12-29T15:05:00.000Z"],
      [54, "Old phone number in the footer", "2026-12-28T09:30:00.000Z"],
    ];
    for (const [number, label, at] of past)
      add.run(
        `${PULL}/${number}`,
        threads["bot-doctor"],
        `message:old-${number}`,
        at,
        `${PULL}/${number}`,
        label,
        version.version,
      );
    const links = [61, 62, ...past.map(([number]) => number)].map((number) => ({
      host: "github.com",
      repository: "acme/lantern-shop",
      number,
      url: `${PULL}/${number}`,
      source: "manual",
      linkedAt: "2026-12-31T10:00:00.000Z",
      snapshot: {
        state: "merged",
        title: `Repair ${number}`,
        headBranch: `repair-${number}`,
        baseBranch: "main",
        isDraft: false,
        updatedAt: null,
        syncedAt: "2026-12-31T10:00:00.000Z",
      },
      stack: null,
    }));
    connection
      .prepare(
        "UPDATE orchestration_v2_projection_threads SET payload_json = json_set(payload_json, '$.pullRequests', json(?)) WHERE thread_id = ?",
      )
      .run(JSON.stringify(links), threads["bot-doctor"]);
  }, false);

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open("expense-organizer");
  await replies("The opening hours page has a broken link. Can you look?", [
    "Looking at the page.",
    { ran: "git log --oneline -5" },
    `The link pointed at last year's page. I fixed it and merged [#61](${PULL}/61). [Small repairs](rule:r1) The opening hours now open from the footer and from the shop page.`,
  ]);
  right("the server keeps what was done", await until(() => uses().length === 1, 10), uses());
  right("and what it was for", uses()[0]?.label === "#61", uses());
  await replies("And has Dana's parcel turned up?", [
    "I'll check the carrier, and mend the tracking link on the way.",
    { ran: "npm test -- tracking" },
    `The tracking link was cut off, so I merged [#62](${PULL}/62). [Small repairs](rule:r1)`,
    { ran: "carrier status L-2041" },
    "The carrier says it is lost. I refunded the $18 and wrote it on the order. [Lost parcels](rule:r2) Dana has the receipt.",
  ]);
  right("one use for each act", await until(() => uses().length === 3, 10), uses());
  history();
  await page.reload();
  await chip("Lost parcels").first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(1200);

  const fold = page.locator('[data-timeline-row-kind="turn-fold"]').last();
  right(
    "the fold names the rule only its hidden replies name",
    (await fold.locator("button[data-rule]").allInnerTexts()).join().trim() === "Small repairs",
    await fold.innerText(),
  );
  const box = await chip("Lost parcels").first().boundingBox();
  const badge = await chip("Lost parcels").first().locator("[data-rule-badge]").boundingBox();
  right("the badge is a small tag", Math.round(badge.height) === 16, [box, badge]);
  const area = await chip("Lost parcels")
    .first()
    .evaluate((button) => {
      const { top, left, width } = button.getBoundingClientRect();
      const hits = (y) =>
        document.elementFromPoint(left + width / 2, y)?.closest("button") === button;
      let [from, to] = [top, top];
      while (hits(from - 1)) from -= 1;
      while (hits(to + 1)) to += 1;
      return to - from;
    });
  right("at least 24 pixels can be pressed", area >= 24, area);
  await shots("1-chat");
  await fold.getByRole("button").first().click();
  await page.waitForTimeout(700);
  right(
    "opened, the fold leaves it to the reply",
    (await fold.locator("button[data-rule]").count()) === 0,
    await fold.innerText(),
  );
  await shots("2-work-open");
  await fold.getByRole("button").first().click();
  await page.waitForTimeout(500);

  const first = () => chip("Small repairs").first();
  await first().hover();
  await page.waitForTimeout(1200);
  await drive.shot("3-hover");
  await page.mouse.move(5, 5);
  await shots("4-open", async () => {
    await first().click();
    await opened().getByText("Recent uses").waitFor({ timeout: 10_000 });
  });
  await first().click();
  await opened().getByText("Recent uses").waitFor({ timeout: 10_000 });
  const text = await opened().innerText();
  right(
    "it shows the words, a limit, and what landed",
    /without asking me first/.test(text) && /Never prices/.test(text) && /Landed/.test(text),
    text,
  );
  await close();
  await shots("5-record", async () => {
    await first().click();
    await opened()
      .getByRole("button", { name: /^All \d/ })
      .click({ timeout: 10_000 });
    await opened().getByText("Old phone number").waitFor({ timeout: 10_000 });
  });

  write("You can mend spelling and broken links in the shop without asking me first.");
  await page.reload();
  await first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(800);
  await first().click();
  await opened().getByText("How it read back then.").waitFor({ timeout: 10_000 });
  right(
    "an old chip shows the words of its day",
    /mend what is broken/.test(await opened().innerText()),
    await opened().innerText(),
  );
  await drive.shot("6-back-then");

  await opened().getByRole("button", { name: "Stop rule" }).click();
  right(
    "Stop holds at once",
    await until(() => all("SELECT 1 FROM fork_rule_stops").length === 1, 10),
    all("SELECT * FROM fork_rule_stops"),
  );
  await opened().getByRole("button", { name: "Undo" }).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await drive.shot("7-stopped");
  await opened().getByRole("button", { name: "Undo" }).click();
  right(
    "Undo takes it back",
    await until(() => all("SELECT 1 FROM fork_rule_stops").length === 0, 10),
    all("SELECT * FROM fork_rule_stops"),
  );
  await opened().getByRole("button", { name: "Stop rule" }).click({ timeout: 10_000 });
  await until(() => all("SELECT 1 FROM fork_rule_stops").length === 1, 10);
  await close();
  await shots("8-stopped-chat");
  right(
    "every chip of it says so",
    (await chip("Small repairs").allInnerTexts()).every((each) => /Stopped/.test(each)),
    await chip("Small repairs").allInnerTexts(),
  );

  await open("plain");
  await replies("What did the shop bots do today?", [
    `Expenses fixed the link in [#61](${PULL}/61). [Small repairs](rule:r1) There is also [a rule nobody wrote](rule:r77).`,
  ]);
  right(
    "told again, it is still one use",
    uses().filter(({ rule_id }) => rule_id === "r1").length === 6,
    uses(),
  );
  right(
    "a rule that is in no file is plain text",
    (await page.locator('button[data-rule="r77"]').count()) === 0 &&
      /a rule nobody wrote/.test(await words()),
    await words(),
  );
  await first().click();
  await opened().getByRole("button", { name: "Repair 61 #61" }).click({ timeout: 10_000 });
  await until(() => page.url().includes(threads["expense-organizer"]), 10);
  await page.waitForTimeout(1500);
  right(
    "a use leads to the reply that named it",
    page.url().includes(threads["expense-organizer"]) &&
      (await page.locator("[data-citation-highlighted=true]").count()) === 1,
    page.url(),
  );
  await drive.shot("9-back-in-thread");
  const told = all(
    "SELECT json_extract(payload_json, '$.text') AS text FROM orchestration_v2_projection_messages WHERE role = 'user'",
  ).filter(({ text }) => /End it in _fleet\/rules.toml/.test(text ?? ""));
  right("the bot that keeps the file is told", told.length === 2, told);

  await open("expense-organizer");
  await say(
    `use t3_bot_status ${JSON.stringify({
      status: "Nothing open",
      updates: [
        { text: "Refunded a lost parcel, $18 [Lost parcels](rule:r2)", kinds: ["Refunds"] },
      ],
    })}`,
  );
  await until(() => all("SELECT 1 FROM fork_items WHERE type = 'update'").length === 1, 30);
  right(
    "a rule named only in an update counts as a use",
    uses().some(({ rule_id, message_id }) => rule_id === "r2" && message_id === null),
    uses(),
  );
  await page.waitForTimeout(1200);
  await page.goto(`${new URL(page.url()).origin}/bots/questions`);
  await page.getByText("Refunded a lost parcel, $18").first().click({ timeout: 15_000 });
  await chip("Lost parcels").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(900);
  right(
    "an update has its words, and the rule beside them",
    !/rule:r2/.test(await words()),
    await words(),
  );
  await drive.shot("10-update");
} catch (error) {
  console.error(error);
  await page.screenshot({ path: NodePath.join(drive.pictures, "failed.png") }).catch(() => {});
  right("it ran to the end", false, String(error).slice(0, 300));
} finally {
  await drive.stop();
}
drive.finish();
