import "./forkSidebarRows.testkit";
import { NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ClientSettings } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/components/ChatView";
import { inboxSession } from "~/components/inbox/inboxSession";
import type { createAppleSpeechVoiceInputPlatform } from "~/speech/browserVoiceInput";
import { chooseAudioDestination } from "~/speech/voiceConsent";
import { isInboxSettling } from "~/components/inbox/inboxClicks";
import {
  __setClientSettingsForTests,
  getClientSettings,
  updateClientSettings,
} from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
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
import { stubGlobal } from "../../test/render";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- The socket is the only fake layer under the real app.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

/** Holds images in preparation, and what is spoken until a test says it. */
const held = vi.hoisted(() => ({
  images: null as Promise<void> | null,
  speech: Promise.withResolvers<string>(),
}));
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Holds a real compression open, which has no other seam.
vi.mock(import("~/lib/imageCompression"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    prepareImageForAttachment: async (...args) => {
      await held.images;
      return actual.prepareImageForAttachment(...args);
    },
  };
});
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- A test browser has no speech engine to list.
vi.mock(import("~/speech/appleSpeech"), async (original) => ({
  ...(await original()),
  useAppleSpeechLocales: () => ["en-US"],
}));
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- A test browser has no microphone.
vi.mock(import("~/speech/browserVoiceInput"), async (original) => ({
  ...(await original()),
  createAppleSpeechVoiceInputPlatform: () =>
    ({
      recorder: {
        uri: "blob:speech",
        prepareToRecordAsync: async () => {},
        record() {},
        stop: async () => {},
      },
      transcriber: {
        prepare: async () => ({ locale: "en", transcribe: () => held.speech.promise }),
      },
      cancelRecording() {},
      deleteRecording() {},
    }) as unknown as ReturnType<typeof createAppleSpeechVoiceInputPlatform>,
}));

function acceptUploads(): Disposable {
  let uploads = 0;
  const mint = answerRpc(WS_METHODS.attachmentsCreateUploadUrl, () =>
    Effect.sync(() => ({
      attachmentId: `upload-${++uploads}`,
      relativeUrl: "/upload",
      expiresAt: 0,
    })),
  );
  const verify = answerRpc(WS_METHODS.assetsCreateUrl, () =>
    Effect.succeed({ relativeUrl: "/uploaded", expiresAt: 0 }),
  );
  const status = vi.spyOn(XMLHttpRequest.prototype, "status", "get").mockReturnValue(200);
  const send = vi.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(function (
    this: XMLHttpRequest,
  ) {
    queueMicrotask(() => this.dispatchEvent(new ProgressEvent("load")));
  });
  return {
    [Symbol.dispose]: () => {
      send.mockRestore();
      status.mockRestore();
      mint[Symbol.dispose]();
      verify[Symbol.dispose]();
    },
  };
}

function asking(
  name: string,
  topics: readonly string[],
  closed: readonly string[] = [],
  /** What one of the questions has beside the rest. */
  more: Readonly<Record<string, object>> = {},
) {
  const history = threadWithHistory(name, 1);
  const { messageId: _, ...base } = history.items[0] as Extract<
    (typeof history.items)[number],
    { type: "user_message" }
  >;
  const open = topics.filter((topic) => !closed.includes(topic));
  const requestId = (topic: string) => RuntimeRequestId.make(`fork:inbox:${name}:${topic}`);
  return {
    ...history,
    items: [
      ...history.items,
      ...topics.map((topic, index) => {
        const id = requestId(topic);
        const question = {
          id: topic,
          header: topic,
          question: `${topic}?`,
          options: [{ label: `${topic} yes`, description: "Go" }],
          forkRevision: 1,
          forkContext: `${topic}.\n\nMore about it.`,
          forkFacts: { confirm: false },
          ...more[topic],
        };
        const isOpen = open.includes(topic);
        return {
          ...base,
          type: "user_input_request" as const,
          id: TurnItemId.make(`item:${id}`),
          ordinal: index + 2,
          requestId: id,
          questions: [question],
          responseMode: "message" as const,
          status: isOpen ? ("waiting" as const) : ("completed" as const),
          ...(isOpen
            ? { completedAt: null }
            : {
                questionAnswer: {
                  requestId: id,
                  answers: { [topic]: `${topic} yes` },
                  attachmentsByQuestionId: {},
                  questionTextById: { [topic]: question.question },
                },
              }),
        };
      }),
    ],
    runtimeRequests: topics.map((topic) => ({
      id: requestId(topic),
      nodeId: NodeId.make(`node:${topic}`),
      providerTurnId: null,
      nativeRequestRef: null,
      kind: "user_input" as const,
      status: open.includes(topic) ? ("pending" as const) : ("resolved" as const),
      responseCapability: { type: "message" as const },
      createdAt: base.updatedAt,
      resolvedAt: open.includes(topic) ? null : base.updatedAt,
    })),
  };
}

const editor = page.getByTestId("composer-editor");
const requestOpen = (topic: string) =>
  page.getByRole("button", { name: `Show ${topic} in the chat`, exact: true });
const row = (topic: string) =>
  page.getByRole("region", { name: "Requests" }).getByRole("button", { name: new RegExp(topic) });
const form = () => document.querySelector<HTMLElement>("[data-chat-composer-form]")!;
const showsFile = (name: string) => form().innerHTML.includes(name);
const openByKey = () => userEvent.keyboard("{ControlOrMeta>}{Alt>}r{/Alt}{/ControlOrMeta}");
const sendIt = () => userEvent.click(page.getByRole("button", { name: "Submit message" }));

async function openThread(
  thread: ReturnType<typeof asking>,
  settings: Partial<ClientSettings> = { forkSendOnPick: false },
) {
  await page.viewport(1440, 900);
  const app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  __setClientSettingsForTests({ ...getClientSettings(), ...settings });
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();
  await expect.element(page.getByRole("region", { name: "Requests" })).toBeVisible();
  return {
    ...app,
    [Symbol.asyncDispose]: async () => {
      // The session outlives the page, and with it an answer that can still be undone.
      while (inboxSession.undoLatest());
      await app[Symbol.asyncDispose]();
    },
  };
}

async function paste(name: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const context = canvas.getContext("2d")!;
  context.fillStyle = `#${name.length.toString(16).padStart(2, "0")}8844`;
  context.fillRect(0, 0, 4, 4);
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!)));
  const clipboardData = new DataTransfer();
  clipboardData.items.add(new File([blob], name, { type: "image/png" }));
  editor
    .element()
    .dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
}

function holdImages() {
  const ready = Promise.withResolvers<void>();
  held.images = ready.promise;
  return { ready: () => ready.resolve(), [Symbol.dispose]: () => (held.images = null) };
}

/** The moment after an answer in which no press counts. */
const settled = () => expect.poll(() => isInboxSettling(window)).toBe(false);
const pending = () =>
  appAtomRegistry.get(inboxSession.stateAtom).pending.map(({ kind, label }) => `${kind} ${label}`);

const sent = () =>
  dispatchedCommands().filter(
    ({ type }) => type === "runtime-request.respond" || type === "message.dispatch",
  ) as unknown as readonly {
    readonly type: string;
    readonly text?: string;
    readonly answers?: Record<string, string>;
    readonly forkInboxTalk?: { readonly text: string };
    readonly attachments?: readonly { readonly name: string }[];
    readonly attachmentsByQuestionId?: Record<string, readonly { readonly name: string }[]>;
  }[];

it("a message and a reply each keep their own words and files, and send only those", async () => {
  using _uploads = acceptUploads();
  const thread = asking("own-files", ["Fee", "Venue"]);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openThread(thread);

  await userEvent.click(editor);
  await userEvent.keyboard("For the chat ");
  await paste("message.png");
  await vi.waitFor(() => expect(showsFile("message.png")).toBe(true));

  await userEvent.click(row("Fee"));
  await expect.element(requestOpen("Fee")).toBeVisible();
  await expect.element(editor).not.toHaveTextContent("For the chat");
  expect(showsFile("message.png")).toBe(false);
  await userEvent.keyboard("For the fee");
  await paste("reply-fee.png");
  await vi.waitFor(() => expect(showsFile("reply-fee.png")).toBe(true));

  await userEvent.click(page.getByRole("button", { name: "Next request" }));
  await expect.element(requestOpen("Venue")).toBeVisible();
  await expect.element(editor).not.toHaveTextContent("For the");
  expect([showsFile("message.png"), showsFile("reply-fee.png")]).toEqual([false, false]);

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(editor.element().textContent).toContain("For the chat"));
  expect([showsFile("message.png"), showsFile("reply-fee.png")]).toEqual([true, false]);

  await userEvent.click(row("Fee"));
  await expect.element(editor).toHaveTextContent("For the fee");
  expect([showsFile("message.png"), showsFile("reply-fee.png")]).toEqual([false, true]);
  await sendIt();
  await expect.element(page.getByText("Reply sent")).toBeVisible();
  await settled();
  inboxSession.flush();
  await vi.waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toMatchObject({
    forkInboxTalk: { text: "For the fee" },
    attachments: [{ name: "reply-fee.png" }],
  });

  await userEvent.click(editor);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(editor.element().textContent).toContain("For the chat"));
  await sendIt();
  await vi.waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]!.text).toContain("For the chat");
  expect(sent()[1]!.attachments).toMatchObject([{ name: "message.png" }]);
});

it.each(["message", "reply"] as const)(
  "a picture still being prepared for a %s lands there, whatever opens, arrives or closes",
  async (owner) => {
    using _uploads = acceptUploads();
    using images = holdImages();
    const name = `preparing-${owner}`;
    const thread = asking(name, ["Fee", "Venue"]);
    using _environment = installFakeEnvironment([thread], { acceptCommands: true });
    await using _app = await openThread(thread);

    if (owner === "reply") {
      await userEvent.click(row("Fee"));
      await expect.element(requestOpen("Fee")).toBeVisible();
    }
    await userEvent.click(editor);
    await userEvent.keyboard("Look at this ");
    await paste("late.png");
    await userEvent.click(row("Venue"));
    await expect.element(requestOpen("Venue")).toBeVisible();
    // The agent asks for more, and the open request is answered on another device.
    updateFakeThread(asking(name, ["Fee", "Venue", "Crew"], ["Venue"]));
    await expect.element(requestOpen("Venue")).not.toBeInTheDocument();
    await userEvent.click(row("Crew"));
    await expect.element(requestOpen("Crew")).toBeVisible();
    images.ready();
    await userEvent.keyboard("Unrelated");
    await expect.element(editor).toHaveTextContent("Unrelated");
    expect(showsFile("late.png")).toBe(false);

    if (owner === "reply") await userEvent.click(row("Fee"));
    else await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(editor.element().textContent).toContain("Look at this");
      expect(showsFile("late.png")).toBe(true);
    });
    await expect.element(editor).not.toHaveTextContent("Unrelated");
  },
);

it.each([
  ["message", "click"],
  ["message", "key"],
  ["reply", "click"],
] as const)(
  "words dictated for a %s stay with it when a request opens by %s",
  async (owner, by) => {
    held.speech = Promise.withResolvers<string>();
    chooseAudioDestination({ kind: "device" });
    using _off = { [Symbol.dispose]: () => chooseAudioDestination(null) };
    const name = `dictation-${owner}-${by}`;
    const thread = asking(name, ["Fee", "Venue"]);
    using _environment = installFakeEnvironment([thread], { acceptCommands: true });
    await using _app = await openThread(thread);

    if (owner === "reply") await userEvent.click(row("Venue"));
    await userEvent.click(editor);
    await userEvent.keyboard("Typed");
    // Picked after the words, so it goes out with them and with those still to be spoken.
    if (owner === "reply") await userEvent.click(page.getByRole("button", { name: /Venue yes/ }));
    await userEvent.click(page.getByRole("button", { name: "Start voice input" }));
    await expect.element(page.getByRole("button", { name: /^Stop/ })).toBeVisible();

    if (by === "key") await openByKey();
    else await userEvent.click(row("Fee"));
    await expect.element(requestOpen("Fee")).toBeVisible();
    updateFakeThread(asking(name, ["Fee", "Venue", "Crew"]));
    await expect.element(row("Crew")).toBeVisible();
    await expect.element(editor).not.toHaveTextContent("Typed");

    await userEvent.click(page.getByRole("button", { name: /^Stop/ }));
    held.speech.resolve("and spoken");
    if (owner === "reply") await userEvent.click(row("Venue"));
    else {
      await userEvent.click(editor);
      await userEvent.keyboard("{Escape}");
    }
    await vi.waitFor(() => expect(editor.element().textContent).toMatch(/Typed\s?and spoken/));
    if (owner === "reply")
      await expect
        .element(page.getByRole("button", { name: /Venue yes/ }))
        .toHaveAttribute("aria-pressed", "true");
    await userEvent.click(row("Fee"));
    await expect.element(requestOpen("Fee")).toBeVisible();
    await expect.element(editor).not.toHaveTextContent("spoken");
  },
);

/** The thread with something that stops its run as well. */
function withBlocking(thread: ReturnType<typeof asking>, kind: "question" | "approval") {
  const id = RuntimeRequestId.make(`provider-${kind}`);
  const [asked] = thread.items.slice(-1) as [object];
  return {
    ...thread,
    items: [
      ...thread.items,
      {
        ...asked,
        id: TurnItemId.make(`item:${id}`),
        ordinal: 9,
        requestId: id,
        ...(kind === "question"
          ? {
              responseMode: undefined,
              questions: [
                {
                  id: "deploy",
                  header: "Deploy",
                  question: "Deploy now?",
                  options: [{ label: "Now", description: "Go" }],
                },
              ],
            }
          : { type: "approval_request", requestKind: "command", prompt: "Deploy now?" }),
      },
    ],
    runtimeRequests: [
      ...thread.runtimeRequests,
      {
        ...thread.runtimeRequests[0]!,
        id,
        kind: kind === "question" ? "user_input" : "command",
        responseCapability: { type: "live" as const },
      },
    ],
  } as unknown as typeof thread;
}

it.each(["question", "approval"] as const)(
  "a blocking %s that arrives mid-sentence waits, and takes no letter meant for the reply",
  async (kind) => {
    const name = `blocking-${kind}`;
    const thread = asking(name, ["Fee"]);
    using _environment = installFakeEnvironment([thread], { acceptCommands: true });
    await using _app = await openThread(thread);
    await userEvent.click(row("Fee"));
    await expect.element(requestOpen("Fee")).toBeVisible();
    await userEvent.keyboard("Fifteen is ");

    updateFakeThread(withBlocking(thread, kind));
    await userEvent.keyboard("too much");
    await expect.element(editor).toHaveTextContent("Fifteen is too much");
    await expect.element(requestOpen("Fee")).toBeVisible();

    // Once nobody is typing it comes first, with a box of its own.
    await expect.element(requestOpen("Fee"), { timeout: 5_000 }).not.toBeInTheDocument();
    await expect.element(editor).not.toHaveTextContent("Fifteen");
    updateFakeThread(thread);
    await expect.element(requestOpen("Fee")).toBeVisible();
    await expect.element(editor).toHaveTextContent("Fifteen is too much");
    await userEvent.click(editor);
    await userEvent.keyboard("{Escape}");
    await expect.element(editor).not.toHaveTextContent("much");
    expect(sent()).toEqual([]);
  },
);

it("words dictated for a request that closes elsewhere are still there to use", async () => {
  held.speech = Promise.withResolvers<string>();
  chooseAudioDestination({ kind: "device" });
  using _off = { [Symbol.dispose]: () => chooseAudioDestination(null) };
  const name = "dictation-closed";
  const thread = asking(name, ["Fee", "Venue"]);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openThread(thread);
  await userEvent.click(row("Venue"));
  await userEvent.click(page.getByRole("button", { name: "Start voice input" }));
  await userEvent.click(row("Fee"));
  await expect.element(requestOpen("Fee")).toBeVisible();
  updateFakeThread(asking(name, ["Fee", "Venue"], ["Venue"]));
  await expect.element(row("Venue")).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: /^Stop/ }));
  held.speech.resolve("Book the hall");
  await expect.element(page.getByText("Your reply was not sent")).toBeVisible();
  await expect.element(page.getByText("Book the hall")).toBeVisible();
  await expect.element(editor).not.toHaveTextContent("Book");
});

const option = (topic: string) => page.getByRole("button", { name: new RegExp(`${topic} yes`) });

it("picking the answer sends it and opens the next, and Undo brings it back", async () => {
  const thread = asking("pick-sends", ["Fee", "Venue"]);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openThread(thread, {});
  await userEvent.click(row("Fee"));
  await userEvent.click(option("Fee"));
  await expect.element(requestOpen("Venue")).toBeVisible();
  expect(pending()).toEqual(["answer Fee"]);
  await settled();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(requestOpen("Fee")).toBeVisible();
  await expect.element(option("Fee")).toHaveAttribute("aria-pressed", "true");
  expect(pending()).toEqual([]);

  // Turned off, a pick waits for Send.
  updateClientSettings({ forkSendOnPick: false });
  await userEvent.click(option("Fee"));
  await expect.element(option("Fee")).toHaveAttribute("aria-pressed", "false");
  expect(await pickedDelays("Fee")).not.toContain(PICK_DELAY_MS);
  await sendIt();
  expect(pending()).toEqual(["answer Fee"]);
});

/** How long the panel waits before it sends a pick. */
const PICK_DELAY_MS = 200;
/** Picks an option, and tells which timers that started, so that no clock says nothing was sent. */
async function pickedDelays(topic: string) {
  const button = option(topic).element() as HTMLElement;
  const schedule = window.setTimeout;
  const delays: (number | undefined)[] = [];
  using _timers = stubGlobal(
    "setTimeout",
    (run: () => void, delay?: number, ...rest: unknown[]) => {
      delays.push(delay);
      return schedule(run, delay, ...rest);
    },
  );
  button.click();
  await expect.element(option(topic)).toHaveAttribute("aria-pressed", "true");
  return delays;
}

it.each([
  [
    "a pull request",
    {
      forkFacts: {
        confirm: false,
        pullRequest: { repository: "mimen/tickets", number: 12, ships: ["Fee yes"] },
      },
    },
  ],
  ["a choice its agent marked", { forkFacts: { confirm: true } }],
  ["a choice its agent said nothing about", { forkFacts: {} }],
  ["several answers", { multiSelect: true }],
  ["typed words", {}],
  ["a file", {}],
  ["a card in the chat", { forkTask: true }],
] as const)("picking only selects with %s", async (kind, more) => {
  using _uploads = acceptUploads();
  const name = `pick-selects-${kind.replaceAll(" ", "-")}`;
  const thread = asking(name, ["Fee", "Venue"], [], { Fee: more });
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openThread(thread, {});
  await userEvent.click(row("Fee"));
  await expect.element(requestOpen("Fee")).toBeVisible();
  if (kind === "typed words") await userEvent.keyboard("From May");
  if (kind === "a file") {
    await userEvent.click(editor);
    await paste("fee.png");
    await vi.waitFor(() => expect(showsFile("fee.png")).toBe(true));
  }
  expect(await pickedDelays("Fee")).not.toContain(PICK_DELAY_MS);
  await expect.element(requestOpen("Fee")).toBeVisible();
  expect(pending()).toEqual([]);
});

it("a question rewritten while it is open waits for Send once its record is gone", async () => {
  using _environment = installFakeEnvironment([asking("pick-rewritten", ["Fee", "Venue"])], {
    acceptCommands: true,
  });
  await using _app = await openThread(asking("pick-rewritten", ["Fee", "Venue"]), {});
  await userEvent.click(row("Fee"));
  await expect.element(requestOpen("Fee")).toBeVisible();
  updateFakeThread(
    asking("pick-rewritten", ["Fee", "Venue"], [], {
      Fee: { id: "Fee-2", forkRevision: 2, question: "Pay the Fee?", forkFacts: undefined },
    }),
  );
  await expect.element(page.getByText("Pay the Fee?").first()).toBeVisible();
  expect(await pickedDelays("Fee")).not.toContain(PICK_DELAY_MS);
  expect(pending()).toEqual([]);
});

it("a second press after an answer sends neither the next request's stored choice nor the message", async () => {
  const thread = asking("second-press", ["Fee", "Venue"]);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openThread(thread);
  await userEvent.click(editor);
  await userEvent.keyboard("Not finished");
  await userEvent.click(row("Venue"));
  await userEvent.click(option("Venue"));
  await userEvent.click(row("Fee"));
  await userEvent.click(option("Fee"));

  const arrow = () =>
    page.getByRole("button", { name: "Submit message" }).element() as HTMLButtonElement;
  const key = (init: KeyboardEventInit) =>
    editor
      .element()
      .dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  arrow().click();
  await expect.element(requestOpen("Venue")).toBeVisible();
  await expect.element(option("Venue")).toHaveAttribute("aria-pressed", "true");
  arrow().click();
  key({ key: "Enter", code: "Enter" });
  key({ key: "1", code: "Digit1", altKey: true });
  expect(pending()).toEqual(["answer Fee"]);

  // A key held down goes on being the same press.
  key({ key: "Enter", code: "Enter", repeat: true });
  expect(pending()).toEqual(["answer Fee"]);
  await settled();
  await expect.element(requestOpen("Venue")).toBeVisible();
  arrow().click();
  await vi.waitFor(() => expect(pending()).toEqual(["answer Fee", "answer Venue"]));
  await expect.element(editor).toHaveTextContent("Not finished");
  arrow().click();
  key({ key: "Enter", code: "Enter" });
  await settled();
  await expect.element(editor).toHaveTextContent("Not finished");
  expect(sent().filter(({ text }) => text?.includes("Not finished"))).toEqual([]);
});

/** The options of a request in the chat, which the composer does not have open. */
const inChat = (topic: string) =>
  page.getByRole("group", { name: `${topic}?` }).getByRole("button", { name: `${topic} yes` });
const isOnComposer = (topic: string) =>
  document
    .querySelector("[data-fork-answer-panel]")
    ?.querySelector('[aria-pressed="true"]')
    ?.textContent?.startsWith(`${topic} yes`) === true;

it("an option pressed in the chat is picked on the composer, and goes out only where that would", async () => {
  const marked = { forkFacts: { confirm: true } };
  const thread = asking("pick-in-chat", ["Fee", "Venue", "Crew", "Short"], [], {
    Venue: marked,
    Crew: { multiSelect: true },
    Short: { ...marked, forkContext: "One line." },
  });
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  await using _app = await openThread(thread, {});
  // Nothing has to be opened first, however short a request is.
  for (const topic of ["Fee", "Venue", "Crew", "Short"])
    await expect.element(inChat(topic)).toBeInTheDocument();
  await expect.element(page.getByText("One line.")).toBeInTheDocument();

  for (const topic of ["Venue", "Crew", "Short"]) {
    // Pressed again it is still picked, since nothing in the chat says that it was.
    for (const _press of [1, 2]) {
      await userEvent.click(inChat(topic));
      await expect.element(requestOpen(topic)).toBeVisible();
      await vi.waitFor(() => expect(isOnComposer(topic)).toBe(true));
      await expect.element(inChat(topic)).not.toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      await expect.element(inChat(topic)).toBeVisible();
    }
  }

  // Words typed for it stay, and hold it back.
  await userEvent.click(row("Fee"));
  await userEvent.keyboard("From May");
  await userEvent.keyboard("{Escape}");
  await userEvent.click(inChat("Fee"));
  await vi.waitFor(() => expect(isOnComposer("Fee")).toBe(true));
  await expect.element(editor).toHaveTextContent("From May");
  await expect.element(page.getByText("Your words go out with Fee yes")).toBeVisible();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}{Escape}");
  expect(pending()).toEqual([]);

  // The agent said that a pick is enough, and Undo brings it back like any other.
  await userEvent.click(inChat("Fee"));
  await vi.waitFor(() => expect(pending()).toEqual(["answer Fee"]));
  await expect.element(inChat("Fee")).not.toBeInTheDocument();
  await settled();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(requestOpen("Fee")).toBeVisible();
  expect(pending()).toEqual([]);
});

/** The thread once the agent did something with what the user wrote about the topic. */
const answeredBack = (thread: ReturnType<typeof asking>, topic: string, words: string) =>
  ({
    ...thread,
    items: thread.items.map((item) =>
      item.type === "user_input_request" && item.requestId.endsWith(`:${topic}`)
        ? {
            ...item,
            forkTalk: {
              id: item.requestId,
              news: "replied",
              messages: ["user", "bot"].map((from) => ({
                id: `${from}-${words}`,
                from,
                text: from === "bot" ? words : "Send it from the other account",
                at: "2026-01-01T00:00:00.000Z",
                revision: 1,
              })),
            },
          }
        : item,
    ),
  }) as unknown as typeof thread;

it("a request opens when its agent answers, once for each answer, and takes no focus", async () => {
  const thread = asking("news-opens", ["Fee", "Venue"]);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  {
    await using _app = await openThread(thread);
    await expect.element(requestOpen("Venue")).not.toBeInTheDocument();
    const elsewhere = row("Fee").element() as HTMLElement;
    elsewhere.focus();
    updateFakeThread(answeredBack(thread, "Venue", "It is changed."));
    await expect.element(requestOpen("Venue")).toBeVisible();
    await expect.element(page.getByText("It is changed.")).toBeInTheDocument();
    expect(document.activeElement).toBe(elsewhere);

    await settled();
    await userEvent.click(page.getByRole("button", { name: "Back to the chat" }));
    updateFakeThread(answeredBack(thread, "Venue", "It is changed."));
    await expect.element(requestOpen("Venue")).not.toBeInTheDocument();
    // A key that writes nothing is not typing.
    await userEvent.click(editor);
    await userEvent.keyboard("{Escape}");
    updateFakeThread(answeredBack(thread, "Venue", "One more thing."));
    await expect.element(requestOpen("Venue")).toBeVisible();
    await settled();
  }

  // Answered while the user was somewhere else.
  const later = asking("news-waited", ["Fee", "Venue"]);
  using _later = installFakeEnvironment([answeredBack(later, "Venue", "Done.")], {
    acceptCommands: true,
  });
  await using _app = await openThread(later);
  await expect.element(requestOpen("Venue")).toBeVisible();
  await settled();
});

it.each(["typed words", "a file", "another request", "a blocked run", "typing elsewhere"] as const)(
  "an agent's answer leaves the composer alone with %s, and keeps its marker",
  async (busy) => {
    using _uploads = acceptUploads();
    const thread = asking(`news-waits-${busy.replaceAll(" ", "-")}`, ["Fee", "Venue"]);
    using _environment = installFakeEnvironment([thread], { acceptCommands: true });
    await using _app = await openThread(thread);
    let now = thread;
    const field = document.createElement("input");
    using _field = { [Symbol.dispose]: () => field.remove() };
    if (busy === "typed words" || busy === "a file") await userEvent.click(editor);
    if (busy === "typed words") await userEvent.keyboard("Not finished");
    if (busy === "a file") {
      await paste("plan.png");
      await vi.waitFor(() => expect(showsFile("plan.png")).toBe(true));
    }
    if (busy === "another request") {
      await userEvent.click(row("Fee"));
      await expect.element(requestOpen("Fee")).toBeVisible();
    }
    if (busy === "a blocked run") {
      now = withBlocking(thread, "approval");
      updateFakeThread(now);
      await expect.element(inChat("Venue")).toBeDisabled();
    }
    if (busy === "typing elsewhere") {
      document.body.append(field);
      field.focus();
      await userEvent.keyboard("a");
    }
    updateFakeThread(answeredBack(now, "Venue", "It is changed."));
    await expect.element(page.getByText("It is changed.")).toBeInTheDocument();
    await expect.element(row("Venue").getByText("Replied")).toBeVisible();
    await expect.element(requestOpen("Venue")).not.toBeInTheDocument();
    if (busy === "typed words") await expect.element(editor).toHaveTextContent("Not finished");
  },
);
