import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { mSource } from "gt-i18n";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { forkInboxReturned } from "./forkInboxAtoms.ts";
import { commaDraftEdit, commaDraftEdits, commaDraftFields } from "./forkBots.ts";
import { createForkDraftEdits, forkDraftSource } from "./forkDraftEdits.ts";
import { createForkInboxPhone } from "./forkInboxPhone.ts";
import { forkItemRequest } from "./forkShownRequests.ts";
import { isForkRequestCurrent } from "./forkThreadAnswers.ts";
import { forkInboxEntryId } from "./forkInboxList.ts";
import { forkInboxUpdateTalkId } from "./forkInboxUpdates.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

const environmentId = EnvironmentId.make("environment-a");
const ref = { environmentId, threadId: ThreadId.make("thread-a") };
const request: ThreadPendingUserInput = {
  requestId: RuntimeRequestId.make("q"),
  createdAt: "2027-01-01T12:00:00.000Z",
  questions: [
    { id: "q-1", header: "Date", question: "Which date?", options: [], multiSelect: false },
  ],
  responseMode: "message",
  responseCapability: "message",
  dismissible: true,
};
const answer = { answers: { "q-1": "Friday" } };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** One phone, whose app can be closed by the system and started again. */
function device(
  entries: readonly object[] = [],
  options: {
    readonly saveDrafts?: () => Promise<void>;
    readonly undoesReplies?: boolean;
    readonly updates?: readonly object[];
    readonly draftEdits?: (
      registry: AtomRegistry.AtomRegistry,
    ) => ReturnType<typeof createForkDraftEdits>;
  } = {},
) {
  let disk: string | null = null;
  /** The reply box, as it is on screen and as it was last saved. */
  const box = { text: "", saved: "" };
  /** What an app closed right as the server got something would find in the box. */
  const leftInBox: string[] = [];
  const sent: { readonly name: string; readonly input: unknown }[] = [];
  const refusals: string[] = [];
  const start = async (connected = true) => {
    const registry = AtomRegistry.make();
    const machinesAtom = Atom.make([
      { environmentId, connectionState: connected ? "connected" : "offline" },
    ]).pipe(Atom.keepAlive);
    let isRunning = true;
    const command = (name: string) => async (value: { readonly input: unknown }) => {
      sent.push({ name, input: value.input });
      leftInBox.push(box.saved);
      const refusal = refusals.shift();
      return refusal
        ? AsyncResult.failure(Cause.fail(new Error(refusal)))
        : AsyncResult.success({});
    };
    const phone = createForkInboxPhone({
      registry,
      list: {
        inboxAtom: Atom.make({ entries, updates: options.updates ?? [], briefings: [] }).pipe(
          Atom.keepAlive,
        ),
        refresh: async () => true,
        readItem: async () => null,
      } as never,
      machinesAtom: machinesAtom as never,
      commands: {
        respond: command("respond"),
        dismiss: command("dismiss"),
        startTurn: command("startTurn"),
        actOnDraft: command("actOnDraft"),
        readThread: () => ({ runtimeMode: "full-access", interactionMode: "default" }),
        newId: (() => {
          let ids = 0;
          return () => `id-${++ids}`;
        })(),
        messages: mSource,
        undoesReplies: options.undoesReplies,
      } as never,
      ...(options.draftEdits ? { draftEdits: options.draftEdits(registry) } : {}),
      read: async () => disk,
      write: async (saved) => {
        if (isRunning) disk = saved;
      },
      saveDrafts:
        options.saveDrafts ??
        (async () => {
          if (isRunning) box.saved = box.text;
        }),
    });
    let onState = (_state: string) => {};
    const stop = phone.install((listener) => {
      onState = listener;
      return () => {};
    });
    await vi.advanceTimersByTimeAsync(0);
    const state = () => registry.get(phone.session.stateAtom);
    return {
      phone,
      registry,
      state,
      answers: (draftOf?: () => never) => phone.answersInThread(state(), ref, draftOf),
      connect: () => registry.set(machinesAtom, [{ environmentId, connectionState: "connected" }]),
      /** It ends at once, without a word to the app. */
      kill: () => {
        isRunning = false;
        phone.session.undoLatest();
        stop();
      },
      /** The system closes it from the background. */
      quit: async () => {
        onState("background");
        await vi.advanceTimersByTimeAsync(0);
        isRunning = false;
        stop();
      },
    };
  };
  return { start, sent, refusals, box, leftInBox };
}

it("keeps a refused reply when the app quits, and sends it again only when asked", async () => {
  const { start, sent, refusals } = device();
  const first = await start();
  refusals.push("Not allowed.");
  const entry = { ...ref, key: "draft", version: "1", title: "Reply to Erin" };
  first.phone.actions.say(
    entry,
    { type: "comma_draft", id: "draft", text: "Hi" } as never,
    "Shorter",
    {
      text: "Shorter",
      attachments: [],
    },
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(first.state().outgoing).toMatchObject([{ phase: "failed", text: "Shorter" }]);
  expect(forkInboxReturned(first.state(), entry)).toBe("unsent");
  await first.quit();

  const second = await start();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(sent).toHaveLength(1);
  const [back] = second.state().outgoing;
  expect(back).toMatchObject({ phase: "failed", text: "Shorter", editable: true });
  // The list says so too, for whoever does not open it.
  expect(forkInboxReturned(second.state(), entry)).toBe("unsent");
  expect(forkInboxReturned(second.state(), { ...entry, key: "other" })).toBeNull();
  second.phone.session.retry(back!.id);
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toHaveLength(2);
  await second.quit();
  expect((await start()).state().outgoing).toEqual([]);
});

it("says in plain words that an agent's model is off, without the ids the server names", async () => {
  const { start, refusals } = device();
  const { phone, state } = await start();
  refusals.push('Provider instance "codex_2" is disabled for project 0cb9df79-1f0e.');
  phone.actions.say(
    { ...ref, key: "draft", version: "1", title: "Reply to Erin" },
    { type: "comma_draft", id: "draft", text: "Hi" } as never,
    "Shorter",
    { text: "Shorter", attachments: [] },
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(state().outgoing[0]?.error).toBe(
    "This agent's model is turned off for its project. Turn it on, then try again.",
  );
});

it("sends an answer given in a thread once, though the app quit without a connection", async () => {
  const { start, sent } = device();
  const first = await start(false);
  first.phone.answerInThread(ref, request, answer);
  expect(first.answers().isDone("q")).toBe(true);
  await first.quit();
  expect(sent).toEqual([]);

  const second = await start(false);
  expect(second.answers().isDone("q")).toBe(true);
  expect(second.answers().isHeld("q")).toBe(true);
  second.connect();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(sent).toMatchObject([{ name: "respond", input: { requestId: "q", ...answer } }]);
});

it("undoes an answer in its thread, and says there why one was refused", async () => {
  const { start, sent, refusals } = device();
  const { phone, answers } = await start();
  phone.answerInThread(ref, request, answer);
  // Null keeps the thread on screen rather than opening the question's Inbox page.
  expect(phone.undo()).toBeNull();
  expect(answers().isDone("q")).toBe(false);
  expect(answers().returnedOf([request])).toBe("q");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(sent).toEqual([]);

  refusals.push("The question changed.");
  phone.dismissInThread(ref, request);
  await vi.advanceTimersByTimeAsync(6_000);
  expect(sent).toMatchObject([{ name: "dismiss", input: { requestId: "q" } }]);
  expect(answers().isDone("q")).toBe(false);
  expect(answers().errorOf(request)).toBe("The question changed.");
});

it("knows a bot's reported item by the version its list gives it", async () => {
  const listed = { ...ref, key: "q", version: "reported-1", title: "Which date?" };
  for (const reported of [true, undefined]) {
    const { start, refusals } = device([{ ...listed, reported }]);
    const { phone, state, answers } = await start();
    phone.answerInThread(ref, request, answer);
    const [closed] = state().closed;
    // A question of the thread's own has the version it shows, since the list can be behind.
    expect(closed?.endsWith("\nreported-1")).toBe(reported === true);
    phone.undo();
    expect(answers().returnedOf([request])).toBe("q");
    refusals.push("Not allowed.");
    phone.answerInThread(ref, request, answer);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(answers().errorOf(request)).toBe("Not allowed.");
  }
});

it("goes back to a draft with the edit still in it when its send is undone", async () => {
  const entry = { ...ref, key: "draft", version: "1", title: "Reply to Erin" };
  const next = { ...ref, key: "other", version: "1", title: "Tell Maya" };
  const { start, sent } = device([next, entry]);
  const { phone, registry } = await start();
  const item = {
    ...ref,
    type: "comma_draft",
    id: "draft",
    draftId: "d",
    draftUpdatedAt: 1,
    recipientAddress: "erin@example.invalid",
    text: "March 20 is open.",
  } as never;
  const edits = commaDraftEdits(environmentId, item);
  const text = "March 20 is open. Any time is fine.";
  // The card holds the edit, and leaves the screen when Send opens the next item.
  const close = registry.mount(edits);
  registry.set(edits, commaDraftEdit(item, { text }, null));
  phone.actions.sendDraft(entry as never, item, { type: "send", text, seenMovedAt: null });
  close();
  await vi.advanceTimersByTimeAsync(3_000);
  expect(phone.undo()).toBe(forkInboxEntryId(entry as never));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toEqual([]);
  expect(commaDraftFields(item, registry.get(edits)).text).toBe(text);
});

it("sends a draft from its thread once, and an undo brings it back with the edit", async () => {
  const draftEdits = { current: null as ReturnType<typeof createForkDraftEdits> | null };
  const { start, sent } = device([], {
    draftEdits: (registry) =>
      (draftEdits.current = createForkDraftEdits({ registry, write: () => {} })),
  });
  const { phone, answers } = await start();
  const item = {
    ...ref,
    type: "comma_draft",
    id: "draft",
    draftId: "d",
    draftUpdatedAt: 7,
    platform: "imessage",
    recipientName: "Erin Vale",
    text: "March 20 is open.",
  } as never;
  const asked = forkItemRequest(item, "2027-01-01T12:00:00.000Z");
  const source = forkDraftSource(environmentId, item);
  const text = "March 20 is open. Any time is fine.";
  draftEdits.current!.edit(source, { text });
  const send = () =>
    phone.sendDraftInThread(ref, asked, item, { type: "send", text, seenMovedAt: null });
  const ofDraft = () => answers(() => item);
  send();
  expect(ofDraft().isDone("draft")).toBe(true);
  phone.undo();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toEqual([]);
  expect(ofDraft().returnedOf([asked])).toBe("draft");
  expect(draftEdits.current!.read(source).text).toBe(text);

  send();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toMatchObject([{ name: "actOnDraft", input: { action: { text } } }]);
  expect(draftEdits.current!.read(source).isEdited).toBe(false);
});

it("takes the answer to a question on a draft, which no request of the thread knows", async () => {
  const draft = (forkRevision: number, more: object = {}) =>
    ({
      ...ref,
      type: "comma_draft",
      id: `comma-draft:${forkRevision}`,
      draftId: "d",
      draftUpdatedAt: 7,
      draftStatus: "open",
      platform: "imessage",
      recipientName: "Sam Okafor",
      text: "The sound check is at four.",
      forkQuestion: {
        id: "time",
        header: "Time",
        question: "At four or at five?",
        options: [{ label: "At five", description: "" }],
        forkRevision,
      },
      ...more,
    }) as never;
  const item = draft(1);
  const asked = forkItemRequest(item, "2027-01-01T12:00:00.000Z");
  expect(isForkRequestCurrent(asked, [], [item])).toBe(true);
  // Sent, or asked anew while the old question was on screen.
  expect(isForkRequestCurrent(asked, [], [draft(1, { draftStatus: "sent" })])).toBe(false);
  expect(isForkRequestCurrent(asked, [], [draft(2, { id: asked.requestId })])).toBe(false);

  const { start, sent } = device();
  const { phone } = await start();
  phone.sayInThread(ref, asked, item, { text: "At five", attachments: [] });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toMatchObject([
    {
      name: "startTurn",
      input: { forkInboxTalk: { requestId: asked.requestId, text: "At five" } },
    },
  ]);
});

it("saves the emptied box before the words in it leave, so an app closed then starts without them", async () => {
  const { start, sent, box, leftInBox } = device();
  const { phone } = await start();
  Object.assign(box, { text: "How heavy is it?", saved: "How heavy is it?" });
  const entry = { ...ref, key: "draft", version: "1", title: "Thank Ana" };
  const files = { text: box.text, attachments: [] };
  phone.actions.say(
    entry,
    { type: "comma_draft", id: "draft", text: "Hi" } as never,
    box.text,
    files,
  );
  box.text = "";
  await vi.advanceTimersByTimeAsync(0);
  expect(sent.map(({ name }) => name)).toEqual(["startTurn"]);
  expect(leftInBox).toEqual([""]);
});

it.each([
  ["fails", () => Promise.reject(new Error("The disk is full."))],
  ["never ends", () => new Promise<void>(() => {})],
])("sends words, and the next ones, when saving the box %s", async (_how, saveDrafts) => {
  const { start, sent } = device([], { saveDrafts });
  const { phone } = await start();
  const say = (text: string) =>
    phone.actions.say(
      { ...ref, key: "draft", version: "1", title: "Thank Ana" },
      { type: "comma_draft", id: "draft", text: "Hi" } as never,
      text,
      { text, attachments: [] },
    );
  say("How heavy is it?");
  await vi.advanceTimersByTimeAsync(2_000);
  say("And how long?");
  await vi.advanceTimersByTimeAsync(2_000);
  expect(sent.map(({ name }) => name)).toEqual(["startTurn", "startTurn"]);
});

const WORDS = "send it";
const thanks = { ...ref, key: "draft", version: "1", title: "Thank Ana" };
const arrived = { ...ref, id: "u", botId: "stall", text: "Forty lanterns arrived" };
/** The box words are typed in, which lets go of them on Send. */
const typedIn = () => {
  const box = { text: WORDS, files: "here" };
  const held = {
    onUndo: () => void (box.text = WORDS),
    onSent: () => void (box.files = "gone"),
  };
  return { box, held };
};
type Phone = Awaited<ReturnType<ReturnType<typeof device>["start"]>>["phone"];
const files = { text: WORDS, attachments: [] };
const sayOn = {
  draft: ({ actions }: Phone, held: ReturnType<typeof typedIn>["held"]) =>
    actions.say(
      thanks,
      { type: "comma_draft", id: "draft", text: "Hi" } as never,
      WORDS,
      files,
      undefined,
      held,
    ),
  update: ({ actions }: Phone, held: ReturnType<typeof typedIn>["held"]) =>
    actions.ask(arrived as never, WORDS, files, undefined, held),
};

it.each([
  ["draft", forkInboxEntryId(thanks as never)],
  ["update", forkInboxUpdateTalkId(arrived as never)],
] as const)(
  "takes back words on a %s before they leave, and sends them once",
  async (what, page) => {
    const { start, sent } = device([thanks], { undoesReplies: true, updates: [arrived] });
    const { phone } = await start();
    const { box, held } = typedIn();
    const press = () => {
      sayOn[what](phone, held);
      box.text = "";
    };
    press();
    await vi.advanceTimersByTimeAsync(5_000);
    // The page to open again, with the words back in its box.
    expect(phone.undo()).toBe(page);
    expect(box).toEqual({ text: WORDS, files: "here" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual([]);

    press();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(box.files).toBe("here");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(1);
    expect(box).toEqual({ text: "", files: "gone" });
    expect(phone.undo()).toBeNull();
  },
);

it("sends words once when the app is killed before they left", async () => {
  const { start, sent, box } = device([thanks], { undoesReplies: true });
  const first = await start();
  Object.assign(box, { text: WORDS, saved: WORDS });
  sayOn.draft(first.phone, typedIn().held);
  box.text = "";
  await vi.advanceTimersByTimeAsync(1_000);
  first.kill();
  // Stored to be sent, so they are not in the box as well.
  expect(box.saved).toBe("");
  await start();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toHaveLength(1);
});

it("says how long ago words were typed, whenever they leave", async () => {
  const { start, sent } = device([thanks], { undoesReplies: true });
  const age = () =>
    (sent.at(-1)!.input as { forkInboxTalk: { typedMsAgo: number } }).forkInboxTalk.typedMsAgo;
  const online = await start();
  sayOn.draft(online.phone, typedIn().held);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(age()).toBe(6_000);
  const offline = await start(false);
  sayOn.draft(offline.phone, typedIn().held);
  await vi.advanceTimersByTimeAsync(20 * 60_000);
  offline.connect();
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toHaveLength(2);
  expect(age()).toBe(20 * 60_000);
});
