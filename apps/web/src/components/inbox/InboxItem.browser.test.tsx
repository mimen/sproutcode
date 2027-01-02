import { WS_METHODS } from "@t3tools/contracts/rpc";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/components/ChatView";
import "~/index.css";
import { refreshForkInbox } from "~/state/forkInbox";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { isInboxSettling } from "./inboxClicks";
import { inboxSession } from "./inboxSession";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- The socket is the only fake layer under the real app.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

const KEY = "fork:inbox:ship:0";
const AT = "2027-01-01T10:00:00.000Z";
const threadId = ThreadId.make("tickets");
const option = (label: string) => ({ label, description: `${label}, as it stands` });
const item = {
  id: "item:ship",
  threadId,
  runId: null,
  nodeId: "node:ship",
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "waiting",
  title: null,
  startedAt: DateTime.makeUnsafe(AT),
  completedAt: null,
  updatedAt: DateTime.makeUnsafe(AT),
  type: "user_input_request",
  requestId: KEY,
  responseMode: "message",
  questions: [
    {
      id: "decision-1",
      forkRevision: 1,
      header: "Ship it",
      question: "Ship the refund fee?",
      forkContext: "A refund now lists the card fee.",
      options: ["Ship today", "Ship on Monday", "Not yet"].map(option),
      forkFacts: {
        pullRequest: {
          repository: "larkspur/shop",
          number: 212,
          ships: ["Ship today", "Ship on Monday"],
        },
        words: ["Not yet"],
      },
    },
  ],
};
/** What was sent before, also by the test before this one, uses up clicks for a moment. */
const settled = () => expect.poll(() => isInboxSettling(window)).toBe(false);
const answers = () =>
  dispatchedCommands().flatMap((command) =>
    command.type === "runtime-request.respond" ? [command.answers] : [],
  );

it.each(["button", "answer"])("accepts one date of a series once, by its %s", async (by) => {
  // The session remembers what was answered.
  const key = `fork:inbox:invite-${by}:0`;
  const event = (title: string, start: string, end: string) => ({ title, start, end });
  const invite = {
    ...item,
    id: "item:invite",
    requestId: key,
    questions: [
      {
        id: "decision-2",
        forkRevision: 3,
        header: "Invite",
        question: "Will you walk through the hall?",
        options: ["Accept all", "Accept Jan 5", "Decline"].map(option),
        forkFacts: { accepts: ["Accept all", "Accept Jan 5"] },
        forkInvite: {
          id: "evt-walk",
          by: "Priya Nair",
          series: "evt-series",
          repeats: "Every Monday",
          timeZone: "America/Los_Angeles",
          readAt: AT,
          from: "2099-01-05",
          to: "2099-01-05",
          event: event("Hall walkthrough", "2099-01-05T14:00", "2099-01-05T15:00"),
          others: [event("Staff review", "2099-01-05T14:30", "2099-01-05T15:30")],
        },
      },
    ],
  };
  const row = { threadId, botId: "scheduler", type: "question", category: "date", createdAt: AT };
  using _list = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({
      rows: [{ ...row, key, title: "Accept the walkthrough" }],
      updates: [],
      more: 0,
    }),
  );
  using _item = answerRpc(WS_METHODS.forkInboxItem, () =>
    Effect.succeed({ item: invite, responseCapability: "message", talks: true }),
  );
  using _environment = installFakeEnvironment([threadWithHistory("tickets", 1)], {
    acceptCommands: true,
  });
  await page.viewport(1280, 900);
  await using _app = await openApp("/bots/questions");
  await refreshForkInbox(ENVIRONMENT_ID);
  await settled();
  await userEvent.click(page.getByText("Accept the walkthrough").first());

  const accept = page
    .getByRole("region", { name: "Invite" })
    .getByRole("button", { name: "Accept Jan 5" });
  await expect.element(accept).toBeEnabled();
  await expect.element(page.getByText("At the same time as Staff review")).toBeVisible();
  await expect
    .element(page.getByText("Every date, or only this one. Priya sees your yes."))
    .toBeVisible();

  // A click right after something opened does not count yet.
  await expect.poll(() => isInboxSettling(window)).toBe(false);
  const box = page.getByTestId("composer-editor");
  await userEvent.click(box);
  await expect.element(box).toHaveFocus();
  await userEvent.keyboard("yes");
  await expect.element(accept).toBeDisabled();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");

  if (by === "button") {
    // What was picked before does not go out as well.
    await userEvent.click(page.getByRole("button", { name: /^Decline/ }));
    await userEvent.click(accept);
  } else {
    await userEvent.click(page.getByRole("button", { name: /^Accept Jan 5/ }).last());
    await userEvent.click(box);
    await userEvent.keyboard("I may be late");
    await expect.element(accept).toBeDisabled();
    await userEvent.click(page.getByRole("button", { name: "Send reply" }));
  }
  inboxSession.flush();
  const talks = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "message.dispatch" ? [command.forkInboxTalk] : [],
    );
  await expect.poll(talks).toMatchObject([
    {
      pick: "Accept Jan 5",
      revision: 3,
      text: by === "button" ? "Accept Jan 5" : "Accept Jan 5\n\nI may be late",
    },
  ]);
  expect(answers()).toEqual([]);
});

it("shows what an answer to a clash would move, and sends nothing until it is sent", async () => {
  const key = "fork:inbox:clash:0";
  const event = (title: string, start: string, end: string) => ({ title, start, end });
  const clash = {
    ...item,
    id: "item:clash",
    requestId: key,
    questions: [
      {
        id: "decision-1",
        forkRevision: 1,
        header: "Clash",
        question: "Which one should move?",
        options: ["Move the call", "Keep both"].map(option),
        forkFacts: { reports: true },
        forkClash: {
          timeZone: "America/Los_Angeles",
          readAt: AT,
          days: ["2099-01-05", "2099-01-06"],
          events: [
            event("Staff review", "2099-01-05T15:00", "2099-01-05T16:00"),
            event("Printer call", "2099-01-05T15:00", "2099-01-05T15:30"),
            event("Deliveries", "2099-01-06T10:00", "2099-01-06T11:00"),
          ],
          moves: [
            {
              option: "Move the call",
              id: "evt-call",
              event: 1,
              to: { start: "2099-01-06T10:30", end: "2099-01-06T11:00" },
            },
          ],
        },
      },
    ],
  };
  const row = { threadId, botId: "scheduler", type: "question", category: "date", createdAt: AT };
  using _list = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({
      rows: [{ ...row, key, title: "Two meetings clash" }],
      updates: [],
      more: 0,
    }),
  );
  using _item = answerRpc(WS_METHODS.forkInboxItem, () =>
    Effect.succeed({ item: clash, responseCapability: "message", talks: true }),
  );
  using _environment = installFakeEnvironment([threadWithHistory("tickets", 1)], {
    acceptCommands: true,
  });
  await page.viewport(1280, 900);
  await using _app = await openApp("/bots/questions");
  await refreshForkInbox(ENVIRONMENT_ID);
  await settled();
  await userEvent.click(page.getByText("Two meetings clash").first());
  await expect.element(page.getByText("At the same time, 3 to 3:30 PM")).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: /^Move the call/ }));
  await expect.element(page.getByText(/^Printer call moves to Tuesday, January 6/)).toBeVisible();
  await expect.element(page.getByText("At the same time as Deliveries")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /^Keep both/ }));
  await expect.element(page.getByText("Everything stays where it is")).toBeVisible();
  expect(answers()).toEqual([]);

  await userEvent.click(page.getByRole("button", { name: "Send reply" }));
  inboxSession.flush();
  // It goes to the bot and stays open until the bot says what came of it.
  const talks = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "message.dispatch" ? [command.forkInboxTalk] : [],
    );
  await expect.poll(talks).toMatchObject([{ pick: "Keep both", text: "Keep both", revision: 1 }]);
  expect(answers()).toEqual([]);
});

it("ships by its own button, and never with words still in the box", async () => {
  using _list = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({
      rows: [
        {
          key: KEY,
          threadId,
          botId: "ticketing",
          type: "question",
          title: "Ship the refund fee",
          category: "code",
          createdAt: AT,
        },
      ],
      updates: [],
      more: 0,
    }),
  );
  using _item = answerRpc(WS_METHODS.forkInboxItem, () =>
    Effect.succeed({ item, responseCapability: "message", talks: true }),
  );
  using _environment = installFakeEnvironment([threadWithHistory("tickets", 1)], {
    acceptCommands: true,
  });
  await page.viewport(1280, 800);
  await using _app = await openApp("/bots/questions");
  await refreshForkInbox(ENVIRONMENT_ID);
  await settled();
  await userEvent.click(page.getByText("Ship the refund fee").first());

  const ship = page.getByRole("button", { name: "Ship today", exact: true });
  await expect.element(ship).toBeEnabled();
  // The ways to ship are on the button alone. What is left to pick approves nothing.
  await expect.element(page.getByRole("button", { name: /^Not yet/ })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: /^Ship on Monday/ }))
    .not.toBeInTheDocument();

  const box = page.getByTestId("composer-editor");
  await userEvent.click(box);
  await userEvent.keyboard("Only after the sale");
  await expect.element(ship).toBeDisabled();
  await expect.element(page.getByRole("button", { name: "Other ways" })).toBeDisabled();
  await expect.element(page.getByText("Send or clear your message first")).toBeVisible();

  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");

  // An answer that says little by itself waits for words, and the cursor goes to them.
  const send = page.getByRole("button", { name: "Send reply" });
  await userEvent.click(page.getByRole("button", { name: /^Not yet/ }));
  await expect.element(page.getByRole("button", { name: "Clear Not yet" })).toBeVisible();
  await expect.element(send).toBeDisabled();
  await expect.element(box).toHaveFocus();
  await userEvent.keyboard("After the sale");
  await expect.element(send).toBeEnabled();
  await userEvent.keyboard("{Escape}{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
  await expect.element(page.getByRole("button", { name: "Clear Not yet" })).not.toBeInTheDocument();

  await userEvent.click(page.getByRole("button", { name: "Other ways" }));
  await userEvent.click(page.getByRole("menuitem", { name: /^Ship on Monday/ }));
  inboxSession.flush();
  await expect.poll(answers).toEqual([{ "decision-1": "Ship on Monday" }]);
});
