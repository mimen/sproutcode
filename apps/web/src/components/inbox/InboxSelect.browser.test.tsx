import type { OrchestrationV2Command } from "@t3tools/contracts/orchestrationV2";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/components/inbox/InboxPage";
import "~/index.css";
import { inboxSession } from "~/components/inbox/inboxSession";
import {
  answerRpc,
  dispatchedCommands,
  installFakeEnvironment,
  rejectPendingCommand,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";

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

const TITLES = [
  "Pick the paper",
  "Open preorders",
  "Book a second shift",
  "Name the spring show",
] as const;
const keyOf = (title: (typeof TITLES)[number]) => `fork:inbox:${TITLES.indexOf(title)}`;
const button = (name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name });
const row = (title: string) => button(new RegExp(`^${title}`));
const box = (title: string) => page.getByRole("checkbox", { name: `Select ${title}` });
const targets = (type: OrchestrationV2Command["type"]) =>
  dispatchedCommands().flatMap((command) =>
    command.type === type && "requestId" in command ? [String(command.requestId)] : [],
  );

it("does one thing to several items, with one Undo and what failed still selected", async () => {
  await page.viewport(1440, 900);
  const closed = new Set<string>();
  const rows = [...TITLES, "Gallery login"].map((title, index) => {
    const question = index < TITLES.length;
    return {
      key: question ? `fork:inbox:${index}` : "turn-item:secret-request:login",
      // A command waits for the one before it in its thread, and one of these is held.
      threadId: title === "Open preorders" ? "press" : "studio",
      // A third one of the same bot would be folded away.
      botId: `bot-${index}`,
      type: question ? "question" : "secret",
      version: "1",
      title,
      category: question ? "decision" : "access",
      createdAt: `2027-01-01T12:0${index}:00.000Z`,
    };
  });
  using _list = answerRpc(WS_METHODS.forkInboxList, () => {
    const asleep = new Map<string, string | null>();
    for (const command of dispatchedCommands())
      if (command.type === "thread.user-input.snooze")
        asleep.set(command.requestId, command.snoozedUntil);
    return Effect.succeed({
      rows: rows
        .filter(({ key }) => !closed.has(key))
        .map((one) => {
          const until = asleep.get(one.key);
          return until ? { ...one, snoozedUntil: until } : one;
        }),
      updates: [],
      more: 0,
    });
  });
  const readItem = ({ key }: { readonly key: string }) => {
    const one = rows.find((candidate) => candidate.key === key)!;
    return Effect.succeed(
      one.type === "secret"
        ? { item: null }
        : {
            item: {
              id: `item:${key}`,
              type: "user_input_request",
              threadId: one.threadId,
              requestId: key,
              status: "waiting",
              ordinal: 1,
              responseMode: "message",
              questions: [
                {
                  id: "decision-1",
                  header: "Studio",
                  question: one.title,
                  options: [{ label: "Yes", description: "Go on." }],
                  forkContext: "The studio needs to know.",
                  forkRevision: 1,
                },
              ],
            },
            responseCapability: "message",
            talks: true,
          },
    );
  };
  using _item = answerRpc(WS_METHODS.forkInboxItem, readItem);
  using _environment = installFakeEnvironment(
    ["studio", "press"].map((id) => ({ ...threadWithHistory(id, 1), title: id })),
    {
      acceptCommands: true,
      holdCommand: (command) =>
        command.type === "thread.user-input.dismiss" &&
        command.requestId === keyOf("Open preorders"),
    },
  );
  await using _app = await openApp("/bots/questions");
  await expect.element(row("Open preorders")).toBeVisible();

  // Ticking opens nothing, and a range takes what is between.
  const opened = () => document.querySelector("[data-inbox-line][aria-current]")?.textContent;
  await expect.poll(opened).toContain("Pick the paper");
  await userEvent.hover(row("Open preorders"));
  await box("Open preorders").click();
  await row("Name the spring show").click({ modifiers: ["Shift"] });
  await expect.element(page.getByText("3 selected")).toBeVisible();
  expect(opened()).toContain("Pick the paper");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByText("3 selected")).not.toBeInTheDocument();

  // The secure card stays selected, and the button says that it is left out.
  await row("Pick the paper").click({ modifiers: ["ControlOrMeta"] });
  await button("Select all").click();
  await expect.element(page.getByText("5 selected")).toBeVisible();
  await button("Dismiss (4)").click();
  await expect.element(page.getByText("Dismissed 4")).toBeVisible();
  await expect.element(row("Pick the paper")).not.toBeInTheDocument();
  await expect.element(page.getByText("1 selected")).toBeVisible();
  await button(/^Undo/).click();
  await expect.element(row("Pick the paper")).toBeVisible();
  expect(targets("thread.user-input.dismiss")).toEqual([]);
  await userEvent.keyboard("{Escape}");

  // The server turns one of two down, and that one is back with its tick.
  await row("Open preorders").click({ modifiers: ["ControlOrMeta"] });
  await row("Book a second shift").click({ modifiers: ["ControlOrMeta"] });
  closed.add(keyOf("Book a second shift"));
  await button("Dismiss").click();
  // As leaving the page does, without the wait for its Undo.
  inboxSession.flush();
  await expect
    .poll(() => targets("thread.user-input.dismiss").toSorted())
    .toEqual([keyOf("Open preorders"), keyOf("Book a second shift")]);
  await rejectPendingCommand("This question changed.");
  await expect.element(page.getByText("1 did not go through. Try again.")).toBeVisible();
  await expect.element(box("Open preorders")).toBeChecked();
  // Without the pointer on it, too.
  await userEvent.unhover(row("Open preorders"));
  expect(getComputedStyle(box("Open preorders").element().parentElement!).opacity).toBe("1");
  await expect.element(row("Book a second shift")).not.toBeInTheDocument();

  // Put off without an end, it says so where it waits.
  const bar = page.getByRole("toolbar", { name: "Selected requests" });
  await bar.getByRole("button", { name: "Snooze" }).click();
  await page.getByRole("menuitem", { name: "Indefinitely" }).click();
  inboxSession.flush();
  await expect
    .poll(() => dispatchedCommands().at(-1))
    .toMatchObject({
      type: "thread.user-input.snooze",
      requestId: keyOf("Open preorders"),
      snoozedUntil: INDEFINITE_SNOOZE_UNTIL,
    });
  await button("More").click();
  await button(/^Snoozed/).click();
  await expect
    .element(page.getByTestId("inbox-foot").getByText("Until you bring it back"))
    .toBeVisible();
});
