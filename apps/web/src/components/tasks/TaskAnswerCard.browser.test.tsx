import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkTask, ForkTaskActInput } from "@t3tools/contracts/forkTasks";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/components/ChatView";
import "~/index.css";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  ENVIRONMENT_ID,
  answerRpc,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { render } from "../../../test/render";
import { TaskAnswerCard } from "./TaskAnswerCard";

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

const task = {
  id: "declarations",
  threadId: ThreadId.make("scout"),
  botId: "bill-watcher",
  kind: "computer",
  title: "Export the declarations page",
  state: "ready",
  version: 3,
  minutes: 5,
  did: [],
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
  outcomes: [
    {
      label: "Done, PDF attached",
      description: "It shows the limits.",
      fields: [
        { id: "miles", label: "Miles a year", kind: "number" },
        { id: "renting", label: "Still renting it out", kind: "choice", options: ["Yes", "No"] },
      ],
    },
    { label: "I've switched insurers", fields: [{ id: "who", label: "To whom", kind: "text" }] },
  ],
} as unknown as ForkTask;

const option = (name: RegExp) => page.getByRole("button", { name });
const send = page.getByRole("button", { name: "Send reply" });

/** The card of a task on a machine that takes what is sent, apart from the app around it. */
async function openCard(given: ForkTask) {
  const acts: ForkTaskActInput[] = [];
  const act = answerRpc(WS_METHODS.forkTaskAct, (input) => {
    acts.push(input as ForkTaskActInput);
    return Effect.succeed({ ...given, state: "done", version: given.version + 1 });
  });
  const list = answerRpc(WS_METHODS.subscribeForkTasks, () =>
    Stream.concat(Stream.make({ open: [given], recent: [] }), Stream.never),
  );
  const environment = installFakeEnvironment([threadWithHistory("scout", 1)], {
    acceptCommands: true,
  });
  await page.viewport(1000, 900);
  const app = await openApp(`/${ENVIRONMENT_ID}/scout`);
  await expect.element(page.getByText("Answer 0 for scout.")).toBeVisible();
  const ended = vi.fn();
  const bots = { of: () => null, name: () => "Bill Watcher" };
  // Over the app, whose own composer would take the clicks.
  const container = document.createElement("div");
  container.className = "fixed inset-x-0 bottom-0 z-50 bg-background p-8";
  const card = await render(
    <RegistryContext value={appAtomRegistry}>
      <TaskAnswerCard
        task={{ ...given, environmentId: EnvironmentId.make(ENVIRONMENT_ID) }}
        bots={bots}
        onEnded={ended}
      />
    </RegistryContext>,
    { container },
  );
  return {
    acts,
    ended,
    /** The app has a composer of its own. */
    editor: card.getByTestId("composer-editor"),
    [Symbol.asyncDispose]: async () => {
      await card[Symbol.asyncDispose]();
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
      list[Symbol.dispose]();
      act[Symbol.dispose]();
    },
  };
}

// First, as the app keeps the list it was first sent.
it("is read beside its list, and its page takes the answer", async () => {
  const acts: ForkTaskActInput[] = [];
  const content = { part: "Download it.", doneWhen: "You have it.", stopped: "It needs you." };
  const given = {
    ...task,
    ...content,
    id: "listed",
    did: ["Found the policy"],
  } as never as ForkTask;
  using _act = answerRpc(WS_METHODS.forkTaskAct, (input) => {
    acts.push(input as ForkTaskActInput);
    return Effect.succeed({ ...given, state: "done", version: 4 });
  });
  using _list = answerRpc(WS_METHODS.subscribeForkTasks, () =>
    Stream.concat(Stream.make({ open: [given], recent: [] }), Stream.never),
  );
  using _environment = installFakeEnvironment([threadWithHistory("scout", 1)], {
    acceptCommands: true,
  });
  await page.viewport(1440, 900);
  const at = `/bots/tasks?task=${encodeURIComponent(`${ENVIRONMENT_ID}\n${given.id}`)}`;
  await using _app = await openApp(at);
  await expect.element(page.getByText("Download it.")).toBeVisible();
  await expect.element(page.getByText("Found the policy")).not.toBeInTheDocument();
  await userEvent.click(option(/^I've switched/));
  await userEvent.fill(page.getByLabelText("To whom"), "Harbour Mutual");
  // Words go with what is picked, whichever came first.
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("Since May");
  await expect.element(option(/^I've switched/)).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(send);
  await vi.waitFor(() => expect(acts).toHaveLength(1));
  expect(acts[0]!.action).toEqual({
    type: "done",
    outcome: "I've switched insurers",
    fields: { who: "Harbour Mutual" },
    note: "Since May",
  });
  await expect.element(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
});

it("answers a task as a question, with what goes with the picked outcome", async () => {
  await using opened = await openCard(task);
  const { acts, ended, editor } = opened;
  await expect.element(page.getByText("How did it go?").first()).toBeVisible();
  // The page scrolls, and nothing inside the card does.
  const areas = Array.from(document.querySelectorAll<HTMLElement>("[data-inbox-question] *"));
  expect(
    areas.filter((one) => ["auto", "scroll"].includes(getComputedStyle(one).overflowY)),
  ).toEqual([]);
  await expect.element(page.getByRole("group", { name: "How did it go?" })).toBeVisible();
  for (const name of [/^Done, PDF/, /^I've switched/, /^Bill Watcher should/, /^I won’t do it/])
    await expect.element(option(name)).toHaveAttribute("aria-pressed", "false");
  await expect.element(page.getByLabelText("Miles a year")).not.toBeInTheDocument();
  await expect.element(send).toBeDisabled();

  // Words alone go to the bot.
  await userEvent.click(editor);
  await userEvent.keyboard("See page two");
  await expect.element(page.getByText("Goes to Bill Watcher. The task stays open.")).toBeVisible();
  await expect.element(send).toBeEnabled();

  // Each outcome keeps what was filled in under it.
  await userEvent.click(option(/^I've switched/));
  await userEvent.fill(page.getByLabelText("To whom"), "Harbour Mutual");
  await userEvent.click(option(/^Done, PDF/));
  await expect.element(page.getByLabelText("To whom")).not.toBeInTheDocument();
  await userEvent.click(page.getByLabelText("Miles a year"));
  // A number in a field is not the key of an option.
  await userEvent.keyboard("12000");
  await expect.element(option(/^Done, PDF/)).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(page.getByRole("button", { name: "No", exact: true }));
  await expect.element(page.getByText(/Your words go out with Done, PDF attached/)).toBeVisible();

  await userEvent.click(send);
  await vi.waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  expect(acts).toEqual([
    {
      taskId: "declarations",
      version: 3,
      action: {
        type: "done",
        outcome: "Done, PDF attached",
        fields: { miles: "12000", renting: "No" },
        note: "See page two",
      },
    },
  ]);
  // An undo finds it all as it was.
  await expect.element(page.getByLabelText("Miles a year")).toHaveValue("12000");
});

it("takes a number key for every option, also the two that are always there", async () => {
  await using opened = await openCard({ ...task, id: "keys" as never });
  await userEvent.click(opened.editor);
  await userEvent.keyboard("{Alt>}3{/Alt}");
  await expect.element(option(/^Bill Watcher should/)).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{Alt>}4{/Alt}");
  await expect.element(option(/^I won’t do it/)).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(opened.acts.map(({ action }) => action)).toEqual([{ type: "drop" }]),
  );
});

it("asks what an older task asked under its one outcome", async () => {
  const { outcomes: _, ...rest } = task;
  const old = { ...rest, id: "old", questions: ["When does it arrive?"] } as unknown as ForkTask;
  await using opened = await openCard(old);
  await userEvent.click(option(/^Done/));
  await userEvent.fill(page.getByLabelText("When does it arrive?"), "Monday");
  await userEvent.click(send);
  await vi.waitFor(() =>
    expect(opened.acts.map(({ action }) => action)).toEqual([
      { type: "done", fields: { "question-0": "Monday" } },
    ]),
  );
});
