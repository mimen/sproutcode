import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ForkCommaDraftActInput } from "@t3tools/contracts/forkCommaDrafts";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/components/ChatView";
import "~/index.css";
import { isInboxSettling } from "~/components/inbox/inboxClicks";
import { inboxSession } from "~/components/inbox/inboxSession";
import { refreshForkInbox } from "~/state/forkInbox";
import {
  ENVIRONMENT_ID,
  answerRpc,
  dispatchedCommands,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { shownScene, type SceneRequest } from "./forkShown.testkit";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- The socket is the only fake layer under the real app.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const HALL = { topic: "Hall", from: "Spring show", title: "Sign the hall" };
const INVOICE = { topic: "Invoice", from: "January books", title: "Pay the invoice" };
const ERIN = {
  topic: "Erin Vale",
  from: "Band travel",
  title: "Email Erin Vale",
  draft: { subject: "Saturday", text: "The van leaves at 10." },
};

const openRequest = (topic: string) =>
  page.getByRole("heading", { name: new RegExp(`^(Email )?${topic}$`) });
const editor = page.getByTestId("composer-editor");
const send = page.getByRole("button", { name: /^(?:Submit message|Send: )/ });
const line = (title: string) => page.getByRole("button", { name: new RegExp(`\\. ${title}`) });
const settled = () => expect.poll(() => isInboxSettling(window)).toBe(false);
const from = () =>
  Array.from(document.querySelectorAll("[data-fork-shown-from]"), (node) => node.textContent);
/** What reached a thread's agent, or could start its work. */
const sent = () =>
  dispatchedCommands().filter(
    ({ type }) => type === "runtime-request.respond" || type === "message.dispatch",
  );

async function openShown(name: string, asked: readonly SceneRequest[]) {
  await page.viewport(1440, 900);
  const scene = shownScene(name, asked);
  const environment = scene.install();
  const app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  await refreshForkInbox(ENVIRONMENT_ID);
  await expect.element(openRequest(asked[0]!.topic), { timeout: 5_000 }).toBeVisible();
  await settled();
  return {
    ...scene,
    owner: scene.threadIds.get(asked[0]!.from)!,
    [Symbol.asyncDispose]: async () => {
      while (inboxSession.undoLatest());
      await settled();
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}

it("answers another thread's request from here, and keeps one line of it", async () => {
  const name = "shown-answer";
  await using scene = await openShown(name, [HALL, INVOICE]);
  // On the composer, and on each line in the chat.
  expect(from().toSorted()).toEqual(["fromJanuary books", "fromSpring show", "fromSpring show"]);
  await expect.element(page.getByText("1/2")).toBeVisible();
  await expect.element(page.getByText("Reply to Spring show")).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: /^Yes/ }));
  await userEvent.click(send);
  // The next one comes up, and the answer is a line here before the server has it.
  await expect.element(openRequest("Invoice")).toBeVisible();
  await expect.element(line("Sign the hall")).toBeVisible();
  expect(from().toSorted()).toEqual([
    "fromJanuary books",
    "fromJanuary books",
    "sent toSpring show",
  ]);

  await inboxSession.flush();
  await vi.waitFor(() =>
    expect(sent()).toMatchObject([
      {
        type: "runtime-request.respond",
        threadId: scene.owner,
        requestId: scene.find("Hall").key,
        answers: { "Hall-1": "Yes" },
        forkAnsweredIn: name,
      },
    ]),
  );
  // This thread's model is its own.
  expect(sent()[0]).not.toHaveProperty("modelSelection");
  await scene.answer("Hall", "Yes", name);
  await expect.element(line("Sign the hall")).toBeVisible();
  expect(from()).toContain("sent toSpring show");
  expect(sent()).toHaveLength(1);
});

it("sends typed words to the thread that asked, and nothing to this one", async () => {
  const name = "shown-words";
  await using scene = await openShown(name, [HALL]);
  await userEvent.click(editor);
  await userEvent.keyboard("Is the mill cheaper?{Enter}");
  await expect.element(openRequest("Hall")).not.toBeInTheDocument();
  await inboxSession.flush();
  await vi.waitFor(() =>
    expect(sent()).toMatchObject([
      {
        type: "message.dispatch",
        threadId: scene.owner,
        forkInboxTalk: {
          requestId: scene.find("Hall").key,
          text: "Is the mill cheaper?",
          forkAnsweredIn: name,
        },
      },
    ]),
  );
});

it("closes here when it is answered elsewhere, and keeps words that did not go out", async () => {
  const name = "shown-elsewhere";
  await using scene = await openShown(name, [HALL, INVOICE]);
  await scene.answer("Hall", "Yes");
  await expect.element(openRequest("Hall")).not.toBeInTheDocument();
  await expect.element(line("Sign the hall")).not.toBeInTheDocument();

  await userEvent.click(page.getByRole("button", { name: "Open the first of 1 requests" }));
  await expect.element(openRequest("Invoice")).toBeVisible();
  await settled();
  await userEvent.click(editor);
  await userEvent.keyboard("Ask them first");
  await scene.answer("Invoice", "Yes");
  await expect.element(page.getByText(/Already answered somewhere else/)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Back to the chat" }));
  await expect.element(page.getByText("Your reply was not sent")).toBeVisible();
  await expect.element(page.getByText("Ask them first")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Move to message" }));
  await expect.element(editor).toHaveTextContent("Ask them first");
  expect(sent()).toEqual([]);
});

it("sends another thread's draft, and words about it to that thread", async () => {
  const name = "shown-draft";
  const acts: ForkCommaDraftActInput[] = [];
  using _act = answerRpc(WS_METHODS.forkCommaDraftAct, (input) => {
    acts.push(input as ForkCommaDraftActInput);
    return Effect.succeed({ outcome: "sent" });
  });
  await using scene = await openShown(name, [ERIN]);
  await expect.element(page.getByText("Reply to Band travel")).toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard("send it{Enter}");
  await inboxSession.flush();
  // The words carry the text that was on screen, which is all a go-ahead may send.
  await vi.waitFor(() =>
    expect(sent()).toMatchObject([
      {
        type: "message.dispatch",
        threadId: scene.owner,
        forkInboxTalk: {
          requestId: scene.find("Erin Vale").key,
          text: "send it",
          draft: { draftId: "Erin Vale", text: "The van leaves at 10." },
          forkAnsweredIn: name,
        },
      },
    ]),
  );
  expect(acts).toEqual([]);
  // Its agent has it now, so there is nothing to send until it is back.
  await expect.element(page.getByText("With the agent")).toBeVisible();
});

it("sends another thread's draft from here", async () => {
  const name = "shown-draft-sent";
  const acts: ForkCommaDraftActInput[] = [];
  using _act = answerRpc(WS_METHODS.forkCommaDraftAct, (input) => {
    acts.push(input as ForkCommaDraftActInput);
    return Effect.succeed({ outcome: "sent" });
  });
  await using scene = await openShown(name, [ERIN]);
  await userEvent.click(page.getByRole("button", { name: /^Send to/ }));
  await inboxSession.flush();
  await vi.waitFor(() =>
    expect(acts).toMatchObject([
      {
        threadId: scene.owner,
        turnItemId: scene.find("Erin Vale").key,
        action: { type: "send", text: "The van leaves at 10." },
        forkAnsweredIn: name,
      },
    ]),
  );
});

it("takes one off this thread without closing it", async () => {
  const name = "shown-remove";
  await using scene = await openShown(name, [HALL]);
  await userEvent.click(page.getByRole("button", { name: "More request actions" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Remove from this thread" }));
  await vi.waitFor(() =>
    expect(dispatchedCommands().filter(({ type }) => type === "fork.inbox.act")).toMatchObject([
      { threadId: name, change: { type: "unshow", requestId: scene.find("Hall").key } },
    ]),
  );
  expect(sent()).toEqual([]);
});

it("brings a request into another thread from its menu in the Inbox", async () => {
  const name = "shown-bring";
  await page.viewport(1440, 900);
  const scene = shownScene(name, [HALL]);
  using _environment = scene.install({ title: "Plan the week" });
  const item = [ENVIRONMENT_ID, scene.threadIds.get("Spring show"), scene.find("Hall").key];
  await using _app = await openApp(
    `/bots/questions?item=${encodeURIComponent(JSON.stringify(item.join("\n")))}`,
  );
  await refreshForkInbox(ENVIRONMENT_ID);
  await settled();
  await userEvent.click(page.getByRole("button", { name: "More actions" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Bring into a thread…" }));
  const choices = page.getByRole("dialog").getByRole("option");
  // The thread that asked shows it already.
  await expect
    .poll(() => choices.elements().map((one) => one.textContent))
    .toEqual([expect.stringContaining("Plan the week")]);
  await userEvent.click(choices);
  await vi.waitFor(() =>
    expect(dispatchedCommands().filter(({ type }) => type === "fork.inbox.act")).toMatchObject([
      {
        threadId: name,
        change: {
          type: "show",
          requests: [{ threadId: item[1], requestId: item[2] }],
        },
      },
    ]),
  );
  await expect.element(openRequest("Hall")).toBeVisible();
});

it("follows a draft its agent wrote anew, and shows that it was sent", async () => {
  const name = "shown-rewritten";
  const acts: ForkCommaDraftActInput[] = [];
  using _act = answerRpc(WS_METHODS.forkCommaDraftAct, (input) => {
    acts.push(input as ForkCommaDraftActInput);
    return Effect.succeed({ outcome: "sent" });
  });
  await using scene = await openShown(name, [ERIN]);
  await userEvent.click(editor);
  await userEvent.keyboard("Say nine");
  // Its card has another id, and nothing says so but the thread that asked.
  const key = `comma-draft:${name}:second`;
  await scene.change(
    "Erin Vale",
    { id: key, text: "The van leaves at 9.", forkReplaces: [scene.find("Erin Vale").key] },
    { key },
  );
  await expect.element(page.getByText("This message changed while you were writing")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Reply to the new version" }));
  await expect.element(page.getByText("The van leaves at 9.")).toBeVisible();
  await expect.element(editor).toHaveTextContent("Say nine");
  await userEvent.click(editor);
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
  await settled();
  await userEvent.click(page.getByRole("button", { name: /^Send to/ }));
  await inboxSession.flush();
  await vi.waitFor(() =>
    expect(acts).toMatchObject([
      {
        threadId: scene.owner,
        turnItemId: key,
        action: { type: "send", text: "The van leaves at 9." },
        forkAnsweredIn: name,
      },
    ]),
  );
  await scene.change(
    "Erin Vale",
    { draftStatus: "sent", draftDelivery: { state: "sent", at: 1 }, forkAnsweredIn: name },
    null,
  );
  await expect.element(page.getByRole("button", { name: /^Send to/ })).not.toBeInTheDocument();
  await expect.element(page.getByText(/^Sent/).first()).toBeVisible();
  expect(from()).toContain("fromBand travel");
});

it("puts away the requests of other threads together with the card", async () => {
  const name = "shown-away";
  {
    await using _shown = await openShown(name, [HALL, INVOICE]);
    await userEvent.click(page.getByRole("button", { name: "Back to the chat" }));
  }
  // Back in the thread, only what was not on the card comes up, though the others are before it.
  const van = { topic: "Van", from: "Band travel", title: "Book the van" };
  using _environment = shownScene(name, [HALL, INVOICE, van]).install();
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  await refreshForkInbox(ENVIRONMENT_ID);
  await expect.element(openRequest("Van"), { timeout: 5_000 }).toBeVisible();
  await expect.element(page.getByText("3/3")).toBeVisible();
  await settled();
  // Put away is not closed.
  await userEvent.click(page.getByRole("button", { name: "Previous request" }));
  await expect.element(openRequest("Invoice")).toBeVisible();
});
