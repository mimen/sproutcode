// The access card, walked the way a person and an agent go through a sign-in (proof job access-card).
// The stand-in agent keeps working on an answer until "next" tells it what to do. All values are made
// up, and the last step looks for them in everything the server and the browser kept.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { startApp } from "./drive.mjs";

const VALUES = {
  mac: "lantern-mac-4417",
  printer: "lantern-printer-6650",
  again: "lantern-again-8124",
  wrong: "lantern-wrong-9032",
  login: "lantern-login-2281",
  code: "730194",
  badCode: "118265",
};
const drive = await startApp();
const { home, page, right, until, open, words, stored, callTool, shot, restart, hash } = drive;
const card = page.locator('form[data-v2-item-type="secret_request"]');
const seen = async (text, seconds = 20) =>
  await until(async () => (await words()).includes(text), seconds);
/** On the card itself: the chat holds the agent's own words for the same things. */
const shows = async (text, seconds = 20) =>
  await until(async () => (await card.allInnerTexts()).at(-1)?.includes(text) === true, seconds);
const press = (name) => card.last().getByRole("button", { name, exact: true }).click();
/** What the agent does once it has the answer, and before its turn ends. */
const next = (...calls) => {
  NodeFS.writeFileSync(
    NodePath.join(home, "next.partial"),
    calls.map((call) => JSON.stringify(call)).join("\n"),
  );
  NodeFS.renameSync(NodePath.join(home, "next.partial"), NodePath.join(home, "next"));
};
const change = (label, reason, look, more = {}) => [
  "request_secret",
  { requestId: "$ID", label, reason, card: look, ...more },
];
const close = (settledAs) => [
  "t3_update_request",
  { requestId: "$ID", revision: "$REV", settledAs },
];
const status = () =>
  stored(
    "SELECT json_extract(payload_json, '$.secretStatus') AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'secret_request' ORDER BY ordinal DESC LIMIT 1",
  );
const cards = () =>
  stored(
    "SELECT count(*) AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'secret_request'",
  );
try {
  NodeFS.writeFileSync(NodePath.join(home, "hold"), "");
  await open("plain");

  // A machine password, saved where the user picks, refused once.
  const mac = ["Studio Mac", "Install the audio driver"];
  await callTool("request_secret", {
    label: mac[0],
    reason: mac[1],
    delivery: "file",
    card: {
      valueLabel: "Password",
      saveIn: ["Agents vault", "Shop vault"],
      busy: "Testing the password",
    },
  });
  right(
    "the button waits until there is something to send",
    await card.getByRole("button", { name: "Continue" }).isDisabled(),
  );
  await card.locator("input").fill(VALUES.wrong);
  await card.getByRole("button", { name: "Save in: Agents vault" }).click();
  await page.getByRole("menuitemradio", { name: "Nowhere, use it once" }).click();
  await press("Continue");
  right(
    "an answered card stays, without its field, and shows what its agent is doing",
    (await shows("Testing the password")) && (await card.locator("input").count()) === 0,
    (await words()).slice(-400),
  );
  await shot("working");
  next(change(...mac, { error: "Studio Mac didn’t accept that password." }));
  right(
    "a refused password asks again on the same card, empty and with the last choice kept",
    (await shows("didn’t accept that password")) &&
      (await card.locator("input").inputValue()) === "" &&
      (await card.innerText()).includes("Nowhere, use it once"),
    (await words()).slice(-400),
  );
  await card.locator("input").fill(VALUES.mac);
  await card.getByRole("button", { name: "Save in: Nowhere, use it once" }).click();
  await page.getByRole("menuitemradio", { name: "Agents vault" }).click();
  await press("Continue");
  await shows("Testing the password");
  next(close("Driver installed"));
  right(
    "the agent reads the value from its file, knows where to save it, and closes the card",
    (await seen(`USED FILE ${hash(VALUES.mac)} | Save in: Agents vault`)) &&
      (await seen("Driver installed")) &&
      status() === "saved" &&
      cards() === 1,
    (await words()).slice(-500),
  );

  // The agent takes a password and ends its turn without a word. Nobody asks for it again.
  const printer = {
    label: "Label printer",
    reason: "Print the paper labels",
    delivery: "file",
    card: { valueLabel: "Password", saveIn: ["Agents vault"] },
  };
  const row = page.locator("[data-access-closed]").filter({ hasText: "Label printer" }).last();
  const leaveUnsaid = async (value) => {
    await card.locator("input").fill(value);
    await press("Continue");
    await shows("The agent is working on it");
    next();
    return await until(
      async () => (await row.allInnerTexts()).join().includes("Sent, not confirmed"),
      40,
    );
  };
  const waitingInbox = async () => (await words()).includes("Password for Label printer");
  const newest = (field) =>
    stored(
      `SELECT ${field} AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'secret_request' ORDER BY ordinal DESC LIMIT 1`,
    );
  await callTool("request_secret", printer);
  const asked = await until(waitingInbox, 10);
  right(
    "a value nobody confirmed becomes one row that says so, and leaves the open requests",
    asked &&
      (await leaveUnsaid(VALUES.printer)) &&
      (await card.count()) === 0 &&
      (await until(async () => !(await waitingInbox()), 10)),
    (await words()).slice(-500),
  );
  await shot("not-confirmed");
  await callTool("t3_update_request", {
    requestId: newest("turn_item_id"),
    revision: newest("json_extract(payload_json, '$.forkRevision')"),
    settledAs: "Labels printed",
  });
  right(
    "the agent can still say how it went",
    (await until(async () => (await row.innerText()).includes("Labels printed"), 20)) &&
      status() === "saved" &&
      (await row.getByRole("button", { name: "Try again" }).count()) === 0,
    (await words()).slice(-500),
  );
  await callTool("request_secret", printer);
  const second = await leaveUnsaid(VALUES.printer);
  await row.getByRole("button", { name: "Try again" }).click();
  const back = await until(async () => (await card.locator("input").count()) === 1, 10);
  await shot("trying-again");
  await card.locator("input").fill(VALUES.again);
  await press("Continue");
  await shows("The agent is working on it");
  next(close("Labels printed twice"));
  right(
    "Try again opens the same card, and its new value reaches the agent",
    second &&
      back &&
      (await seen(`USED FILE ${hash(VALUES.again)}`)) &&
      (await seen("Labels printed twice")) &&
      cards() === 3,
    (await words()).slice(-500),
  );

  // A login the user adds in 1Password. Two items match.
  const portal = ["Pier 17 venue portal", "portal.pier17.example"];
  await callTool("request_secret", {
    label: portal[0],
    reason: portal[1],
    card: {
      enter: "none",
      button: "Add in 1Password",
      opens: true,
      busy: "Looking in 1Password",
      vault: true,
    },
  });
  await press("It’s in 1Password");
  right("the card shows that it is looking", await shows("Looking in 1Password"), await words());
  next(
    change(...portal, {
      enter: "none",
      rows: [{ label: "Use", options: ["Pier 17 portal, added today", "Pier 17 (old)"] }],
      button: "Use this one",
    }),
  );
  await card.getByRole("button", { name: /^Use: Pier 17 portal/ }).click();
  await page.getByRole("menuitemradio", { name: "Pier 17 (old)" }).click();
  await press("Use this one");
  await shows("The agent is working on it");
  next(close("Signed in"));
  right(
    "with two matches the user picks one, and the agent hears which",
    (await seen("PRESSED | Use: Pier 17 (old)")) && status() === "saved" && cards() === 4,
    (await words()).slice(-500),
  );

  // An unlock whose prompt runs out while nobody looks.
  const bank = ["Bank logins", "Match December’s card charges"];
  const unlock = {
    enter: "none",
    icon: "1password",
    button: "Unlock with Touch ID",
    busy: "Waiting for Touch ID",
  };
  await callTool("request_secret", { label: bank[0], reason: bank[1], card: unlock });
  await press("Unlock with Touch ID");
  await shows("Waiting for Touch ID");
  next(
    change(...bank, {
      waiting: "Waiting for Touch ID",
      expiresIn: 5,
    }),
  );
  right(
    "a prompt that ran out says so and can be asked for again",
    (await shows("Ask again")) && (await words()).includes("Time ran out."),
    (await words()).slice(-400),
  );
  await press("Ask again");
  await shows("The agent is working on it");
  next(close("Unlocked"));
  right("asked again, it goes through", await seen("Unlocked"), (await words()).slice(-400));

  // One sign-in: password, code (wrong, then right), then a number to tap.
  const google = ["Google", "boxoffice@afterhours.example"];
  await callTool("request_secret", {
    label: google[0],
    reason: google[1],
    delivery: "file",
    card: { valueLabel: "Password" },
  });
  const before = cards();
  await card.locator("input").fill(VALUES.login);
  await press("Continue");
  await shows("The agent is working on it");
  const code = (extra) =>
    change(
      ...google,
      {
        enter: "code",
        show: { label: "Code sent to the phone ending in 42" },
        expiresIn: 240,
        ...extra,
      },
      { delivery: "file" },
    );
  next(code());
  await shows("Code sent to the phone");
  right(
    "something that runs out can't be snoozed",
    (await card.getByRole("button", { name: "Snooze" }).count()) === 0,
  );
  await card.locator("input").pressSequentially(VALUES.badCode);
  right("the last digit sends the code", await shows("The agent is working on it"), await words());
  next(change(...google, { error: "Google didn’t accept that code." }));
  await shows("didn’t accept that code");
  right(
    "a wrong code clears the boxes, and the card still says where it was sent",
    (await card.locator("input").inputValue()) === "" &&
      /Code sent to the phone ending in 42[^]*left/.test(await card.innerText()),
    await card.locator("input").inputValue(),
  );
  await card.locator("input").pressSequentially(VALUES.code);
  await until(async () => !(await words()).includes("didn’t accept that code"), 10);
  next(
    change(...google, {
      show: { label: "Tap this number in Gmail on your iPhone", number: "58" },
      waiting: "Waiting for your phone",
    }),
  );
  right(
    "password, codes and phone prompt were one card",
    (await shows("Ask again", 60)) && cards() === before,
    (await words()).slice(-500),
  );

  // The agent left that one without a result. The server restarts while it is at work again.
  await press("Ask again");
  await shows("The agent is working on it");
  await restart();
  await open("plain");
  // The server picks the cut turn up again, and this time it ends without a word about the card.
  await shows("The agent is working on it");
  next();
  right(
    "a restart in the middle leaves a card that can be used",
    await shows("Ask again", 40),
    (await words()).slice(-500),
  );
  await shot("after-restart");
  NodeFS.rmSync(NodePath.join(home, "hold"));
  await card.getByRole("button", { name: "Snooze" }).click();
  await page
    .getByRole("menuitem", { name: /Tomorrow/ })
    .first()
    .click();
  right(
    "it can be snoozed and woken where it stands",
    (await until(
      async () => (await card.getByRole("button", { name: "Wake" }).count()) === 1,
      10,
    )) && status() === "pending",
    (await words()).slice(-300),
  );
  await card.getByRole("button", { name: "Wake" }).click();
  await until(async () => (await card.getByRole("button", { name: "Snooze" }).count()) === 1, 10);
  await press("Decline");
  right(
    "a decline closes it and tells the agent",
    (await seen("WENT ON WITHOUT IT")) && status() === "declined",
    (await words()).slice(-400),
  );
  right(
    "the messages that carry the answers stay behind their cards",
    !/secret-ref:|\[Secret saved · |\[Access pressed · /.test(await words()),
    /.{0,200}(?:secret-ref:|\[Secret saved · |\[Access pressed · ).{0,90}/s.exec(
      await words(),
    )?.[0],
  );

  // In the Inbox the page has the title, and the card is the same one.
  await callTool("request_secret", {
    label: mac[0],
    reason: mac[1],
    delivery: "file",
    card: { valueLabel: "Password", saveIn: ["Agents vault"] },
  });
  await page.getByText("Inbox", { exact: true }).filter({ visible: true }).first().click();
  await page.getByText("Password for Studio Mac").first().click();
  await until(async () => (await card.count()) === 1, 10);
  await shot("inbox");
  right(
    "the Inbox lists it by what it asks for and shows the card",
    (await card.getByRole("button", { name: "Continue" }).count()) === 1,
    (await words()).slice(-500),
  );

  const { found, kept } = await drive.leaks(Object.values(VALUES));
  const own = found.filter((path) => /secrets\/files\/[^/]+$/.test(path));
  right(
    "no value is in the database, a log, a transcript or the browser's storage",
    own.length > 0 && own.length === found.length && !kept,
    found,
  );
} finally {
  await drive.stop();
}
drive.finish();
