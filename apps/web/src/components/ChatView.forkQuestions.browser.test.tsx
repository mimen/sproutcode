import "./forkSidebarRows.testkit";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ForkCommaDraftActInput } from "@t3tools/contracts/forkCommaDrafts";
import { ForkInboxReadError } from "@t3tools/contracts/forkInboxList";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { INBOX_SETTLE_MS, isInboxSettling } from "~/components/inbox/inboxClicks";
import { collectThreadFindRanges, revealFolded } from "~/components/chat/threadFindHighlights";
import { inboxSession } from "~/components/inbox/inboxSession";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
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
const openRequest = (topic: string) =>
  page.getByRole("button", { name: `Show ${topic} in the chat`, exact: true });

function threadAsking(
  name: string,
  version: number,
  answer?: string,
  overrides?: {
    readonly header?: string;
    readonly question?: string;
    readonly forkContext?: string;
  },
) {
  const thread = threadWithHistory(name, 1);
  const { messageId: _, ...base } = thread.items[0] as Extract<
    (typeof thread.items)[number],
    { type: "user_message" }
  >;
  const requestId = RuntimeRequestId.make(`fork:inbox:${name}:0`);
  const question = {
    id: `decision-${version}`,
    header: overrides?.header ?? "Fee",
    question: overrides?.question ?? `Fee, version ${version}?`,
    options: [{ label: "Fifteen", description: "Low" }],
    forkRevision: version,
    forkContext: overrides?.forkContext ?? "The fee is open.\n\nThe budget holds twenty.",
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
  // The thread opens on its chat, and the button beside the composer opens the question.
  await userEvent.click(page.getByRole("button", { name: /^Open the first of/ }), {
    timeout: 5_000,
  });
  await expect.element(openRequest("Fee")).toBeVisible();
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
const choice = page.getByRole("button", { name: /Fifteen/ });
const passage = (topic: string) =>
  document.querySelector(`[data-fork-request$=":${topic}"]`)?.textContent ?? "";
const settled = () => expect.poll(() => isInboxSettling(window)).toBe(false);
const stored = () => Object.values(localStorage).join("\n");
const sent = () =>
  dispatchedCommands().filter(
    ({ type }) => type === "runtime-request.respond" || type === "message.dispatch",
  );

/** A thread asking about each topic, open on its chat, where a pick waits for Send. */
async function openAsking(name: string, topics: readonly string[]) {
  await page.viewport(1440, 900);
  const asking = threadAskingAbout(name, topics);
  const environment = installFakeEnvironment([asking.thread], { acceptCommands: true });
  const app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  __setClientSettingsForTests({ ...getClientSettings(), forkSendOnPick: false });
  await expect.element(page.getByText(`Answer 0 for ${name}.`)).toBeVisible();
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
  await userEvent.keyboard("{Escape}");
  await expect.element(editor).toHaveTextContent("For later");
  await expect.element(openRequest("Fee")).not.toBeInTheDocument();

  await userEvent.keyboard("{ControlOrMeta>}{Alt>}r{/Alt}{/ControlOrMeta}");
  await expect.element(openRequest("Fee")).toBeVisible();
  await expect.element(choice).toHaveAttribute("aria-pressed", "true");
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

  // Words beside a choice go out with it, and the panel says so first.
  await userEvent.click(editor);
  await userEvent.keyboard("From May on");
  await expect.element(page.getByText("Your words go out with Fifteen")).toBeVisible();
  await userEvent.click(send);
  await expect.element(openRequest("Venue")).toBeVisible();
  inboxSession.flush();
  await vi.waitFor(() =>
    expect(sent()).toMatchObject([{ requestId, answers: { Fee: "Fifteen\n\nFrom May on" } }]),
  );
});

it("typed words leave a request open with its agent, whose reply brings it back", async () => {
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
  const answered = (messages: object[], state: object) =>
    updateFakeThread({
      ...thread,
      items: thread.items.map((item) =>
        item.id === venue.id
          ? { ...item, forkTalk: { id: venue.requestId, messages, ...state } }
          : item,
      ),
    } as typeof thread);
  const { messageId } = sent()[0] as unknown as { messageId: string };
  const mine = { ...said, id: messageId, from: "user", text: "Is the roof covered" };
  answered([mine], { waitingSince: said.at });
  await vi.waitFor(() => expect(passage("Venue")).toContain("Working for"));
  await expect
    .element(page.getByRole("button", { name: /^Open the first/ }))
    .not.toBeInTheDocument();
  answered([mine, { ...said, id: "theirs", from: "bot", text: "Only the stage is." }], {
    news: "replied",
  });
  await expect.element(page.getByText("Only the stage is.")).toBeInTheDocument();
  await settled();
  await userEvent.click(page.getByRole("button", { name: /^Open the first of 1/ }));
  await expect.element(openRequest("Venue")).toBeVisible();
});

it("the Requests box lists what the thread asks, goes to each, and hands over to the composer", async () => {
  await page.viewport(1440, 900);
  const name = "requests-box";
  const { asks, thread } = threadAskingAbout(name, ["Fee", "Venue"]);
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
  // Three of the four: the last belongs to another thread.
  await expect.poll(() => box.getByRole("button").elements().length, { timeout: 5_000 }).toBe(3);

  const inView = (topic: string) => {
    const passage = document.querySelector(`[data-fork-request$=":${topic}"]`);
    const top = passage?.getBoundingClientRect().top ?? -1;
    return top >= 0 && top < 900;
  };
  await userEvent.click(box.getByRole("button", { name: /Pick the venue/ }));
  await expect.element(openRequest("Venue")).toBeVisible();
  await vi.waitFor(() => expect([inView("Fee"), inView("Venue")]).toEqual([false, true]));
  await userEvent.click(box.getByRole("button", { name: /Settle the fee/ }));
  await expect.element(openRequest("Fee")).toBeVisible();
  await vi.waitFor(() => expect(inView("Fee")).toBe(true));

  await page.viewport(900, 900);
  await expect.element(box).not.toBeInTheDocument();
  // The whole list is still within reach: the third is only in the Inbox.
  await userEvent.click(page.getByRole("button", { name: "Previous request" }));
  await expect.element(page.getByRole("link", { name: "Open in Inbox" })).toBeVisible();
  await page.viewport(1440, 900);
  await userEvent.click(box.getByRole("button", { name: /Read the report/ }));
  await userEvent.click(page.getByRole("link", { name: "Open in Inbox" }));
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/bots/questions"));
});

it("a bot's item that was never in the chat is read, drawn at its end and answered there", async () => {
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
        forkFacts: { confirm: false },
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

  await userEvent.click(line);
  await expect.element(page.getByText("Nobody has opened it since August.")).toBeVisible();
  await expect.element(openRequest("Renewal")).toBeVisible();
  // Going back to the chat leaves it there, and asked or not it is one row.
  await userEvent.click(page.getByRole("button", { name: "Back to the chat" }));
  expect(rows()).toHaveLength(1);
  await userEvent.click(line);
  await userEvent.click(page.getByRole("button", { name: /Fifteen/ }));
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

it("an answered context folds and find opens it, while open ones and what replaced them show in full", async () => {
  await page.viewport(1440, 900);
  const name = "folded-contexts";
  const { asks, thread } = threadAskingAbout(name, ["Fee", "Venue"]);
  const [fee, venue] = asks.map(({ item }) => item) as [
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
  const later = "2030-01-01T00:00:00.000Z";
  const rewritten = {
    ...venue,
    forkPriorQuestions: [{ ...venue.questions[0]!, forkContext: long("The barn has no heating.") }],
    questions: [
      {
        ...venue.questions[0]!,
        id: "Venue-2",
        question: "Book the loft?",
        forkRevision: 2,
        forkContext: long("The loft has heating."),
        forkAuthor: { driver: "codex", at: later } as never,
      },
    ],
  };
  using _environment = installFakeEnvironment(
    [
      {
        ...thread,
        items: [...thread.items.slice(0, 2), answered, rewritten],
        runtimeRequests: thread.runtimeRequests.slice(1),
      },
    ],
    { acceptCommands: true },
  );
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${name}`);
  const passage = (topic: string) =>
    document.querySelector<HTMLElement>(`[data-fork-request$=":${topic}"]`)!;
  const more = (of: Element) =>
    [...of.querySelectorAll("button")].filter(({ textContent }) => textContent === "Show more");
  await vi.waitFor(() => expect(more(passage("Fee"))).toHaveLength(1));
  expect(passage("Fee").offsetHeight).toBeLessThan(260);
  expect(passage("Fee").textContent).toContain("You chose Fifteen");

  // The old decision stays where it was, folded. The new one is open, so it never folds.
  const replaced = document.querySelector<HTMLElement>("[data-fork-replaced]")!;
  expect(replaced.textContent).toContain("Replaced");
  expect(more(replaced)).toHaveLength(1);
  expect(replaced.compareDocumentPosition(passage("Venue"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(more(passage("Venue"))).toHaveLength(0);
  expect(passage("Venue").offsetHeight).toBeGreaterThan(260);

  const container = document.body;
  const [match] = collectThreadFindRanges(container, "The deposit is a hundred");
  expect(revealFolded(match!.range, container)).toBe(true);
  await expect.poll(() => passage("Fee").querySelector("[data-thread-find-fold]")).toBeNull();
  expect(revealFolded(match!.range, container)).toBe(false);
});

it("a message draft saves edits, gives the agent's words back, and shows where it went", async () => {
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
    const input = payload as ForkCommaDraftActInput;
    acts.push(input);
    if (input.action.type !== "save") return Effect.succeed({ outcome: "sent" });
    const draftUpdatedAt = acts.length + 1;
    updateFakeThread(withDraft({ text: input.action.text, draftUpdatedAt, kept: "edited" }));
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

  const conversation = page.getByRole("button", { name: "Conversation" });
  await expect.element(conversation, { timeout: 5_000 }).toBeVisible();
  await vi.waitFor(() => expect(conversation.element().textContent).toContain("I need it by 2."));
  const message = page.getByLabelText("Message to Elena Ruiz");
  const undo = page.getByRole("button", { name: "Undo edits" });
  await expect.element(undo).not.toBeInTheDocument();
  const logos = () => page.getByRole("img", { name: "Gmail" }).all().length;
  expect(logos()).toBe(1);
  await message.fill("Here is the new plan.");
  await userEvent.click(page.getByTestId("composer-editor"));
  await vi.waitFor(() => expect(acts).toHaveLength(1));

  // Comma has the user's words by now, and Undo still knows the agent's.
  await userEvent.click(undo);
  await vi.waitFor(() =>
    expect(acts).toMatchObject([
      { expected: { draftUpdatedAt: 1 }, action: { type: "save", text: "Here is the new plan." } },
      { expected: { draftUpdatedAt: 2 }, action: { type: "save", text: "Here is the plan." } },
    ]),
  );
  await expect.element(message).toHaveValue("Here is the plan.");
  await expect.element(undo).not.toBeInTheDocument();

  await userEvent.click(message);
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await vi.waitFor(() =>
    expect(acts[2]).toMatchObject({ expected: { draftUpdatedAt: 3 }, action: { type: "send" } }),
  );
  updateFakeThread(
    withDraft({ draftStatus: "sent", draftDelivery: { state: "sent", at: 3_000, attempt: 1 } }),
  );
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
        key,
        title,
        type: "question",
        version: "1",
        category: "decision",
      })),
      updates: [],
      more: 0,
    } as never),
  );
  using _item = answerRpc(WS_METHODS.forkInboxItem, ({ key }) =>
    Effect.succeed({
      responseCapability: "message",
      talks: true,
      item: {
        ...item,
        id: key,
        type: "user_input_request",
        requestId: key,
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
            forkFacts: { confirm: false },
            ...asked[key as Key],
            options: asked[key as Key].options.map((label) => ({ label, description: label })),
          },
        ],
      },
    } as never),
  );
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
  await write("For an hour");
  await expect.element(page.getByText("Your words go out with Leila")).toBeVisible();
  await send.click();
  await expect.element(page.getByText("What about price?")).toBeVisible();
  expect(answers()).toEqual([{ "decision-1": "Leila\n\nFor an hour" }]);

  await settled();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect.element(option("Leila")).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByTestId("composer-editor")).toHaveTextContent("For an hour");
  expect(answers()).toEqual([]);

  // Its agent said that a pick is enough.
  await settled();
  await page.getByRole("button", { name: /^Set the door price/ }).click();
  await option("Forty").click();
  await expect.element(page.getByText("What about code?")).toBeVisible();
  expect(answers()).toEqual([{ "decision-1": "Forty" }]);

  // Words never approve a pull request.
  await settled();
  await option("Ship it").click();
  await write("Rename it first");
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
    talk: { id: "update:money", news: "replied" },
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
    { ...late, talk: { id: "update:late", news: "replied" } },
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

it("renders double-escaped newlines in question context as real breaks and list items", async () => {
  const name = "question-escaped-newlines";
  const baseThread = threadAsking(name, 1, undefined, {
    header: "SproutCode release CI isolation",
    question: "How should we keep SproutCode branch checks from blocking main releases?",
    forkContext:
      "Right now `fork-release.yml` runs `Check` on label `i9-linux`, while `fork-check.yml` runs branch checks on label `fork-check`, which BOTH `desktop-wsl` and `i9` carry. Any branch push can take the i9 runner for 10 to 30 minutes and block `main` releases (run `52175900630` waited 37.6 minutes behind `burn-cfd646c8-patrol`).\\n\\nOptions to stop branch checks from blocking `main` releases:\\n- **Dedicate i9 runner to releases (no workflow edit, 1-minute config change).** Remove the `fork-check` label from `milads-i9-linux-sproutcode` (so `i9` handles only `Fork release` and `sync/upstream`, while `desktop-wsl` handles branch `Fork check` runs), OR add a second `fq`-wrapped step.\\n- **Route both workflows through `fq` (`--landing` for releases).** Make the runner call `fq run --landing --wait` for `fork-release` and `fq run --wait` for `fork-check`.\\n- **Add `cloud-burst` as a GitHub runner too.** Once the Tailscale key is in `Sol`, `fq burst` can run both `fq` jobs and branch CI on 16 dedicated AMD vCPUs / 64 GB RAM (keep `\\n` literal in code).\\n\\n**Recommendation:** Remove `fork-check` from the i9 runner right now (zero SproutCode PR needed, instant release isolation).",
  });
  const thread = {
    ...baseThread,
    items: baseThread.items.filter((item) => item.type !== "assistant_message"),
  };
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${name}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  const heading = page.getByRole("heading", { name: "SproutCode release CI isolation" });
  await expect.element(heading, { timeout: 5_000 }).toBeVisible();
  const card = heading.element().parentElement?.parentElement ?? document.body;
  const listItems = Array.from(card.querySelectorAll("li"));
  expect(listItems.length).toBeGreaterThanOrEqual(3);
  expect(listItems.some((item) => item.textContent?.includes("Dedicate i9 runner"))).toBe(true);
  expect(card.textContent).not.toContain("patrol).\\n\\nOptions");
  expect(card.textContent).toContain("keep \\n literal in code");
});
