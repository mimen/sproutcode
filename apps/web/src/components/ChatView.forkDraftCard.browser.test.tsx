import { EnvironmentRpcUnavailableError } from "@t3tools/client-runtime/rpc";
import { RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  type ForkCommaDraftActInput,
  ForkCommaDraftError,
} from "@t3tools/contracts/forkCommaDrafts";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/components/ChatView";
import "~/components/inbox/InboxPage";
import "~/index.css";
import { draftEdits } from "~/components/chat/commaDraftEdits";
import { isInboxSettling } from "~/components/inbox/inboxClicks";
import { inboxSession } from "~/components/inbox/inboxSession";
import { tellUnlessOnCard } from "~/components/inbox/useUnconfirmedSend";
import { refreshForkInbox } from "~/state/forkInbox";
import {
  ENVIRONMENT_ID,
  answerRpc,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  updateFakeThread,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- The socket is the only fake layer under the real app.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const settled = () => expect.poll(() => isInboxSettling(window)).toBe(false);
const message = (name: string) => page.getByRole("textbox", { name: `Message to ${name}` });
const sendTo = (name: string) => page.getByRole("button", { name: `Send to ${name}`, exact: true });
const editor = page.getByTestId("composer-editor");
const undo = page.getByRole("button", { name: "Undo", exact: true });
/** The draft's line in the chat. */
const line = (name: string) =>
  [...document.querySelectorAll("section[data-v2-item-type=comma_draft]:not([aria-label])")].find(
    (one) => one.textContent?.includes(name),
  )?.textContent ?? "";

/** A thread with two drafts, and another thread. What Comma makes of a send is up to the test. */
async function openDrafts(name: string, more: object = {}, path = `/${ENVIRONMENT_ID}/${name}`) {
  await page.viewport(1440, 900);
  const history = threadWithHistory(name, 1);
  const {
    messageId: _id,
    inputIntent: _intent,
    text: _text,
    attachments: _files,
    ...own
  } = history.items[0] as Extract<(typeof history.items)[number], { type: "user_message" }>;
  const card = (person: string, text: string, ordinal: number) => ({
    ...own,
    type: "comma_draft" as const,
    id: TurnItemId.make(`comma-draft:${name}:${person}`),
    ordinal,
    conversationId: person,
    draftId: person,
    draftUpdatedAt: 1,
    platform: "imessage" as const,
    recipientName: person,
    recipientAddress: "+1 555 0142",
    attachments: [],
    url: "https://comma.example/c",
    draftStatus: "open" as const,
    forkTitle: `Write to ${person}`,
    text,
  });
  type Card = ReturnType<typeof card> & Record<string, unknown>;
  let cards: Card[] = [
    { ...card("Maya Lane", "We start at 7.", 5), ...more },
    card("Jonas Reed", "Bring the card reader.", 6),
  ];
  const acts: ForkCommaDraftActInput[] = [];
  const comma = { answer: (): unknown => Effect.succeed({ outcome: "sent" }) };
  const open = () => cards.filter(({ draftStatus }) => draftStatus === "open");
  const thread = () => ({ ...history, items: [...history.items, ...cards] });
  const rpcs = [
    answerRpc(WS_METHODS.forkCommaDraftAct, (input) => {
      acts.push(input as ForkCommaDraftActInput);
      return comma.answer();
    }),
    answerRpc(WS_METHODS.forkCommaDraftHistory, () => Effect.succeed({ messages: [] })),
    answerRpc(WS_METHODS.forkInboxList, () =>
      Effect.succeed({
        rows: open().map(({ id, forkTitle, recipientName, draftUpdatedAt }) => ({
          key: id,
          threadId: history.id,
          botId: `thread:${history.id}`,
          type: "draft",
          title: forkTitle,
          category: "message",
          via: "imessage",
          createdAt: `2026-12-30T09:0${recipientName === "Maya Lane" ? 0 : 5}:00.000Z`,
          version: String(draftUpdatedAt),
        })),
        updates: [],
        more: 0,
      }),
    ),
    answerRpc(WS_METHODS.forkInboxItem, ({ key }: { key: string }) =>
      Effect.succeed({
        item: cards.find(({ id }) => id === key) ?? null,
        responseCapability: "message",
        talks: true,
      }),
    ),
  ];
  const environment = installFakeEnvironment(
    [thread(), threadWithHistory(`${name}-other`, 1)] as never,
    { acceptCommands: true },
  );
  const app = await openApp(path);
  await refreshForkInbox(ENVIRONMENT_ID);
  return {
    acts,
    comma,
    app,
    /** What the server has of them now. */
    async set(change: (cards: Card[]) => Card[]) {
      cards = change(cards);
      updateFakeThread(thread() as never);
      await refreshForkInbox(ENVIRONMENT_ID);
    },
    go: (to: string) => app.router.navigate({ to } as never),
    [Symbol.asyncDispose]: async () => {
      while (inboxSession.undoLatest());
      await settled();
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
      for (const rpc of rpcs) rpc[Symbol.dispose]();
    },
  };
}

const sentAs = (person: string) => (cards: readonly { recipientName: string }[]) =>
  cards.map((card) =>
    card.recipientName === person
      ? { ...card, draftStatus: "sent", draftDelivery: { state: "sent", at: 1 } }
      : card,
  ) as never;
const storedEdits = () =>
  Object.keys(localStorage).filter((key) => key.startsWith("t3code:draft-edit:"));
/** What a start of the app does: everything in memory is gone. */
const startOver = () => {
  draftEdits.replace(new Map());
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
};

it("keeps what the user changed on the device until it is sent, in the thread and in the Inbox", async () => {
  const name = "draft-kept";
  const item = JSON.stringify([ENVIRONMENT_ID, name, `comma-draft:${name}:Maya Lane`].join("\n"));
  {
    await using drafts = await openDrafts(name);
    await expect.element(message("Maya Lane")).toHaveValue("We start at 7.");
    await message("Maya Lane").fill("We start at 7:15.");
    startOver();
    await expect.element(message("Maya Lane")).toHaveValue("We start at 7:15.");
    expect(drafts.acts).toEqual([]);
  }
  await using drafts = await openDrafts(
    name,
    {},
    `/bots/questions?item=${encodeURIComponent(item)}`,
  );
  await expect.element(message("Maya Lane")).toHaveValue("We start at 7:15.");
  await settled();
  await userEvent.click(sendTo("Maya"));
  expect(storedEdits()).toHaveLength(1);
  await inboxSession.flush();
  await vi.waitFor(() =>
    expect(drafts.acts).toMatchObject([{ action: { type: "send", text: "We start at 7:15." } }]),
  );
  await vi.waitFor(() => expect(storedEdits()).toEqual([]));
});

it("keeps the user's text when its agent writes the draft anew, and says so", async () => {
  await using drafts = await openDrafts("draft-behind");
  await message("Maya Lane").fill("We start at 7:15.");
  const first = TurnItemId.make("comma-draft:draft-behind:Maya Lane");
  const second = TurnItemId.make("comma-draft:draft-behind:second");
  const anew = (id: TurnItemId, from: TurnItemId, text: string) =>
    drafts.set((cards) => [
      ...cards.map((card) =>
        card.id === from ? { ...card, draftStatus: "superseded" as never } : card,
      ),
      {
        ...cards.find((card) => card.id === from)!,
        id,
        ordinal: cards.length + 5,
        text,
        draftId: id,
        forkReplaces: [from],
      },
    ]);
  await anew(second, first, "Doors open at 6:30.");
  await userEvent.click(
    page.getByRole("region", { name: "Requests" }).getByRole("button", { name: /Maya/ }),
  );
  await expect.element(message("Maya Lane")).toHaveValue("We start at 7:15.");
  await expect.element(page.getByText(/changed while you were editing/)).toBeVisible();
  await settled();
  await userEvent.click(page.getByRole("button", { name: "Use the new version" }));
  await expect.element(message("Maya Lane")).toHaveValue("Doors open at 6:30.");
  await expect.element(page.getByText(/changed while you were editing/)).not.toBeInTheDocument();

  // Given to the agent with words about it, the user's text gives way to what it writes next.
  await message("Maya Lane").fill("Doors at 6:30!");
  await userEvent.click(editor);
  await userEvent.keyboard("Make it friendlier{Enter}");
  await inboxSession.flush();
  await vi.waitFor(() =>
    expect(dispatchedCommands().at(-1)).toMatchObject({
      forkInboxTalk: { text: "Make it friendlier", draftText: "Doors at 6:30!" },
    }),
  );
  await anew(TurnItemId.make("comma-draft:draft-behind:third"), second, "Come by from 6:30!");
  await settled();
  await userEvent.click(
    page.getByRole("region", { name: "Requests" }).getByRole("button", { name: /Maya/ }),
  );
  await expect.element(message("Maya Lane")).toHaveValue("Come by from 6:30!");
});

it("brings a draft that failed back with the reason and the user's text", async () => {
  await using drafts = await openDrafts("draft-failed");
  drafts.comma.answer = () =>
    Effect.fail(new ForkCommaDraftError({ reason: "comma_failed", detail: "No signal" }));
  await message("Maya Lane").fill("We start at 7:15.");
  await settled();
  await userEvent.click(sendTo("Maya"));
  await expect.element(message("Jonas Reed")).toBeVisible();
  await inboxSession.flush();
  await vi.waitFor(() => expect(line("Maya Lane")).toContain("Not sent"));
  expect(line("Maya Lane")).not.toContain("yet");
  await settled();
  await userEvent.click(page.getByRole("button", { name: "Previous request" }));
  await expect.element(message("Maya Lane")).toHaveValue("We start at 7:15.");
  await expect.element(page.getByRole("alert").first()).toBeVisible();

  drafts.comma.answer = () => Effect.succeed({ outcome: "sent" });
  await settled();
  await userEvent.click(sendTo("Maya"));
  await inboxSession.flush();
  await vi.waitFor(() => expect(drafts.acts).toHaveLength(2));
});

it("never sends one again that nobody can confirm, until the user says it did not go out", async () => {
  await using drafts = await openDrafts("draft-unknown");
  drafts.comma.answer = () =>
    Effect.fail(
      new EnvironmentRpcUnavailableError({
        environmentId: ENVIRONMENT_ID,
        message: "Connection lost.",
        outcomeUnknown: true,
      }),
    );
  await message("Maya Lane").fill("We start at 7:15.");
  await settled();
  await userEvent.click(sendTo("Maya"));
  await inboxSession.flush();
  await vi.waitFor(() => expect(line("Maya Lane")).toContain("Not confirmed"));
  await settled();
  await userEvent.click(page.getByRole("button", { name: "Previous request" }));
  await expect.element(message("Maya Lane")).toHaveValue("We start at 7:15.");
  await expect.element(sendTo("Maya")).not.toBeInTheDocument();
  await settled();
  await userEvent.click(message("Maya Lane"));
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await inboxSession.flush();
  await vi.waitFor(() => expect(message("Maya Lane").element()).toBeVisible());
  expect(drafts.acts).toHaveLength(1);

  drafts.comma.answer = () => Effect.succeed({ outcome: "sent" });
  // The second press of a double click is not the one that sends it.
  await page.getByRole("button", { name: "It was not sent" }).dblClick();
  await expect.element(sendTo("Maya")).toBeVisible();
  await inboxSession.flush();
  expect(drafts.acts).toHaveLength(1);
  await settled();
  await userEvent.click(sendTo("Maya"));
  await inboxSession.flush();
  await vi.waitFor(() => expect(drafts.acts).toHaveLength(2));
});

it.each([
  ["says it on the card alone where that is open", true],
  ["says it beside the chat while another draft is open", false],
] as const)("a send nobody can confirm %s", async (_, isAlone) => {
  await using drafts = await openDrafts(isAlone ? "draft-told-card" : "draft-told-toast");
  if (isAlone) await drafts.set(sentAs("Jonas Reed"));
  drafts.comma.answer = () =>
    Effect.fail(
      new EnvironmentRpcUnavailableError({
        environmentId: ENVIRONMENT_ID,
        message: "Connection lost.",
        outcomeUnknown: true,
      }),
    );
  const toast = page.getByText("Couldn't confirm this was sent", { exact: true });
  await expect.element(message("Maya Lane")).toBeVisible();
  await settled();
  await userEvent.click(sendTo("Maya"));
  await inboxSession.flush();
  if (!isAlone) return void (await expect.element(toast.first()).toBeVisible());
  await expect.element(page.getByRole("button", { name: "It was not sent" })).toBeVisible();
  // News of another one, which no card says, comes after the toast would have.
  await new Promise<void>((resolve) => tellUnlessOnCard("no card", resolve));
  await expect.element(toast).not.toBeInTheDocument();
});

it("can be taken back from another thread, and goes out once when it is not", async () => {
  const name = "draft-leaving";
  await using drafts = await openDrafts(name);
  await settled();
  await userEvent.click(sendTo("Maya"));
  await vi.waitFor(() => expect(line("Maya Lane")).toContain("Sending…"));
  await drafts.go(`/${ENVIRONMENT_ID}/${name}-other`);
  await expect.element(page.getByText(`Answer 0 for ${name}-other.`)).toBeVisible();
  await settled();
  await userEvent.click(undo);
  await drafts.go(`/${ENVIRONMENT_ID}/${name}`);
  await vi.waitFor(() => expect(line("Maya Lane")).toContain("Not sent yet"));
  await inboxSession.flush();
  expect(drafts.acts).toEqual([]);

  await expect.element(sendTo("Maya")).toBeVisible();
  await settled();
  await userEvent.click(sendTo("Maya"));
  await drafts.go(`/${ENVIRONMENT_ID}/${name}-other`);
  await expect.element(page.getByText(`Answer 0 for ${name}-other.`)).toBeVisible();
  // The undo time runs out by itself, in the other thread.
  await vi.waitFor(() => expect(drafts.acts).toHaveLength(1), { timeout: 10_000 });
  await drafts.set(sentAs("Maya Lane"));
  await drafts.go(`/${ENVIRONMENT_ID}/${name}`);
  await vi.waitFor(() => expect(line("Maya Lane")).toContain("Sent"));
  expect(drafts.acts).toHaveLength(1);
});

it("does not send when the window closes in that time, and leaves it for the next start", async () => {
  await using drafts = await openDrafts("draft-closing");
  await settled();
  await userEvent.click(sendTo("Maya"));
  window.dispatchEvent(new PageTransitionEvent("pagehide"));
  await expect.element(undo).toBeVisible();
  expect(drafts.acts).toEqual([]);
  // An earlier test can have left one that nobody confirmed.
  const left = Object.keys(localStorage)
    .filter((key) => key.startsWith("t3code:inbox:unsent:"))
    .map((key) => JSON.parse(localStorage.getItem(key)!))
    .flatMap(({ left, submissions }) =>
      submissions.map((one: { job: { threadId: string } }) => ({ left, ...one })),
    )
    .filter(({ job }) => job.threadId === "draft-closing");
  expect(left).toMatchObject([
    { left: true, kind: "send", attempted: false, job: { type: "draft" } },
  ]);
});

it("gives a discarded draft back with the user's text, and a second press leaves the next one", async () => {
  await using drafts = await openDrafts("draft-discarded");
  await message("Maya Lane").fill("We start at 7:15.");
  await settled();
  await page.getByRole("button", { name: "Discard" }).dblClick();
  await expect.element(message("Jonas Reed")).toBeVisible();
  await settled();
  await userEvent.click(undo);
  await expect.element(message("Maya Lane")).toHaveValue("We start at 7:15.");
  await expect.element(undo).not.toBeInTheDocument();
  await inboxSession.flush();
  expect(line("Maya Lane")).toContain("Not sent yet");
  expect(line("Jonas Reed")).toContain("Not sent yet");
  expect(drafts.acts).toEqual([]);
});

it("shows the number of a new chat on the composer and in the Inbox", async () => {
  const name = "draft-new-chat";
  const people = [
    { name: "Maya Lane", address: "+1 555 0142" },
    { name: "Ines Park", address: "+1 555 0189" },
  ];
  await using drafts = await openDrafts(name, {
    newConversation: true,
    recipientName: "Maya Lane, Ines Park",
    recipientAddress: "+1 555 0142, +1 555 0189",
    recipients: people,
    url: "",
  });
  const shown = async () => {
    await expect.element(page.getByRole("button", { name: "Send in new chat" })).toBeVisible();
    for (const person of people) {
      await expect.element(page.getByText(person.address, { exact: true })).toBeVisible();
    }
    await expect.element(page.getByRole("link", { name: "Open in Comma" })).not.toBeInTheDocument();
  };
  await shown();
  const item = JSON.stringify([ENVIRONMENT_ID, name, `comma-draft:${name}:Maya Lane`].join("\n"));
  await drafts.go(`/bots/questions?item=${encodeURIComponent(item)}`);
  await shown();
});

it("asks what its agent has to know first, and gives it the answer", async () => {
  const name = "draft-asks";
  await using _drafts = await openDrafts(name, {
    forkQuestion: {
      id: "when",
      header: "Time",
      question: "Which time is right?",
      options: [
        { label: "7:15", description: "As on the poster" },
        { label: "7:30", description: "As in the email" },
      ],
    },
  });
  await expect.element(page.getByText("Which time is right?").last()).toBeVisible();
  await expect.element(sendTo("Maya")).not.toBeInTheDocument();
  await settled();
  await userEvent.click(page.getByRole("button", { name: /^7:30/ }));
  await userEvent.click(page.getByRole("button", { name: "Submit message" }));
  await expect.element(message("Jonas Reed")).toBeVisible();
  await inboxSession.flush();
  await vi.waitFor(() =>
    expect(dispatchedCommands().at(-1)).toMatchObject({
      type: "message.dispatch",
      threadId: name,
      forkInboxTalk: {
        requestId: RuntimeRequestId.make(`comma-draft:${name}:Maya Lane`),
        text: "7:30",
      },
    }),
  );
});

it("opens on the composer from its line in the chat", async () => {
  await using _drafts = await openDrafts("draft-line");
  await settled();
  await userEvent.click(page.getByRole("button", { name: "Back to the chat" }));
  await expect.element(message("Maya Lane")).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: /Jonas Reed.*Not sent yet/ }));
  await expect.element(message("Jonas Reed")).toBeVisible();
});

it("opens on the composer from Show in chat in the Inbox", async () => {
  const name = "draft-from-inbox";
  const item = [ENVIRONMENT_ID, name, `comma-draft:${name}:Jonas Reed`].join("\n");
  await using _drafts = await openDrafts(
    name,
    {},
    `/bots/questions?item=${encodeURIComponent(JSON.stringify(item))}`,
  );
  await expect.element(message("Jonas Reed")).toBeVisible();
  await settled();
  await userEvent.click(page.getByRole("button", { name: "More actions" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Show in chat" }));
  await expect.element(page.getByText(`Answer 0 for ${name}.`)).toBeVisible();
  // The one that was asked for, not the first.
  await expect.element(message("Jonas Reed")).toBeVisible();
  await expect.element(page.getByRole("region", { name: "Requests" })).toBeVisible();
});

it("shows the sending account and Gmail thread link on an email draft on the composer and in the Inbox", async () => {
  const name = "draft-gmail-account-thread";
  const account = "milad@afternoonumbrellafriends.com";
  await using drafts = await openDrafts(name, {
    platform: "gmail",
    conversationId: `gmail:${account}:r-55`,
    draftId: "r-55",
    fromAccount: account,
    gmailThreadId: "thread-777",
    to: ["dave@thetrip.uk"],
    cc: [],
    subject: "Re: Umbrella Weekend 2027",
    recipientName: "Maya Lane",
    recipientAddress: "dave@thetrip.uk",
    url: `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}#drafts/m-55`,
  });
  const threadUrl = `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}#all/thread-777`;
  const shown = async () => {
    await expect.element(page.getByText(account)).toBeVisible();
    const link = page.getByRole("link", { name: "Open thread in Gmail" });
    await expect.element(link).toBeVisible();
    await expect.element(link).toHaveAttribute("href", threadUrl);
  };
  await shown();
  const item = JSON.stringify([ENVIRONMENT_ID, name, `comma-draft:${name}:Maya Lane`].join("\n"));
  await drafts.go(`/bots/questions?item=${encodeURIComponent(item)}`);
  await shown();
});
