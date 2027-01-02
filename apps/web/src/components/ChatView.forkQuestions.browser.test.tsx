import "./forkSidebarRows.testkit";
import "./forkAgentMessages.testkit";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ForkCommaDraftActInput } from "@t3tools/contracts/forkCommaDrafts";
import { ForkInboxReadError } from "@t3tools/contracts/forkInboxList";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { INBOX_SETTLE_MS, isInboxSettling } from "~/components/inbox/inboxClicks";
import { collectThreadFindRanges, revealFolded } from "~/components/chat/threadFindHighlights";
import { inboxSession } from "~/components/inbox/inboxSession";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { appAtomRegistry } from "~/rpc/atomRegistry";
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
import { render, stubGlobal } from "../../test/render";

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

it.each([
  ["/q", "Work through my questions (/q)"],
  ["/squeeze", "Find what’s still worth pursuing (/squeeze)"],
])("the %s shortcut waits for an empty draft and sends once", async (command, name) => {
  const thread = threadWithHistory("questions-button", 1);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();

  const button = page.getByRole("button", { name });
  await expect.element(button, { timeout: 5_000 }).toBeVisible();
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("half-typed");
  await expect.element(button).toBeDisabled();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");

  await userEvent.click(button);
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "message.dispatch"),
    ).toMatchObject([{ text: command }]),
  );
});

it("the questions button sends /q on an interrupted thread instead of resuming it", async () => {
  const history = threadWithHistory("questions-interrupted", 1);
  const interruptedRun = { ...history.runs[0]!, status: "interrupted" as const };
  const thread = { ...history, runs: [interruptedRun] };
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByRole("button", { name: "Resume thread" })).toBeVisible();

  const questions = page.getByRole("button", { name: "Work through my questions (/q)" });
  await expect.element(questions, { timeout: 5_000 }).toBeVisible();
  await userEvent.click(questions);

  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "message.dispatch"),
    ).toMatchObject([{ text: "/q" }]),
  );
  expect(
    dispatchedCommands().some(
      (command) =>
        command.type === "message.dispatch" && command.manualContinuationOfRunId !== undefined,
    ),
  ).toBe(false);
});

/** Names the request the composer has open. */
const openRequest = (topic: string) => page.getByRole("heading", { name: topic, exact: true });

function threadAsking(name: string, version: number, answer?: string) {
  const thread = threadWithHistory(name, 1);
  const { messageId: _, ...base } = thread.items[0] as Extract<
    (typeof thread.items)[number],
    { type: "user_message" }
  >;
  const requestId = RuntimeRequestId.make(`fork:inbox:${name}:0`);
  const question = {
    id: `decision-${version}`,
    header: "Fee",
    question: `Fee, version ${version}?`,
    options: [{ label: "Fifteen", description: "Low" }],
    forkRevision: version,
    forkContext: "The fee is open.\n\nThe budget holds twenty.",
  };
  return {
    ...thread,
    items: [
      ...thread.items,
      {
        ...base,
        type: "user_input_request" as const,
        id: TurnItemId.make(`item:${requestId}`),
        ordinal: 2,
        requestId,
        questions: [question],
        responseMode: "message" as const,
        status: answer === undefined ? ("waiting" as const) : ("completed" as const),
        ...(answer === undefined
          ? { completedAt: null }
          : {
              questionAnswer: {
                requestId,
                answers: { [question.id]: answer },
                attachmentsByQuestionId: {},
                questionTextById: { [question.id]: question.question },
              },
            }),
      },
    ],
    runtimeRequests: [
      {
        id: requestId,
        nodeId: NodeId.make(`node:${requestId}`),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input" as const,
        status: answer === undefined ? ("pending" as const) : ("resolved" as const),
        responseCapability: { type: "message" as const },
        createdAt: base.updatedAt,
        resolvedAt: answer === undefined ? null : base.updatedAt,
      },
    ],
  };
}

it("a reply outlives a revision and an answer given elsewhere without going anywhere by itself", async () => {
  const name = "question-reply";
  using _environment = installFakeEnvironment([threadAsking(name, 1)], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${name}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const answers = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "runtime-request.respond" || command.type === "message.dispatch"
        ? [command]
        : [],
    );
  const editor = page.getByTestId("composer-editor");
  await expect.element(page.getByText(`Answer 0 for ${name}.`)).toBeVisible();
  // An open question opens with its thread.
  await expect.element(openRequest("Fee")).toBeVisible();
  await settled();
  await userEvent.click(editor);
  await userEvent.keyboard("No cabin");

  updateFakeThread(threadAsking(name, 2));
  await expect
    .element(page.getByText("This question changed while you were writing"))
    .toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard("{Enter}");
  expect(answers()).toEqual([]);

  await userEvent.click(page.getByRole("button", { name: "Reply to the new version" }));
  await expect.element(editor).toHaveTextContent("No cabin");
  updateFakeThread(threadAsking(name, 2, "Fifteen"));
  await expect.element(page.getByText(/Already answered somewhere else/)).toBeVisible();
  await expect.element(editor).toHaveTextContent("No cabin");
  await userEvent.click(page.getByRole("button", { name: "Move to message" }));
  await expect.element(openRequest("Fee")).not.toBeInTheDocument();
  await expect.element(editor).toHaveTextContent("No cabin");
  expect(answers()).toEqual([]);
});

/** A thread with one open question for each topic, each with a context longer than the screen. */
function threadAskingAbout(name: string, topics: readonly string[]) {
  const asking = threadAsking(name, 1);
  const [message, reply, asked] = asking.items as [
    (typeof asking.items)[number],
    (typeof asking.items)[number],
    Extract<(typeof asking.items)[number], { type: "user_input_request" }>,
  ];
  const asks = topics.map((topic, index) => {
    const requestId = RuntimeRequestId.make(`fork:inbox:${name}:${topic}`);
    return {
      item: {
        ...asked,
        id: TurnItemId.make(`item:${requestId}`),
        ordinal: index + 2,
        requestId,
        questions: [
          {
            ...asked.questions[0]!,
            id: topic,
            header: topic,
            question: `${topic}?`,
            forkContext: `${topic} context. `.repeat(400),
          },
        ],
      },
      request: { ...asking.runtimeRequests[0]!, id: requestId },
    };
  });
  return {
    asks,
    thread: {
      ...asking,
      items: [message, reply, ...asks.map(({ item }) => item)],
      runtimeRequests: asks.map(({ request }) => request),
    },
  };
}

const editor = page.getByTestId("composer-editor");
const send = page.getByRole("button", { name: "Submit message" });
const choice = page.getByRole("button", { name: /^Fifteen Low/ });
const passage = (topic: string) =>
  document.querySelector(`[data-fork-request$=":${topic}"]`)?.textContent ?? "";
const settled = () => expect.poll(() => isInboxSettling(window)).toBe(false);
const stored = () => Object.values(localStorage).join("\n");
const sent = () =>
  dispatchedCommands().filter(
    ({ type }) => type === "runtime-request.respond" || type === "message.dispatch",
  );

/** A thread asking about each topic, back on its chat once the first question opened by itself. */
async function openAsking(name: string, topics: readonly string[]) {
  await page.viewport(1440, 900);
  const asking = threadAskingAbout(name, topics);
  const environment = installFakeEnvironment([asking.thread], { acceptCommands: true });
  const app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  await expect.element(page.getByText(`Answer 0 for ${name}.`)).toBeVisible();
  await expect.element(openRequest(topics[0]!)).toBeVisible();
  await settled();
  await userEvent.click(page.getByRole("button", { name: "Back to the chat" }));
  return {
    ...asking,
    [Symbol.asyncDispose]: async () => {
      // The session outlives the page, and with it an answer that can still be undone.
      while (inboxSession.undoLatest());
      await settled();
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}

it("the message and each reply have a draft of their own, and Escape goes back to the message", async () => {
  await using _asking = await openAsking("own-drafts", ["Fee", "Venue"]);
  await expect.element(choice).not.toBeInTheDocument();
  await userEvent.click(editor);
  await userEvent.keyboard("For later");
  await userEvent.click(page.getByRole("button", { name: "Open the first of 2 requests" }));
  await expect.element(openRequest("Fee")).toBeVisible();
  await expect.element(editor).not.toHaveTextContent("For later");
  await userEvent.keyboard("{Alt>}1{/Alt}");
  await expect.element(choice).toHaveAttribute("aria-pressed", "true");
  // Escape lets go of the pick first, and Backspace does in an empty box.
  await userEvent.keyboard("{Escape}");
  await expect.element(choice).toHaveAttribute("aria-pressed", "false");
  await userEvent.keyboard("{Alt>}1{/Alt}");
  await expect.element(page.getByRole("button", { name: "Clear Fifteen" })).toBeVisible();
  await userEvent.keyboard("{Backspace}");
  await expect.element(choice).toHaveAttribute("aria-pressed", "false");
  await expect.element(openRequest("Fee")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(editor).toHaveTextContent("For later");
  await expect.element(openRequest("Fee")).not.toBeInTheDocument();

  await userEvent.keyboard("{ControlOrMeta>}{Alt>}r{/Alt}{/ControlOrMeta}");
  await expect.element(openRequest("Fee")).toBeVisible();
});

it("an answer in a thread leaves at once, can be undone, and is kept until it is out", async () => {
  await using asking = await openAsking("thread-answers", ["Fee", "Venue"]);
  const { requestId } = asking.asks[0]!.item;
  await userEvent.click(page.getByRole("button", { name: "Open the first of 2 requests" }));
  await userEvent.click(choice);
  await userEvent.click(send);
  await expect.element(openRequest("Venue")).toBeVisible();
  await vi.waitFor(() => expect(passage("Fee")).toContain("You chose Fifteen"));
  expect(sent()).toEqual([]);
  expect(stored()).toContain(`"requestId":"${requestId}"`);

  await settled();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(openRequest("Fee")).toBeVisible();
  await expect.element(choice).toHaveAttribute("aria-pressed", "true");
  expect(stored()).not.toContain('"type":"answer"');

  // A pick can be taken back. Words keep it, and it goes out with them.
  await userEvent.click(choice);
  await expect.element(choice).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(choice);
  await userEvent.click(editor);
  await userEvent.keyboard("From May on");
  await expect.element(page.getByRole("button", { name: "Clear Fifteen" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Clear Fifteen" }));
  await expect.element(page.getByText(/^Only your words go out/)).toBeVisible();
  await expect.element(editor).toHaveTextContent("From May on");
  await userEvent.click(choice);
  await userEvent.click(send);
  await expect.element(openRequest("Venue")).toBeVisible();
  inboxSession.flush();
  await vi.waitFor(() =>
    expect(sent()).toMatchObject([{ requestId, answers: { Fee: "Fifteen\n\nFrom May on" } }]),
  );
});

it("an answer is a line where it was given, from the press on, and Undo takes it away", async () => {
  await page.viewport(1440, 900);
  const name = "answer-order";
  const { asks, thread } = threadAskingAbout(name, ["Fee"]);
  const [message, reply] = thread.items;
  // Asked before the reply, as agents do.
  const asked = { ...asks[0]!.item, ordinal: 1 };
  const chat = (ask: object) =>
    ({ ...thread, items: [message, ask, { ...reply, ordinal: 2 }] }) as unknown as typeof thread;
  using _environment = installFakeEnvironment([chat(asked)], { acceptCommands: true });
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  const line = () => document.querySelector('[data-fork-request$=":Fee"]');
  const said = page.getByText(`Answer 0 for ${name}.`);
  const isUnderReply = () =>
    line() !== null &&
    said.element().compareDocumentPosition(line()!) === Node.DOCUMENT_POSITION_FOLLOWING;
  await expect.element(openRequest("Fee")).toBeVisible();
  await settled();
  await userEvent.click(choice);
  await userEvent.click(send);
  await vi.waitFor(() => expect(isUnderReply()).toBe(true));
  await settled();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(openRequest("Fee")).toBeVisible();
  await vi.waitFor(() => expect(line()?.textContent).toContain("Not answered yet"));

  await settled();
  await userEvent.click(send);
  await vi.waitFor(() => expect(isUnderReply()).toBe(true));
  inboxSession.flush();
  await vi.waitFor(() => expect(sent()).toHaveLength(1));
  const { at } = [...appAtomRegistry.get(inboxSession.stateAtom).submitted.values()].at(-1)!;
  const completedAt = DateTime.add(DateTime.makeUnsafe(at), { seconds: 5 });
  updateFakeThread({
    ...chat({
      ...asked,
      status: "completed",
      completedAt,
      questionAnswer: {
        requestId: asked.requestId,
        answers: { Fee: "Fifteen" },
        attachmentsByQuestionId: {},
        questionTextById: { Fee: "Fee?" },
      },
    }),
    runtimeRequests: [{ ...asks[0]!.request, status: "resolved", resolvedAt: completedAt }],
  });
  await vi.waitFor(() => expect(line()?.textContent).toContain("Answered ·"));
  expect(isUnderReply()).toBe(true);
  await settled();
});

it("typed words leave a request open with its agent, whose rewrite brings it back", async () => {
  await using asking = await openAsking("typed-words", ["Venue"]);
  const { thread } = asking;
  const { item: venue } = asking.asks[0]!;
  await userEvent.click(editor);
  await userEvent.keyboard("For later");
  await userEvent.click(page.getByRole("button", { name: "Open the first of 1 requests" }));
  await expect.element(openRequest("Venue")).toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard("Is the roof covered{Enter}");
  await expect.element(page.getByText("Reply sent")).toBeVisible();
  await expect.element(openRequest("Venue")).not.toBeInTheDocument();
  await expect.element(editor).toHaveTextContent("For later");
  inboxSession.flush();
  await vi.waitFor(() =>
    expect(sent()).toMatchObject([
      {
        type: "message.dispatch",
        forkInboxTalk: { requestId: venue.requestId, revision: 1, text: "Is the roof covered" },
      },
    ]),
  );

  const said = { at: "2026-01-01T00:00:00.000Z", revision: 1 };
  const answered = (messages: object[], state: object, context?: string) =>
    updateFakeThread({
      ...thread,
      items: thread.items.map((item) =>
        item.id === venue.id
          ? {
              ...venue,
              ...(context
                ? { questions: [{ ...venue.questions[0]!, forkRevision: 2, forkContext: context }] }
                : {}),
              forkTalk: { id: venue.requestId, messages, ...state },
            }
          : item,
      ),
    } as typeof thread);
  const { messageId } = sent()[0] as unknown as { messageId: string };
  const mine = { ...said, id: messageId, from: "user", text: "Is the roof covered" };
  answered([mine], { waitingSince: said.at });
  // It is with the agent, so nobody is asked anything, and its line says so.
  await vi.waitFor(() => expect(passage("Venue")).toContain("With the agent"));
  await expect
    .element(page.getByRole("button", { name: /^Open the first/ }))
    .not.toBeInTheDocument();
  answered([mine], { news: "changed" }, "Only the stage is covered.");
  await expect.element(page.getByRole("button", { name: /^Open the first of 1/ })).toBeVisible();
  await settled();
  await userEvent.click(page.getByRole("button", { name: /^Open the first of 1/ }));
  await expect.element(openRequest("Venue")).toBeVisible();
  // The answer is in the question itself. Nothing shows what was asked.
  const card = page.elementLocator(document.querySelector("[data-fork-answer-panel]")!);
  await expect.element(card.getByText("Only the stage is covered.")).toBeVisible();
  await expect.element(card.getByText("Is the roof covered")).not.toBeInTheDocument();
});

it("the Requests box lists what the thread asks, goes to each, and hands over to the composer", async () => {
  await page.viewport(1440, 900);
  const name = "requests-box";
  const { asks, thread: asking } = threadAskingAbout(name, ["Fee", "Venue"]);
  const { questions: _asked, requestId: _request, responseMode: _mode, ...asked } = asks[0]!.item;
  const secret = {
    ...asked,
    id: TurnItemId.make("turn-item:secret-request:venue"),
    ordinal: 9,
    type: "secret_request" as const,
    label: "Venue login",
    reason: "To book the hall.",
    secretStatus: "pending" as const,
    forkRevision: 1,
  };
  const thread = { ...asking, items: [...asking.items, secret] };
  const row = (key: string, title: string, extra: object = {}) => ({
    key,
    threadId: thread.id,
    botId: `thread:${thread.id}`,
    type: "question",
    title,
    category: "decision",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  using _inbox = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({
      rows: [
        row(asks[0]!.item.requestId, "Settle the fee"),
        row(asks[1]!.item.requestId, "Pick the venue"),
        row(secret.id, "Enter Venue login", { type: "secret", category: "access" }),
        row("reported", "Read the report", { reported: true }),
        row("elsewhere", "Another thread asks", { threadId: "elsewhere" }),
      ],
      updates: [],
      more: 0,
    }),
  );
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${name}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  // Tests share one machine's list, which an earlier one may have read.
  await refreshForkInbox(ENVIRONMENT_ID);
  const box = page.getByRole("region", { name: "Requests" });
  // Four of the five: the last belongs to another thread.
  await expect.poll(() => box.getByRole("button").elements().length, { timeout: 5_000 }).toBe(4);

  // The first question opened by itself, and no click counts until it has been seen.
  await expect.element(openRequest("Fee")).toBeVisible();
  await settled();
  await userEvent.click(box.getByRole("button", { name: /Pick the venue/ }));
  await expect.element(openRequest("Venue")).toBeVisible();
  // The card has the whole question, and the chat a line for each.
  await expect.element(page.getByText(/^Venue context\./)).toBeVisible();
  for (const topic of ["Fee", "Venue"]) {
    expect(passage(topic)).toContain("Not answered yet");
    expect(passage(topic)).not.toContain("context.");
  }
  await userEvent.click(box.getByRole("button", { name: /Settle the fee/ }));
  await expect.element(openRequest("Fee")).toBeVisible();
  // A secure card is answered where it is, so its line has to lead there.
  await userEvent.click(box.getByRole("button", { name: /Enter Venue login/ }));
  await expect.element(page.getByText("Answer it in the chat")).toBeVisible();
  await vi.waitFor(() => {
    const card = document.querySelector('form[data-v2-item-type="secret_request"]');
    const { top, bottom } = card!.getBoundingClientRect();
    const composer = page.getByRole("button", { name: "Submit message" }).element();
    expect(top).toBeGreaterThan(0);
    expect(bottom).toBeLessThan(composer.closest("form")!.getBoundingClientRect().top);
  });
  await userEvent.click(box.getByRole("button", { name: /Settle the fee/ }));

  await page.viewport(900, 900);
  await expect.element(box).not.toBeInTheDocument();
  // The whole list is still within reach: back past the secure card is one that is only in the Inbox.
  await userEvent.click(page.getByRole("button", { name: "Previous request" }));
  await userEvent.click(page.getByRole("button", { name: "Previous request" }));
  await expect.element(page.getByRole("link", { name: "Open in Inbox" })).toBeVisible();
  await page.viewport(1440, 900);
  await userEvent.click(box.getByRole("button", { name: /Read the report/ }));
  await userEvent.click(page.getByRole("link", { name: "Open in Inbox" }));
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/bots/questions"));
});

it("a bot's item that was never in the chat is read and answered, and then drawn at its end", async () => {
  await page.viewport(1440, 900);
  const name = "bot-item";
  const { asks, thread } = threadAskingAbout(name, ["Fee"]);
  const requestId = RuntimeRequestId.make("fork:inbox:item:renewal");
  const asked = asks[0]!.item;
  const reported = {
    ...asked,
    id: TurnItemId.make(`item:${requestId}`),
    ordinal: 0,
    requestId,
    questions: [
      {
        ...asked.questions[0]!,
        id: "decision-1",
        header: "Renewal",
        question: "Renew the design tool?",
        forkContext: "It renews on Monday.\n\nNobody has opened it since August.",
      },
    ],
  };
  using _list = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({
      rows: [
        {
          key: requestId,
          threadId: name,
          botId: `thread:${name}`,
          type: "question",
          itemId: "renewal",
          reported: true,
          title: "Renew the design tool",
          category: "decision",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      updates: [],
      more: 0,
    }),
  );
  using _item = answerRpc(WS_METHODS.forkInboxItem, () =>
    Effect.succeed({ item: reported, responseCapability: "message", talks: true }),
  );
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  await refreshForkInbox(ENVIRONMENT_ID);
  const rows = () => document.querySelectorAll('[data-fork-request$=":item:renewal"]');
  const line = page
    .getByRole("region", { name: "Requests" })
    .getByRole("button", { name: /Renew the design tool/ });
  await expect.element(line, { timeout: 5_000 }).toBeVisible();
  expect(rows()).toHaveLength(0);
  await expect.element(openRequest("Fee")).toBeVisible();
  await settled();

  await userEvent.click(line);
  await expect.element(page.getByText("Nobody has opened it since August.")).toBeVisible();
  await expect.element(openRequest("Renewal")).toBeVisible();
  // The chat has it only once it is answered, and asked or not it is one row.
  await userEvent.click(page.getByRole("button", { name: "Back to the chat" }));
  expect(rows()).toHaveLength(0);
  await userEvent.click(line);
  await userEvent.click(choice);
  await userEvent.click(send);
  await vi.waitFor(() => expect(rows()[0]?.textContent).toContain("You chose Fifteen"));
  inboxSession.flush();
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter(({ type }) => type === "runtime-request.respond"),
    ).toMatchObject([{ requestId, answers: { "decision-1": "Fifteen" } }]),
  );
  updateFakeThread({
    ...thread,
    items: [
      ...thread.items,
      {
        ...reported,
        ordinal: 9,
        status: "completed" as const,
        questionAnswer: {
          requestId,
          answers: { "decision-1": "Fifteen" },
          attachmentsByQuestionId: {},
          questionTextById: { "decision-1": "Renew the design tool?" },
        },
      },
    ],
  });
  await vi.waitFor(() => expect(rows()[0]?.textContent).toContain("You chose Fifteen"));
  expect(rows()).toHaveLength(1);
});

/** A thread with a request of its own, and an item its bot only reported, which `read` answers for. */
async function openReported(name: string, read: () => Effect.Effect<unknown, unknown>) {
  const requestId = RuntimeRequestId.make(`fork:inbox:item:${name}`);
  let isListed = true;
  const row = {
    key: requestId,
    threadId: name,
    botId: `thread:${name}`,
    type: "question",
    itemId: "renewal",
    reported: true,
    title: "Renew the design tool",
    category: "decision",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const list = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({ rows: isListed ? [row] : [], updates: [], more: 0 }),
  );
  const item = answerRpc(WS_METHODS.forkInboxItem, read);
  const asking = await openAsking(name, ["Fee"]);
  await refreshForkInbox(ENVIRONMENT_ID);
  const line = (title: RegExp) =>
    page.getByRole("region", { name: "Requests" }).getByRole("button", { name: title });
  const reported = line(/Renew the design tool/);
  await expect.element(reported, { timeout: 5_000 }).toBeVisible();
  return {
    requestId,
    asked: asking.asks[0]!.item,
    reported,
    drop: () => void (isListed = false),
    /** Answers the thread's own request, after which the reported one opens by itself. */
    answerFirst: async () => {
      await settled();
      await userEvent.click(line(/Fee/));
      await expect.element(openRequest("Fee")).toBeVisible();
      await userEvent.click(choice);
      await userEvent.click(send);
      await expect.element(openRequest("Fee")).not.toBeInTheDocument();
    },
    [Symbol.asyncDispose]: async () => {
      await asking[Symbol.asyncDispose]();
      item[Symbol.dispose]();
      list[Symbol.dispose]();
    },
  };
}
const inInbox = page.getByRole("link", { name: "Open in Inbox" });

it.each([
  ["fails", () => Effect.fail(new ForkInboxReadError({ message: "Offline" }))],
  ["never answers", () => Effect.never],
] as const)("a bot's item whose read %s leads to the Inbox", async (kind, read) => {
  await using thread = await openReported(`unread-${kind.replaceAll(" ", "-")}`, read);
  await userEvent.click(thread.reported);
  await expect.element(inInbox).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Back to the chat" }));
  await expect.element(inInbox).not.toBeInTheDocument();
  await thread.answerFirst();
  await expect.element(inInbox).toBeVisible();
});

it("a bot's item that could not be read is read again the next time it is opened", async () => {
  let isOnline = false;
  let item: object | null = null;
  await using thread = await openReported("read-again", () =>
    isOnline
      ? Effect.succeed({ item, responseCapability: "message", talks: true })
      : Effect.fail(new ForkInboxReadError({ message: "Offline" })),
  );
  const { asked, requestId } = thread;
  item = { ...asked, id: TurnItemId.make(`item:${requestId}`), requestId };
  await userEvent.click(thread.reported);
  await expect.element(inInbox).toBeVisible();
  isOnline = true;
  await userEvent.click(thread.reported);
  await expect.element(choice).toBeVisible();
  await expect.element(inInbox).not.toBeInTheDocument();
});

it.each(["is opened", "comes after an answer"] as const)(
  "a bot's item that is gone when it %s closes and leaves the list",
  async (how) => {
    const gone = { drop: () => {} };
    await using thread = await openReported(`gone-${how.replaceAll(" ", "-")}`, () => {
      gone.drop();
      return Effect.succeed({ item: null });
    });
    gone.drop = thread.drop;
    if (how === "is opened") await userEvent.click(thread.reported);
    else await thread.answerFirst();
    await expect.element(thread.reported).not.toBeInTheDocument();
    await expect.element(inInbox).not.toBeInTheDocument();
  },
);

it("a question that is over is one line with what it last asked, and so is an open one", async () => {
  await page.viewport(1440, 900);
  const name = "folded-contexts";
  const { asks, thread } = threadAskingAbout(name, ["Fee", "Venue", "Crew"]);
  const [fee, venue, crew] = asks.map(({ item }) => item) as [
    (typeof asks)[number]["item"],
    (typeof asks)[number]["item"],
    (typeof asks)[number]["item"],
  ];
  const long = (words: string) => `${"The hall is by the water. ".repeat(60)}\n\n${words}`;
  const answered = {
    ...fee,
    status: "completed" as const,
    questions: [{ ...fee.questions[0]!, forkContext: long("The deposit is a hundred.") }],
    questionAnswer: {
      requestId: fee.requestId,
      answers: { Fee: "Fifteen" },
      attachmentsByQuestionId: {},
      questionTextById: { Fee: "Fee?" },
    },
  };
  const prior = (ask: typeof fee) => [
    {
      ...ask.questions[0]!,
      id: "prior",
      question: "Book the barn?",
      forkContext: "It has no heating.",
    },
  ];
  const withdrawn = {
    ...crew,
    status: "cancelled" as const,
    title: "The crew is complete.",
    completedAt: crew.updatedAt,
    questions: [{ ...crew.questions[0]!, forkRevision: 2 }],
    forkPriorQuestions: prior(crew),
  };
  const rewritten = {
    ...venue,
    forkPriorQuestions: prior(venue),
    questions: [
      {
        ...venue.questions[0]!,
        id: "Venue-2",
        question: "Book the loft?",
        forkRevision: 2,
        forkContext: long("The loft has heating."),
        forkAuthor: { driver: "codex", at: "2030-01-01T00:00:00.000Z" } as never,
      },
    ],
  };
  using _environment = installFakeEnvironment(
    [
      {
        ...thread,
        items: [...thread.items.slice(0, 2), answered, rewritten, withdrawn],
        runtimeRequests: thread.runtimeRequests.slice(1, 2),
      },
    ],
    { acceptCommands: true },
  );
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  const passage = (topic: string) =>
    document.querySelector<HTMLElement>(`[data-fork-request$=":${topic}"]`)!;
  const line = (of: Element) => of.querySelector<HTMLElement>("button[aria-expanded]")!;
  await vi.waitFor(() => expect(passage("Fee")).not.toBeNull());
  expect(line(passage("Fee")).textContent).toBe("FeeFifteen");
  expect(passage("Fee").offsetHeight).toBeLessThan(50);
  expect(passage("Venue").textContent).toContain("Not answered yet");
  expect(passage("Venue").offsetHeight).toBeLessThan(50);
  expect(line(passage("Crew")).textContent).toBe("Crew?Withdrawn");
  expect(passage("Crew").offsetHeight).toBeLessThan(50);
  await settled();
  await userEvent.click(line(passage("Crew")));
  await expect.element(page.getByText("The crew is complete.")).toBeVisible();
  // Nothing says what a request was before.
  expect(document.body.textContent).not.toContain("Book the barn?");
  expect(document.body.textContent).not.toContain("It has no heating.");

  const container = document.body;
  expect(collectThreadFindRanges(container, "The loft has heating")).toEqual([]);
  const [match] = collectThreadFindRanges(container, "The deposit is a hundred");
  expect(revealFolded(match!.range, container)).toBe(true);
  await expect.element(page.getByText("The deposit is a hundred.")).toBeVisible();
  expect(revealFolded(match!.range, container)).toBe(false);
});

it("a message draft gives the agent's words back, and its line shows where it went", async () => {
  await page.viewport(1280, 900);
  const name = "message-draft";
  const history = threadWithHistory(name, 1);
  const { messageId: _, ...base } = history.items[0] as Extract<
    (typeof history.items)[number],
    { type: "user_message" }
  >;
  const draft = {
    ...base,
    type: "comma_draft" as const,
    id: TurnItemId.make("comma-draft:elena"),
    ordinal: 2,
    conversationId: "conversation",
    draftId: "draft",
    draftUpdatedAt: 1,
    platform: "gmail" as const,
    recipientName: "Elena Ruiz",
    recipientAddress: "elena@pier17.example",
    subject: "Floor plan",
    text: "Here is the plan.",
    attachments: [],
    url: "https://comma.test/c/conversation",
    draftStatus: "open" as const,
  };
  const withDraft = (change: object) => ({
    ...history,
    items: [...history.items, { ...draft, ...change }],
  });
  using _environment = installFakeEnvironment([withDraft({})], { acceptCommands: true });
  using _history = answerRpc(WS_METHODS.forkCommaDraftHistory, () =>
    Effect.succeed({
      messages: [
        { id: "1", sender: "Elena Ruiz", text: "Can you send the plan?", at: 1_000 },
        { id: "2", sender: "Elena Ruiz", text: "I need it by 2.", at: 2_000 },
      ].map(({ at, ...message }) => ({
        ...message,
        isFromMe: false,
        sentAt: at,
        attachments: [],
      })),
    }),
  );
  const acts: ForkCommaDraftActInput[] = [];
  using _act = answerRpc(WS_METHODS.forkCommaDraftAct, (payload) => {
    acts.push(payload as ForkCommaDraftActInput);
    return Effect.succeed({ outcome: "sent" });
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${name}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  const conversation = page.getByRole("button", { name: "Conversation" });
  await expect.element(conversation, { timeout: 5_000 }).toBeVisible();
  await vi.waitFor(() => expect(conversation.element().textContent).toContain("I need it by 2."));
  const message = page.getByLabelText("Message to Elena Ruiz");
  const undo = page.getByRole("button", { name: "Undo edits" });
  await expect.element(undo).not.toBeInTheDocument();
  await message.fill("Here is the new plan.");
  await settled();
  await userEvent.click(undo);
  await expect.element(message).toHaveValue("Here is the plan.");
  await expect.element(undo).not.toBeInTheDocument();
  expect(acts).toEqual([]);

  await userEvent.click(message);
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await inboxSession.flush();
  await vi.waitFor(() =>
    expect(acts).toMatchObject([{ expected: { draftUpdatedAt: 1 }, action: { type: "send" } }]),
  );
  const logos = () => page.getByRole("img", { name: "Gmail" }).all().length;
  updateFakeThread(
    withDraft({ draftStatus: "sent", draftDelivery: { state: "sent", at: 3_000, attempt: 1 } }),
  );
  await settled();
  await userEvent.click(page.getByRole("button", { name: "View message" }));
  await expect.element(page.getByText("I need it by 2.")).toBeVisible();
  await expect.element(page.getByText("Here is the plan.")).toBeVisible();
  expect(logos()).toBe(1);

  const closed = [
    ["Sending…", { draftStatus: "sent", draftDelivery: { state: "sending", at: 3_000 } }],
    [/^Sent /, { draftStatus: "sent", draftDelivery: { state: "sent", at: 3_000 } }],
    [/^Delivered /, { draftStatus: "sent", draftDelivery: { state: "delivered", at: 3_000 } }],
    [/^Couldn't confirm/, { draftStatus: "sent", draftDelivery: { state: "unknown", at: 3_000 } }],
    ["Discarded", { draftStatus: "discarded" }],
    ["You replied in Gmail", { draftStatus: "discarded", repliedAt: 3_000 }],
    ["Replaced by a newer draft", { draftStatus: "superseded" }],
    ["No longer needed", { forkSettledAs: "No longer needed" }],
  ] as const;
  await userEvent.click(page.getByRole("button", { name: "Hide" }));
  for (const [label, change] of closed) {
    updateFakeThread(withDraft(change));
    await expect.element(page.getByText(label)).toBeVisible();
    expect(logos(), String(label)).toBe(1);
  }
});

it("an editable email draft lets the user edit To, Cc, Subject and Body, validates recipients, and sends them", async () => {
  await page.viewport(1280, 900);
  const name = "editable-email-draft";
  const history = threadWithHistory(name, 1);
  const { messageId: _, ...base } = history.items[0] as Extract<
    (typeof history.items)[number],
    { type: "user_message" }
  >;
  const draft = {
    ...base,
    type: "comma_draft" as const,
    id: TurnItemId.make("comma-draft:fletch"),
    ordinal: 2,
    conversationId: "gmail:new:fletch",
    draftId: "r-fletch-1",
    draftUpdatedAt: 1,
    platform: "gmail" as const,
    recipientName: "James Agent",
    recipientAddress: "james@agency.example",
    fromAccount: "milad@afternoonumbrellafriends.com",
    to: ["james@agency.example"],
    cc: [],
    subject: "Umbrella Weekend 2027",
    text: "Hi Dave, checking avails for UW27.",
    attachments: [],
    url: "https://mail.google.com/mail/u/0/#drafts?compose=r-fletch-1",
    draftStatus: "open" as const,
  };
  const withDraft = (change: object) => ({
    ...history,
    items: [...history.items, { ...draft, ...change }],
  });
  using _environment = installFakeEnvironment([withDraft({})], { acceptCommands: true });
  const historyCalls: unknown[] = [];
  using _history = answerRpc(WS_METHODS.forkCommaDraftHistory, (payload) => {
    historyCalls.push(payload);
    return Effect.succeed({ messages: [] });
  });
  const acts: ForkCommaDraftActInput[] = [];
  using _act = answerRpc(WS_METHODS.forkCommaDraftAct, (payload) => {
    const input = payload as ForkCommaDraftActInput;
    acts.push(input);
    if (input.action.type !== "save") return Effect.succeed({ outcome: "sent" });
    const draftUpdatedAt = acts.length + 1;
    updateFakeThread(
      withDraft({
        text: input.action.text,
        ...(input.action.subject !== undefined ? { subject: input.action.subject } : {}),
        ...(input.action.to !== undefined ? { to: input.action.to } : {}),
        ...(input.action.cc !== undefined ? { cc: input.action.cc } : {}),
        draftUpdatedAt,
        kept: "edited",
      }),
    );
    return Effect.succeed({
      outcome: "saved",
      savedVersion: { draftId: draft.draftId, draftUpdatedAt },
    });
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${name}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  await expect.element(page.getByText("milad@afternoonumbrellafriends.com")).toBeVisible();
  await expect.element(page.getByRole("link", { name: "Open in Gmail" })).toBeVisible();
  expect(historyCalls).toHaveLength(0);

  const toField = page.getByLabelText("To");
  const subjectField = page.getByLabelText("Subject");
  const sendBtn = page.getByRole("button", { name: /^Send/ });
  await expect.element(toField).toHaveValue("james@agency.example");
  await expect.element(sendBtn).toHaveTextContent("Send to james@agency.example");

  // Invalid address blocks Send and shows an alert.
  await toField.fill("not-an-email");
  await expect.element(page.getByText("Check recipient address: not-an-email")).toBeVisible();
  await expect.element(sendBtn).toBeDisabled();

  // Switch recipient to Dave, open Cc, edit Subject, and send.
  await toField.fill("Dave <dave@agency.example>");
  await expect.element(sendBtn).toHaveTextContent("Send to Dave");
  // It opened by itself, so the first moment takes no press.
  await settled();
  await userEvent.click(page.getByRole("button", { name: "+ Cc" }));
  const ccField = page.getByLabelText("Cc");
  await ccField.fill("team@afternoonumbrellafriends.com");
  await subjectField.fill("The Trip — Umbrella Weekend 2027");
  await userEvent.click(sendBtn);
  await expect.element(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  expect(acts).toEqual([]);
  await inboxSession.flush();

  await vi.waitFor(() =>
    expect(acts.at(-1)).toMatchObject({
      action: {
        type: "send",
        to: ["Dave <dave@agency.example>"],
        cc: ["team@afternoonumbrellafriends.com"],
        subject: "The Trip — Umbrella Weekend 2027",
        text: "Hi Dave, checking avails for UW27.",
      },
    }),
  );
  // The next test presses at once.
  await settled();
});

it("a new-thread iMessage draft shows recipient, new-thread indicator, skips history, and shows delivery failures", async () => {
  await page.viewport(1280, 900);
  const name = "new-thread-imessage-draft";
  const history = threadWithHistory(name, 1);
  const { messageId: _, ...base } = history.items[0] as Extract<
    (typeof history.items)[number],
    { type: "user_message" }
  >;
  const draft = {
    ...base,
    type: "comma_draft" as const,
    id: TurnItemId.make("comma-draft:nozu"),
    ordinal: 2,
    conversationId: "new:imessage:+18055550199",
    draftId: "draft-new-1",
    draftUpdatedAt: 1,
    platform: "imessage" as const,
    recipientName: "(805) 555-0199",
    recipientAddress: "(805) 555-0199",
    newConversation: true,
    text: "Yo want to play Umbrella Weekend?",
    attachments: [],
    url: "https://comma.test/new-chat?draftId=draft-new-1",
    draftStatus: "open" as const,
  };
  const withDraft = (change: object) => ({
    ...history,
    items: [...history.items, { ...draft, ...change }],
  });
  using _environment = installFakeEnvironment([withDraft({})], { acceptCommands: true });
  let historyCalls = 0;
  using _history = answerRpc(WS_METHODS.forkCommaDraftHistory, () => {
    historyCalls += 1;
    return Effect.succeed({ messages: [] });
  });
  const acts: ForkCommaDraftActInput[] = [];
  using _act = answerRpc(WS_METHODS.forkCommaDraftAct, (payload) => {
    const input = payload as ForkCommaDraftActInput;
    acts.push(input);
    if (input.action.type === "save") {
      const draftUpdatedAt = acts.length + 1;
      updateFakeThread(withDraft({ text: input.action.text, draftUpdatedAt, kept: "edited" }));
      return Effect.succeed({
        outcome: "saved",
        savedVersion: { draftId: draft.draftId, draftUpdatedAt },
      });
    }
    if (input.action.type === "discard") {
      updateFakeThread(withDraft({ draftStatus: "discarded" }));
      return Effect.succeed({ outcome: "discarded" });
    }
    return Effect.succeed({ outcome: "sent" });
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${name}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  await expect.element(page.getByText("(805) 555-0199")).toBeVisible();
  expect(page.getByText("(805) 555-0199").all()).toHaveLength(1);
  await expect.element(page.getByText("New thread")).toBeVisible();
  await expect
    .element(page.getByText("Send starts a new thread via iMessage or SMS."))
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Conversation" })).not.toBeInTheDocument();
  expect(historyCalls).toBe(0);

  const message = page.getByLabelText("Message to (805) 555-0199");
  await expect.element(page.getByRole("button", { name: /^Send/ })).toBeEnabled();
  await userEvent.click(message);
  await message.fill("Yo! Want to play Umbrella Weekend?");
  await expect.element(message).toHaveValue("Yo! Want to play Umbrella Weekend?");
  await userEvent.click(page.getByTestId("composer-editor"));
  await vi.waitFor(() => expect(acts).toHaveLength(1));
  await userEvent.click(page.getByRole("button", { name: "Undo edits" }));
  await vi.waitFor(() => expect(acts).toHaveLength(2));
  await expect.element(message).toHaveValue("Yo want to play Umbrella Weekend?");

  updateFakeThread(
    withDraft({
      draftStatus: "open",
      draftDelivery: {
        state: "failed",
        at: 2_000,
        attempt: 1,
        reason: "Invalid phone number or email",
      },
    }),
  );
  await expect
    .element(page.getByText("This wasn't sent. That phone number or email isn't valid."))
    .toBeVisible();

  await userEvent.click(page.getByRole("button", { name: "Discard" }));
  await vi.waitFor(() => expect(acts.at(-1)?.action.type).toBe("discard"));
  await expect.element(page.getByText("Discarded")).toBeVisible();
});

it("the second click of a double click on an answer never sends the draft that opens next", async () => {
  const thread = threadWithHistory("double-click", 1);
  const { messageId: _message, ...item } = thread.items[0] as Record<string, unknown>;
  const about = { threadId: thread.id, botId: "bot", createdAt: "2026-01-01T00:00:00.000Z" };
  using _list = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({
      rows: [
        {
          ...about,
          key: "question",
          title: "Hold the rooftop",
          type: "question",
          version: "1",
          category: "decision",
          due: "2020-01-01",
        },
        { ...about, key: "draft", title: "Reply to Erin", type: "draft", category: "message" },
      ],
      updates: [],
      more: 0,
    } as never),
  );
  using _item = answerRpc(WS_METHODS.forkInboxItem, ({ key }) =>
    Effect.succeed({
      responseCapability: "message",
      item:
        key === "draft"
          ? {
              ...item,
              id: "draft",
              type: "comma_draft",
              conversationId: "conversation",
              draftId: "draft",
              draftUpdatedAt: 1,
              platform: "gmail",
              recipientName: "Erin",
              recipientAddress: "erin@example.com",
              text: "See you Friday.",
              attachments: [],
              url: "https://example.com",
              draftStatus: "open",
            }
          : {
              ...item,
              id: "question",
              type: "user_input_request",
              requestId: "question",
              status: "waiting",
              completedAt: null,
              responseMode: "message",
              questions: [
                {
                  id: "hold",
                  header: "Hold",
                  question: "Should I hold it?",
                  forkRevision: 1,
                  options: [
                    { label: "Hold it", description: "I'll ask the venue." },
                    { label: "Not now", description: "I'll release it." },
                  ],
                },
              ],
            },
    } as never),
  );
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1280, 800);
  await using _app = await openApp("/bots/questions");
  const waiting = () => appAtomRegistry.get(inboxSession.stateAtom).pending.map(({ kind }) => kind);
  /** Clicks, and hands back the guard's own timer, so that no clock decides when the guard ends. */
  const clickHoldingGuard = (button: ReturnType<typeof page.getByRole>) => {
    const schedule = window.setTimeout;
    const held: (() => void)[] = [];
    using _timers = stubGlobal(
      "setTimeout",
      (run: () => void, delay?: number, ...rest: unknown[]) =>
        delay === INBOX_SETTLE_MS ? held.push(run) : schedule(run, delay, ...rest),
    );
    (button.element() as HTMLElement).click();
    expect(held).toHaveLength(1);
    return held[0]!;
  };
  // The app keeps the list an earlier test read.
  await refreshForkInbox(ENVIRONMENT_ID);
  await page.getByRole("button", { name: /^Hold the rooftop/ }).click();
  await page.getByRole("button", { name: /^Hold it/ }).click();
  const answer = page.getByRole("button", { name: "Send reply" });
  await expect.element(answer).toBeEnabled();
  const endGuard = clickHoldingGuard(answer);

  const send = page.getByRole("button", { name: /^Send to Erin/ });
  await expect.element(send).toBeVisible();
  (send.element() as HTMLElement).click();
  expect(waiting()).toEqual(["answer"]);

  endGuard();
  // Ended by hand too, so it holds back no click of another test.
  clickHoldingGuard(send)();
  expect(waiting()).toEqual(["answer", "send"]);
});

it("the Inbox page answers on the reply box, as a thread does", async () => {
  const thread = threadWithHistory("inbox-answers", 1);
  const { messageId: _message, ...item } = thread.items[0] as Record<string, unknown>;
  const asked = {
    slot: { title: "Fill the support slot", options: ["Leila", "Nobody"], forkFacts: {} },
    price: { title: "Set the door price", options: ["Thirty", "Forty"] },
    code: {
      title: "Ship the checkout fix",
      options: ["Ship it", "Not yet"],
      forkFacts: { pullRequest: { host: "github.com", repository: "a/b", number: 1, ships: [] } },
    },
  };
  type Key = keyof typeof asked;
  using _list = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({
      rows: Object.entries(asked).map(([key, { title }], index) => ({
        threadId: thread.id,
        botId: "bot",
        createdAt: "2026-01-01T00:00:00.000Z",
        due: `2020-01-0${index + 1}`,
        key: `fork:inbox:${key}`,
        title,
        type: "question",
        version: "1",
        category: "decision",
      })),
      updates: [],
      more: 0,
    } as never),
  );
  using _item = answerRpc(WS_METHODS.forkInboxItem, ({ key: id }) => {
    const key = String(id).replace("fork:inbox:", "");
    return Effect.succeed({
      responseCapability: "message",
      talks: true,
      item: {
        ...item,
        id: key,
        type: "user_input_request",
        requestId: id,
        status: "waiting",
        completedAt: null,
        responseMode: "message",
        questions: [
          {
            id: "decision-1",
            header: `About ${key}`,
            question: `What about ${key}?`,
            forkContext: `Context of ${key}.`,
            forkRevision: 1,
            ...asked[key as Key],
            options: asked[key as Key].options.map((label) => ({ label, description: label })),
          },
        ],
      },
    } as never);
  });
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1280, 800);
  await using _app = await openApp("/bots/questions");
  await refreshForkInbox(ENVIRONMENT_ID);
  const session = () => appAtomRegistry.get(inboxSession.stateAtom);
  // The session outlives a test, so only this thread's count.
  const answers = () =>
    [...session().submitted]
      .filter(([version]) => version.includes(thread.id))
      .flatMap(([, sent]) => sent.answers ?? []);
  const option = (label: string) => page.getByRole("button", { name: new RegExp(`^${label}`) });
  const send = page.getByRole("button", { name: "Send reply" });
  const write = async (words: string) => {
    await userEvent.click(page.getByTestId("composer-editor"));
    await userEvent.keyboard(words);
  };

  await page.getByRole("button", { name: /^Fill the support slot/ }).click();
  await expect.element(page.getByText("What about slot?")).toBeVisible();
  // A short context is the page's to show, not the box's as well.
  expect(page.getByText("Context of slot.").elements()).toHaveLength(1);
  await expect.element(send).toBeDisabled();
  await option("Leila").click();
  await option("Leila").click();
  await expect.element(send).toBeDisabled();
  await option("Leila").click();
  await write("For hour");
  await userEvent.keyboard("{ArrowLeft>4/}an ");
  await expect.element(page.getByTestId("composer-editor")).toHaveTextContent("For an hour");
  await expect.element(option("Leila")).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByRole("button", { name: "Clear Leila" })).toBeVisible();
  await send.click();
  await expect.element(page.getByText("What about price?")).toBeVisible();
  expect(answers()).toEqual([{ "decision-1": "Leila\n\nFor an hour" }]);

  await settled();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect.element(option("Leila")).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByTestId("composer-editor")).toHaveTextContent("For an hour");
  expect(answers()).toEqual([]);

  await settled();
  await page.getByRole("button", { name: /^Set the door price/ }).click();
  await option("Forty").click();
  await send.click();
  await expect.element(page.getByText("What about code?")).toBeVisible();
  expect(answers()).toEqual([{ "decision-1": "Forty" }]);

  // Words never approve a pull request.
  await settled();
  await write("Rename it first");
  await option("Ship it").click();
  await expect
    .element(page.getByText("Only your words go out. Ship it is not sent."))
    .toBeVisible();
  await send.click();
  await vi.waitFor(() => expect(session().outgoing.at(-1)?.text).toBe("Rename it first"));
  expect(answers()).toEqual([{ "decision-1": "Forty" }]);
  // The window outlives a test too, and would hold back the first click of the next one.
  await settled();
});

it("an answered update is read once it opens, and keeps its place until something else is open", async () => {
  const thread = threadWithHistory("answered-update", 1);
  const about = { threadId: thread.id, botId: "bot" };
  const answered = {
    ...about,
    id: "money",
    text: "The money arrived",
    at: "2020-01-01T00:00:00.000Z",
    talk: { id: "update:money", news: "changed" },
  };
  const others = ["The rig is up", "The recap is cut"].map((text, index) => ({
    ...about,
    id: `other-${index}`,
    text,
    // Good to know holds the last three days.
    at: new Date(performance.timeOrigin - index * 60_000).toISOString(),
  }));
  let list: readonly object[] = [answered, ...others];
  using _list = answerRpc(WS_METHODS.forkInboxList, () =>
    Effect.succeed({ rows: [], updates: list, more: 0 } as never),
  );
  using _item = answerRpc(WS_METHODS.forkInboxItem, () => Effect.succeed({ item: null } as never));
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1280, 800);
  await using _app = await openApp("/bots/questions");
  await refreshForkInbox(ENVIRONMENT_ID);
  const titles = () =>
    Array.from(
      document.querySelectorAll("[data-testid=inbox-list] [data-inbox-line]"),
      (line) => line.querySelector("[dir=auto]")?.textContent,
    );
  await page.getByRole("button", { name: /^The money arrived/ }).click();
  const seen = () =>
    dispatchedCommands().filter((command) => JSON.stringify(command).includes('"type":"seen"'));
  await vi.waitFor(() => expect(JSON.stringify(seen())).toContain('"requestId":"update:money"'));

  // Under the pointer nothing in the list moves, so it has to be somewhere else.
  const point = (name: string) => userEvent.hover(page.getByRole("heading", { name }));
  await point("The money arrived");
  const late = {
    ...others[1]!,
    id: "late",
    text: "The doors open late",
    at: "2020-01-02T00:00:00.000Z",
  };
  list = [
    { ...answered, talk: { id: "update:money" } },
    ...others,
    { ...late, talk: { id: "update:late", news: "changed" } },
  ];
  await refreshForkInbox(ENVIRONMENT_ID);
  await vi.waitFor(() =>
    expect(titles()).toEqual([
      "The doors open late",
      "The money arrived",
      "The rig is up",
      "The recap is cut",
    ]),
  );
  expect(seen()).toHaveLength(1);

  // Older than what is good to know, it goes to the quiet ones.
  await page.getByRole("button", { name: /^The rig is up/ }).click();
  await point("The rig is up");
  await vi.waitFor(() =>
    expect(titles()).toEqual(["The doors open late", "The rig is up", "The recap is cut"]),
  );
});

const words = (what: string) => `${what} has more to say about it. `.repeat(160);
it.each([
  ["long context and short options", words("The context"), undefined],
  ["short context and tall options", "Look at both.", words("The option")],
  ["long context and tall options", words("The context"), words("The option")],
])("scrolls the question, %s as one, and shows what a key picked", async (_, context, preview) => {
  const name = `one-scroll-${context.length}-${preview?.length ?? 0}`;
  const thread = threadAsking(name, 1);
  const asked = thread.items.at(-1) as Extract<
    (typeof thread.items)[number],
    { type: "user_input_request" }
  >;
  const options = ["Cards", "List"].map((label) => ({ label, description: "One way", preview }));
  const questions = [{ ...asked.questions[0]!, forkContext: context, options }];
  using _environment = installFakeEnvironment(
    [{ ...thread, items: [...thread.items.slice(0, -1), { ...asked, questions }] } as never],
    { acceptCommands: true },
  );
  for (const width of [1440, 560]) {
    await page.viewport(width, 900);
    await using _app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
    await expect.element(openRequest("Fee")).toBeVisible();
    await settled();
    const card = document.querySelector<HTMLElement>("[data-fork-answer-panel]")!;
    const scrolls = Array.from(card.querySelectorAll<HTMLElement>("*")).filter(
      (one) =>
        one.scrollHeight > one.clientHeight + 1 &&
        ["auto", "scroll"].includes(getComputedStyle(one).overflowY),
    );
    expect(scrolls).toHaveLength(1);
    const [area] = scrolls;
    // Its header and the reply box are around it, and everything else is in it.
    expect(area!.contains(openRequest("Fee").element())).toBe(false);
    expect(area!.textContent).toContain("Fee, version 1?");
    expect(area!.textContent).toContain(context.slice(0, 20));
    const inView = (label: string) => {
      const { top, bottom } = page
        .getByRole("button", { name: new RegExp(`^${label} One way`) })
        .element()
        .getBoundingClientRect();
      const box = area!.getBoundingClientRect();
      return top >= box.top && bottom <= box.bottom;
    };
    expect(inView("List")).toBe(false);
    await userEvent.click(editor);
    await userEvent.keyboard("{Alt>}2{/Alt}");
    await vi.waitFor(() => expect(inView("List")).toBe(true));
    await userEvent.keyboard("{Alt>}1{/Alt}");
    await vi.waitFor(() => expect(inView("Cards")).toBe(true));
    // Nothing was sent, and the next width starts with nothing picked.
    await userEvent.keyboard("{Alt>}1{/Alt}");
    expect(sent()).toEqual([]);
  }
});

it("a thread's card ships by its own button, and never with words still in the composer", async () => {
  const name = "thread-ships";
  const asking = threadAsking(name, 1);
  const asked = asking.items.at(-1) as Extract<
    (typeof asking.items)[number],
    { type: "user_input_request" }
  >;
  const question = {
    ...asked.questions[0]!,
    options: ["Ship today", "Not yet"].map((label) => ({ label, description: label })),
    forkFacts: {
      pullRequest: { repository: "larkspur/shop", number: 212, ships: ["Ship today"] },
    },
  };
  using _environment = installFakeEnvironment(
    [{ ...asking, items: [...asking.items.slice(0, -1), { ...asked, questions: [question] }] }],
    { acceptCommands: true },
  );
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  await expect.element(openRequest("Pull requests")).toBeVisible();
  await settled();
  const ship = page.getByRole("button", { name: "Ship today", exact: true });
  await expect.element(ship).toBeEnabled();
  await expect.element(page.getByRole("button", { name: /^Not yet/ })).toBeVisible();

  await userEvent.click(editor);
  await userEvent.keyboard("Only after the sale");
  await expect.element(ship).toBeDisabled();
  await expect.element(page.getByText("Send or clear your message first")).toBeVisible();

  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
  await userEvent.click(ship);
  inboxSession.flush();
  await expect
    .poll(sent)
    .toMatchObject([{ type: "runtime-request.respond", answers: { [question.id]: "Ship today" } }]);
});
