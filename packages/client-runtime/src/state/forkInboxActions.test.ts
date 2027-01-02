import {
  EnvironmentId,
  ProjectId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { forkPullRequestEnding } from "@t3tools/contracts/forkInboxPullRequest";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { ForkInboxAct } from "@t3tools/contracts/forkInbox";
import { mSource } from "gt-i18n";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { EnvironmentRpcUnavailableError } from "../rpc/client.ts";
import {
  createForkInboxActions,
  type ForkInboxClient,
  type ForkInboxJob,
  forkInboxSends,
  replayForkInboxJob,
} from "./forkInboxActions.ts";
import {
  type ForkInboxBriefingEntry,
  forkInboxBriefingId,
  forkInboxBriefingReply,
  forkInboxBriefingSubject,
} from "./forkInboxBriefings.ts";
import { commaDraftEdits } from "./forkBots.ts";
import { forkInboxHeld, forkInboxReturned, forkInboxUnsent } from "./forkInboxAtoms.ts";
import {
  type ForkInboxEntry,
  forkInboxVersionId,
  splitForkInbox,
  forkInboxEntryId,
} from "./forkInboxList.ts";
import { createForkInboxPhone } from "./forkInboxPhone.ts";
import { forkInboxPullRequestTarget, forkPullRequestCard } from "./forkInboxPullRequest.ts";
import { createForkInboxSession, type ForkInboxSavedSubmission } from "./forkInboxSession.ts";
import { forkInboxClosing } from "./forkInboxText.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const environmentId = EnvironmentId.make("mini");
const threadId = ThreadId.make("bot");
const entry: ForkInboxEntry = {
  environmentId,
  threadId,
  botId: "bot",
  key: "q",
  version: "1",
  type: "question",
  title: "Restart the Mac Mini",
  category: "decision",
  createdAt: "2027-01-01T12:00:00.000Z",
};

const lost = (outcomeUnknown?: true) =>
  AsyncResult.failure(
    Cause.fail(
      new EnvironmentRpcUnavailableError({
        environmentId,
        message: "Connection lost.",
        ...(outcomeUnknown ? { outcomeUnknown } : {}),
      }),
    ),
  );

function app(
  holds: boolean,
  more: Partial<ForkInboxClient> = {},
  holding: { readonly keepsRefused?: boolean } = {},
) {
  const sent: { readonly name: string; readonly input: unknown }[] = [];
  const results: Record<string, unknown[]> = {};
  const command = (name: string) => async (value: { readonly input: unknown }) => {
    sent.push({ name, input: value.input });
    return (results[name]?.shift() ?? AsyncResult.success({ outcome: "sent" })) as never;
  };
  let ids = 0;
  let disk: readonly ForkInboxSavedSubmission<ForkInboxJob>[] = [];
  const notify = vi.fn();
  const client: ForkInboxClient = {
    respond: command("respond"),
    dismiss: command("dismiss"),
    startTurn: command("startTurn"),
    actOnInbox: command("actOnInbox"),
    snoozeQuestion: command("snoozeQuestion"),
    snoozeItem: command("snoozeItem"),
    actOnDraft: command("actOnDraft"),
    answerSecret: command("answerSecret"),
    scheduleTask: command("scheduleTask"),
    interruptTurn: command("interruptTurn"),
    cancelQueuedRun: command("cancelQueuedRun"),
    readThread: () => ({ runtimeMode: "full-access", interactionMode: "default" }) as never,
    refresh: async () => {},
    readItem: async () => null,
    newId: () => `id-${++ids}`,
    messages: mSource,
    notify,
    holds,
    ...more,
  };
  const registry = AtomRegistry.make();
  const session = createForkInboxSession<ForkInboxJob>({
    registry,
    windowMs: 1_000,
    ...(holds
      ? {
          holding: {
            save: async (next: typeof disk) => {
              disk = next;
            },
            reachable: () => true,
            replay: (job: ForkInboxJob) =>
              replayForkInboxJob(client, job, { label: "", closes: [] }),
            stillOpen: () => true,
            sends: forkInboxSends(client, () => {}),
            retryMs: 1_000,
            ...holding,
          },
        }
      : {}),
  });
  return {
    actions: createForkInboxActions(client, session),
    recreate: () => createForkInboxActions(client, session),
    session,
    state: () => registry.get(session.stateAtom),
    sent,
    results,
    notify,
    disk: () => disk,
  };
}

it("repeats a lost answer and a lost message under the ids they were made with", async () => {
  const { actions, sent, results, disk, notify } = app(true);
  results.respond = [lost(true)];
  results.startTurn = [lost(true)];
  actions.answer(entry, RuntimeRequestId.make("q"), { answers: { q: "Yes" } });
  actions.reply({ ...entry, key: "d" }, { text: "Which Erin?", attachments: [] });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(disk()).toHaveLength(2);
  // Stored as data, so the next start of the app can send the very same commands.
  expect(JSON.parse(JSON.stringify(disk()))).toEqual(disk());
  await vi.advanceTimersByTimeAsync(1_000);
  for (const name of ["respond", "startTurn"]) {
    const [first, second, ...more] = sent.filter((command) => command.name === name);
    expect(second!.input).toEqual(first!.input);
    expect(first!.input).toMatchObject({ commandId: expect.any(String) });
    expect(more).toEqual([]);
  }
  expect(disk()).toEqual([]);
  expect(notify).not.toHaveBeenCalled();
});

it("takes a rating back wherever it is, and sends only the last word on it before that", async () => {
  const { actions, sent, state } = app(false);
  const update = { environmentId, threadId, botId: "bot", id: "u", text: "Merged", at: "2027" };
  const changes = () => sent.map(({ input }) => (input as { readonly change: unknown }).change);
  actions.rate(update, "less");
  expect(await actions.unrate(update)).toBe(true);
  actions.rate(update, "less");
  actions.rate(update, "less", "Merges");
  await vi.advanceTimersByTimeAsync(1_000);
  const rating = { type: "rate", updateId: "u", rating: "less", reason: "Merges" };
  expect(changes()).toEqual([rating]);
  // The server has the first one, so dropping the unsent change of reason would not undo it.
  actions.rate(update, "less", "Deploys");
  expect(await actions.unrate(update)).toBe(true);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(changes()).toEqual([rating, { type: "rate", updateId: "u", rating: null }]);
  expect(state().closed.size).toBe(0);
});

it("takes back clearing many updates at once and lower priority, sent or not", async () => {
  const { actions, sent, state } = app(false);
  const update = (id: string, thread = threadId) => ({
    environmentId,
    threadId: thread,
    botId: "bot",
    id,
    text: id,
    at: "2027",
  });
  const updates = [update("a"), update("b", ThreadId.make("other")), update("c")];
  const changes = () => sent.map(({ input }) => (input as { readonly change: unknown }).change);
  actions.acknowledge(updates, "3 updates");
  expect(await actions.restoreUpdates(updates)).toBe(true);
  actions.lower(updates[0]!);
  expect(await actions.unlower(updates[0]!)).toBe(true);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent).toEqual([]);

  actions.acknowledge(updates, "3 updates");
  await vi.advanceTimersByTimeAsync(1_000);
  sent.length = 0;
  expect(await actions.restoreUpdates(updates)).toBe(true);
  expect(changes()).toEqual([
    { type: "restore", updateIds: ["a", "c"] },
    { type: "restore", updateIds: ["b"] },
  ]);
  actions.lower(updates[0]!);
  await vi.advanceTimersByTimeAsync(1_000);
  await actions.unlower(updates[0]!);
  expect(changes().slice(2)).toEqual([
    { type: "lower", updateId: "a" },
    { type: "lower", updateId: "a", undo: true },
  ]);
  expect(state().closed.size).toBe(0);
});

it("asks about an update at once, and keeps the words when they do not go out", async () => {
  const { actions, sent, results, state } = app(false);
  const update = { environmentId, threadId, botId: "bot", id: "u", text: "Paid", at: "2027" };
  results.startTurn = [lost()];
  actions.ask({ ...update, story: "payout" }, "Who is owed?", {
    text: "Who is owed?",
    attachments: [],
  });
  expect(state().outgoing[0]).toMatchObject({ phase: "sending", text: "Who is owed?" });
  await vi.advanceTimersByTimeAsync(0);
  expect(sent[0]?.input).toMatchObject({
    message: { text: "[Inbox reply · Paid]\nWho is owed?" },
    forkInboxTalk: { requestId: "update:payout", text: "Who is owed?" },
  });
  expect(state().outgoing[0]).toMatchObject({ phase: "failed", error: "Connection lost." });
});

it("takes a report off the list when it is done, not when it is replied to", async () => {
  const { actions, sent, results, state } = app(false);
  const report: ForkInboxBriefingEntry = {
    environmentId,
    threadId,
    botId: "models",
    id: "dec-23",
    report: "AI plan usage",
    takeaway: "Google AI Ultra has slack.",
    attachmentId: "page-html",
    height: 900,
    at: "2026-12-23T12:00:00.000Z",
  };
  const isClosed = () => state().closed.has(forkInboxBriefingId(report));
  actions.reply(forkInboxBriefingSubject(report), {
    text: forkInboxBriefingReply(report, "Drop it"),
    attachments: [],
  });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(isClosed()).toBe(false);
  expect(sent).toMatchObject([
    { input: { message: { text: "[Inbox reply · AI plan usage, Dec 23, 2026]\nDrop it" } } },
  ]);

  actions.finishBriefing(report);
  expect(isClosed()).toBe(true);
  results.actOnInbox = [lost()];
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent.at(-1)).toMatchObject({
    name: "actOnInbox",
    input: { threadId, change: { type: "acknowledge", updateIds: ["dec-23"] } },
  });
  expect(isClosed()).toBe(false);
  expect(state().errors.get(forkInboxBriefingId(report))).toBe("Connection lost.");
});

it("returns what the server refused, with the reason", async () => {
  const { actions, results, state, notify } = app(true);
  results.actOnDraft = [AsyncResult.success({ outcome: "changed" })];
  const draft = {
    type: "comma_draft",
    id: TurnItemId.make("d"),
    threadId,
    draftId: "c1",
    draftUpdatedAt: 1,
    recipientName: "Erin",
  } as never;
  actions.sendDraft(entry, draft, { type: "send", text: "hey", seenMovedAt: null });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(state().closed.size).toBe(0);
  expect([...state().errors.values()]).toEqual([
    "The draft to Erin was edited in Comma. Check the new text and submit again.",
  ]);
  expect(notify).toHaveBeenCalledOnce();
});

it("hands a question or a draft to the thread started on it, and leaves a secret in the list", async () => {
  const { actions, sent } = app(false);
  const started = (item: object) => actions.startThread(entry, item as never, "Read up on this.");
  expect(await started({ type: "user_input_request", requestId: "q" })).toBe(true);
  expect(await started({ type: "comma_draft", id: "comma-draft:d" })).toBe(true);
  expect(await started({ type: "secret_request", id: "s" })).toBe(true);
  expect(sent.flatMap(({ name, input }) => (name === "actOnInbox" ? [input] : []))).toMatchObject([
    { change: { type: "hand_off", requestId: "q" } },
    { change: { type: "hand_off", requestId: "comma-draft:d" } },
  ]);
});

it("snoozes a secure card that stays open, and has an older server ask again instead", async () => {
  const { actions, sent } = app(false);
  const until = "2027-01-02T09:00:00.000Z";
  const card = { type: "secret_request", id: "card", label: "Printer key", reason: "Labels" };
  await actions.snooze(entry, { ...card, forkRevision: 2 } as never, until);
  expect(sent).toEqual([
    {
      name: "snoozeQuestion",
      input: { threadId, requestId: "card", revision: 2, snoozedUntil: until },
    },
  ]);
  await actions.snooze(entry, card as never, until);
  expect(sent.slice(1).map(({ name }) => name)).toEqual([
    "scheduleTask",
    "startTurn",
    "answerSecret",
  ]);
});

it("keeps only a decline of a secure card on the device, never a value", async () => {
  const { actions, sent, results, disk } = app(true);
  const value = "lantern-key-42";
  // The card's own inputs, had a caller ever passed them along.
  const card = {
    type: "secret_request",
    id: "card",
    threadId,
    forkRevision: 2,
    value,
    values: { "": value },
  };
  results.answerSecret = [lost()];
  actions.dismiss(entry, card as never);
  await vi.advanceTimersByTimeAsync(500);
  expect(disk()).toHaveLength(1);
  expect(JSON.stringify(disk())).not.toContain(value);
  await vi.advanceTimersByTimeAsync(1_000);
  // Held for its machine after a failed send.
  expect(disk()).toHaveLength(1);
  expect(JSON.stringify(disk())).not.toContain(value);
  expect(sent[0]).toEqual({
    name: "answerSecret",
    input: { threadId, turnItemId: "card", forkRevision: 2, answer: { type: "decline" } },
  });
});

it("without a store, brings back what found no connection, as the web app does", async () => {
  const { actions, sent, results, state, notify } = app(false);
  results.respond = [lost()];
  actions.answer(entry, RuntimeRequestId.make("q"), async () => ({ answers: { q: "Yes" } }));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toHaveLength(1);
  expect([...state().errors.values()]).toEqual(["Connection lost."]);
  expect(notify).toHaveBeenCalledOnce();
});

it("a phone closed on an answer sends it once at the next start, when its machine is back", async () => {
  const sent: unknown[] = [];
  let disk: string | null = null;
  const start = (connectionState: "connected" | "offline") => {
    const registry = AtomRegistry.make();
    const machines = Atom.make([{ environmentId, connectionState }] as never[]);
    const phone = createForkInboxPhone({
      registry,
      machinesAtom: machines,
      list: {
        inboxAtom: Atom.make({
          entries: [entry],
          updates: [],
          briefings: [],
          more: 0,
          reach: { pending: false, unreached: [] },
        }),
        refresh: async () => {},
      } as never,
      commands: {
        newId: () => "answer-1",
        messages: mSource,
        readThread: () => null,
        respond: async (value: { readonly input: unknown }) => {
          sent.push(value.input);
          return AsyncResult.success({ sequence: 1 });
        },
      } as never,
      read: async () => disk,
      write: async (saved) => void (disk = saved),
    });
    let tell = (_state: string) => {};
    phone.install((listener) => {
      tell = listener;
      return () => {};
    });
    return { registry, machines, phone, tell: (state: string) => tell(state) };
  };
  const before = start("offline");
  const requestId = RuntimeRequestId.make("q");
  before.phone.actions.answer(entry, requestId, { answers: { q: "Yes" } });
  expect(before.registry.get(before.phone.countAtom)).toBe(0);
  before.tell("background");
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toEqual([]);

  const after = start("offline");
  await vi.advanceTimersByTimeAsync(0);
  expect(after.registry.get(after.phone.countAtom)).toBe(0);
  after.registry.set(after.machines, [{ environmentId, connectionState: "connected" }] as never[]);
  after.tell("active");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toMatchObject([{ commandId: "answer-1", requestId: "q", answers: { q: "Yes" } }]);
});

it("sends typed words at once, about the version on screen, and again as the same message", async () => {
  const { actions, sent, results, state } = app(true);
  results.startTurn = [lost(true)];
  const item = {
    type: "comma_draft",
    id: TurnItemId.make("comma-draft:two"),
    draftId: "d",
    draftUpdatedAt: 7,
    subject: "Friday",
    text: "Hi",
    forkTalk: { id: "comma-draft:one", messages: [], drafts: [{}] },
  } as unknown as Parameters<typeof actions.say>[1];
  const draft = { ...entry, key: "comma-draft:two", talk: { id: "comma-draft:one" } };
  actions.say(draft, item, "shorter", { text: "shorter", attachments: [] });
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toHaveLength(1);
  expect(state().closed.size).toBe(0);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent).toHaveLength(2);
  // The server knows it by its id. Only how long ago it was typed has changed.
  const again = sent[1]!.input as { readonly forkInboxTalk: object };
  const typedMsAgo = expect.any(Number);
  expect({ ...again, forkInboxTalk: { ...again.forkInboxTalk, typedMsAgo } }).toEqual(
    sent[0]!.input,
  );
  expect(sent[0]!.input).toMatchObject({
    message: { text: "[Inbox reply · Restart the Mac Mini]\nshorter" },
    forkInboxTalk: {
      requestId: "comma-draft:two",
      revision: 2,
      text: "shorter",
      draft: { draftId: "d", draftUpdatedAt: 7, text: "Hi", subject: "Friday" },
    },
  });
  expect(state().outgoing).toMatchObject([{ about: "mini\nbot\ncomma-draft:one", phase: "sent" }]);
});

const HEAD = "0d4b0f79e2ce58761c0da328051489be04fa6254";
const review = (more: object = {}, status = "waiting") =>
  ({
    type: "user_input_request",
    requestId: "q",
    status,
    questions: [{ id: "decision-2", question: "Merge it?", options: [], forkRevision: 2, ...more }],
  }) as never;

it("closes a request for its merged pull request at once, one time, and says so", async () => {
  const { actions, sent, state, notify } = app(true);
  const asked = { ...entry, key: "merged-here" };
  const pullRequest = { state: "merged", number: 42, headSha: HEAD };
  // The page sees it end from the merge's own reply and from the read that follows.
  const [first, second] = await Promise.all([
    actions.settlePullRequest(asked, review(), pullRequest, true),
    actions.settlePullRequest(asked, review(), pullRequest, true),
  ]);
  expect([first, second]).toEqual([true, false]);
  expect(await actions.settlePullRequest(asked, review(), pullRequest, true)).toBe(false);
  expect(sent).toEqual([
    {
      name: "respond",
      input: expect.objectContaining({
        answers: { "decision-2": forkPullRequestEnding(pullRequest) },
      }),
    },
  ]);
  expect(notify).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: "success", title: "Merged #42" }),
  );
  // A merge cannot be taken back, so nothing offers to.
  expect(state().pending).toEqual([]);
});

it("hands over the times on screen once, also after the connection was gone", async () => {
  const { actions, sent, results, state, disk } = app(true);
  const windows = [{ start: "2040-01-03T14:00", end: "2040-01-03T16:00" }];
  const item = {
    requestId: RuntimeRequestId.make("q"),
    questions: [{ id: "decision-2", forkRevision: 2 }],
  } as unknown as Parameters<typeof actions.offerTimes>[1];
  actions.offerTimes(entry, item, [], []);
  expect(state().pending).toEqual([]);
  results.respond = [lost()];
  actions.offerTimes(entry, item, windows, ["Tue, Jan 3, 2 to 4 PM"]);
  expect(state().pending).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(0);
  // It is data, so the phone finds it again after a restart.
  expect(disk()[0]?.job).toMatchObject({ forkOffer: { revision: 2, windows } });
  await vi.advanceTimersByTimeAsync(2_500);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[0]?.input).toMatchObject({ answers: {}, forkOffer: { revision: 2, windows } });
  expect(state().pending).toEqual([]);
});

it("tries again where the bot's machine was out of reach, and leaves an open one alone", async () => {
  const { actions, sent, results, notify } = app(true);
  results.respond = [lost()];
  const asked = { ...entry, key: "merged-away" };
  const closed = { state: "closed", number: 7, closedAt: "2027-01-02T12:00:00.000Z" };
  const settle = (pullRequest: Parameters<typeof actions.settlePullRequest>[2]) =>
    actions.settlePullRequest(asked, review(), pullRequest, false);
  expect(await settle({ state: "open", number: 7 })).toBe(false);
  expect(sent).toEqual([]);
  expect(await settle(closed)).toBe(false);
  expect(await settle(closed)).toBe(true);
  expect(sent).toHaveLength(2);
  expect(notify).not.toHaveBeenCalled();
});

it("finds the project that can read the pull request, on the bot's machine first", () => {
  const project = (id: string, machine: string, repository: string) => ({
    id: ProjectId.make(id),
    environmentId: EnvironmentId.make(machine),
    repositoryIdentity: {
      canonicalKey: `github.com/${repository}`,
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: `https://github.com/${repository}.git`,
      },
      provider: SourceControlProviderKind.make("github"),
    },
  });
  const find = (item: never, projects: ReturnType<typeof project>[]) =>
    forkInboxPullRequestTarget({
      entry: { environmentId },
      item,
      projects,
      configLoaded: () => true,
      projectId: undefined,
    });
  const pullRequest = { repository: "acme/app", number: 42 };
  const named = review({ forkFacts: { pullRequest } });
  const laptop = project("laptop-app", "laptop", "acme/app");
  const own = project("app", "mini", "acme/app");
  expect(find(named, [laptop, own])).toEqual({
    environmentId,
    reference: { projectId: "app", repository: "acme/app", number: 42, host: "github.com" },
    url: "https://github.com/acme/app/pull/42",
  });
  expect(find(named, [laptop])?.environmentId).toBe("laptop");
  expect(find(named, [])).toBeNull();
  // A link is only a link.
  const url = "https://github.com/acme/app/pull/42";
  expect(find(review({ forkContext: `Ready: ${url}` }), [own])).toBeNull();
});

it("says of a pull request only what its host told, and never that skipped checks passed", () => {
  const now = Date.parse("2027-01-04T12:00:00.000Z");
  const check = (name: string, status: string) => ({ name, status, description: null, url: null });
  const card = (more: object) =>
    forkPullRequestCard(
      {
        state: "open",
        isDraft: false,
        checks: [],
        mergeability: "unknown",
        baseBranch: "main",
        createdAt: "2027-01-01T12:00:00.000Z",
        mergedAt: null,
        closedAt: null,
        ...more,
      } as never,
      now,
      mSource,
    );
  const said = (more: object) => card(more).facts.map(({ label }) => label);
  expect(card({})).toMatchObject({ state: "open", when: "Opened 3d ago", facts: [] });
  expect(said({ checks: [check("deploy", "skipped")] })).toEqual([]);
  const mixed = [check("lint", "success"), check("e2e", "failure"), check("build", "pending")];
  expect(said({ checks: mixed, mergeability: "conflicting" })).toEqual([
    "1 check failed",
    "Conflicts with main",
  ]);
  expect(card({ checks: mixed }).facts[0]?.checks?.map(({ name }) => name)).toEqual([
    "e2e",
    "build",
    "lint",
  ]);
  expect(said({ checks: [check("lint", "success")], mergeability: "mergeable" })).toEqual([
    "Checks passed",
    "No conflicts",
  ]);
  // It is in, so whether it would merge says nothing.
  expect(
    card({ state: "merged", mergedAt: "2027-01-04T11:00:00.000Z", mergeability: "conflicting" }),
  ).toMatchObject({ state: "merged", when: "Merged 1h ago", facts: [] });
  expect(card({ isDraft: true }).state).toBe("draft");
});

it("shows how a pull request ended, with nothing to take back", () => {
  const closing = (answer: string, forkLanding?: object) =>
    forkInboxClosing(
      {
        ...(review({}, "completed") as object),
        forkResolvedBy: "user",
        forkLanding,
        questionAnswer: { answers: { "decision-2": answer } },
        completedAt: DateTime.makeUnsafe(0),
      } as never,
      { bot: "Engineer", fromHistory: true, m: mSource },
    );
  expect(closing(forkPullRequestEnding({ state: "merged", number: 42 }))).toMatchObject({
    ending: { by: "You", text: "Merged #42" },
    typed: [],
    canTakeBack: false,
  });
  expect(closing("Merged #42 already? Send it on Mondays.")).toMatchObject({ canTakeBack: true });
  // An approval can be taken back until its bot has landed it.
  const landing = { number: 42, headSha: HEAD };
  expect(closing("Ship it", landing)).toMatchObject({
    chosen: ["Ship it"],
    ended: false,
    ending: { by: "You", text: "Approved #42. Its agent is landing it" },
    typed: [],
    canTakeBack: true,
  });
  expect(closing("Ship it", { ...landing, endedAs: "merged" })).toMatchObject({
    ending: { by: "You", text: "Approved #42. It has merged" },
    canTakeBack: false,
  });
  const merged = { ...landing, endedAs: "merged", landedSha: "f".repeat(40) };
  expect(closing("Ship it", { ...merged, changedFiles: [] }).ending?.text).toBe(
    "#42 landed as approved",
  );
  expect(closing("Ship it", { ...merged, changedFiles: ["pay.ts"] }).ending?.text).toBe(
    "#42 landed with changes",
  );
});

it("sets resendAfterSocketLoss false on held phone messages, surfaces interrupted web submits, and keeps ratings across recreated actions (J2, J3, J6)", async () => {
  // J2: held phone message jobs fail fast on socket loss instead of hanging nextSession.
  const phone = app(true);
  phone.actions.reply(entry, { text: "Check the status", attachments: [] });
  await vi.advanceTimersByTimeAsync(1_000);
  const startTurnCall = phone.sent.find((call) => call.name === "startTurn");
  expect(startTurnCall?.input).toMatchObject({ resendAfterSocketLoss: false });

  // J3: interrupted web RPC reopens the item with an error instead of silently finishing.
  const web = app(false);
  web.results.respond = [AsyncResult.failure(Cause.interrupt(1))];
  web.actions.answer(entry, RuntimeRequestId.make("fork:inbox:q:1"), {
    answers: { "decision-1": "Yes" },
  });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(web.notify).toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));

  // J6: recreating actions against the same session preserves server-confirmed ratings.
  const web2 = app(false);
  const update = { environmentId, threadId, botId: "bot", id: "u1", text: "Merged #1", at: "2027" };
  web2.actions.rate(update, "more");
  await vi.advanceTimersByTimeAsync(1_000);
  const recreated = web2.recreate();
  expect(await recreated.unrate(update)).toBe(true);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(web2.sent.filter((call) => call.name === "actOnInbox")).toHaveLength(2);
});

it("reports snooze/takeBack failures, keeps hand_off error visible, and wakes phone badge counts on snooze expiry (K7, K9)", async () => {
  // K9: snooze failure returns false and notifies; takeBack failure notifies; startThread hand_off error is not overwritten by Thread started.
  const web = app(false);
  web.results.snoozeItem = [AsyncResult.failure(Cause.fail(new Error("Snooze failed")))];
  const reportedEntry = { ...entry, reported: true as const, itemId: "item-1" };
  expect(await web.actions.snooze(reportedEntry, null, "2027-01-01T15:00:00.000Z")).toBe(false);
  expect(web.notify).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error", description: "Snooze failed" }),
  );

  web.notify.mockClear();
  web.results.actOnInbox = [AsyncResult.failure(Cause.fail(new Error("Take back failed")))];
  expect(await web.actions.takeBack(entry)).toBe(false);
  expect(web.notify).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error", description: "Take back failed" }),
  );

  web.notify.mockClear();
  web.results.actOnInbox = [AsyncResult.failure(Cause.fail(new Error("Hand-off failed")))];
  const qItem = {
    type: "user_input_request",
    requestId: RuntimeRequestId.make("q"),
    questions: [],
  } as unknown as Parameters<typeof web.actions.startThread>[1];
  expect(await web.actions.startThread(entry, qItem, "Brief")).toBe(false);
  expect(web.notify).toHaveBeenCalledTimes(1);
  expect(web.notify).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error", description: "Hand-off failed" }),
  );

  // K7: snoozed entry wakes up in phone countAtom when wall clock passes snoozedUntil.
  vi.setSystemTime(Date.parse("2027-01-01T12:00:00.000Z"));
  const registry = AtomRegistry.make();
  const machines = Atom.make([{ environmentId, connectionState: "connected" }] as never[]);
  const snoozedEntry = { ...entry, snoozedUntil: "2027-01-01T12:02:00.000Z" };
  const phone = createForkInboxPhone({
    registry,
    machinesAtom: machines,
    list: {
      inboxAtom: Atom.make({
        entries: [snoozedEntry],
        updates: [],
        briefings: [],
        more: 0,
        reach: { pending: false, unreached: [] },
      }),
      refresh: async () => {},
    } as never,
    commands: { newId: () => "id", messages: mSource, readThread: () => null } as never,
    read: async () => null,
    write: async () => {},
  });
  const uninstall = phone.install(() => () => {});
  expect(registry.get(phone.countAtom)).toBe(0);
  await vi.advanceTimersByTimeAsync(121_000);
  expect(registry.get(phone.countAtom)).toBe(1);
  uninstall();
});

it("notifies that a replied item is with the agent and moves it out of open", async () => {
  const { actions, notify, state } = app(false);
  const item = {
    type: "user_input_request",
    requestId: RuntimeRequestId.make("q"),
    questions: [{ id: "q", forkRevision: 1, header: "Ops", question: "Restart?", options: [] }],
  } as never;
  actions.say(entry, item, "Let Mateo handle this.", {
    text: "Let Mateo handle this.",
    attachments: [],
  });
  expect(notify).toHaveBeenCalledWith({
    type: "success",
    title: "With the agent",
    description: entry.title,
    about: forkInboxEntryId(entry),
  });
  expect(state().outgoing).toMatchObject([{ text: "Let Mateo handle this.", phase: "sending" }]);
});

const talked = {
  type: "user_input_request",
  requestId: RuntimeRequestId.make("q"),
  questions: [{ id: "q", forkRevision: 1, header: "Ops", question: "Restart?", options: [] }],
} as never;

/** A server whose list says what `rows` holds, one read after another, the last one for good. */
function lagging(rows: readonly (ForkInboxEntry | null | "unreadable")[]) {
  let read = -1;
  let last: ForkInboxEntry | null = entry;
  const made = app(false, {
    undoesReplies: true,
    listed: () => last,
    refresh: async () => {
      const row = rows[Math.min(++read, rows.length - 1)]!;
      if (row === "unreadable") return false;
      last = row;
      return true;
    },
  });
  const where = () => {
    const state = made.state();
    if (!last || state.closed.has(forkInboxVersionId(last))) return "gone";
    const { open } = splitForkInbox([last], 0, forkInboxHeld(state));
    return open.length ? "open" : "with the agent";
  };
  return { ...made, where };
}

it("never puts back what was sent while reads of the list are behind, or fail", async () => {
  const waits = { ...entry, talk: { id: "q", waitingSince: "2027-01-01T12:00:10.000Z" } };
  const replied = { ...entry, talk: { id: "q", news: "replied" } };
  const seen: string[] = [];
  const watch = async (where: () => string, ms: number) => {
    for (let at = 0; at < ms; at += 50) {
      await vi.advanceTimersByTimeAsync(50);
      if (seen.at(-1) !== where()) seen.push(where());
    }
  };

  const reply = lagging([entry, "unreadable", entry, waits]);
  reply.actions.say(entry, talked, "Tomorrow", { text: "Tomorrow", attachments: [] });
  expect(reply.where()).toBe("with the agent");
  await watch(reply.where, 10_000);
  expect(seen.splice(0)).toEqual(["with the agent"]);
  expect(reply.state().outgoing).toMatchObject([{ phase: "sent" }]);

  // The agent can be done before the first read that is up to date.
  const quick = lagging([entry, replied]);
  quick.actions.say(entry, talked, "Tomorrow", { text: "Tomorrow", attachments: [] });
  await watch(quick.where, 10_000);
  expect(seen.splice(0)).toEqual(["with the agent", "open"]);

  const answer = lagging([entry, "unreadable", entry, null]);
  answer.actions.answer(entry, RuntimeRequestId.make("q"), { answers: { q: "Yes" } });
  await watch(answer.where, 10_000);
  expect(seen.splice(0)).toEqual(["gone"]);
  expect(answer.state().closed.size).toBe(0);

  // A list that goes on showing it is right in the end.
  const kept = lagging([entry]);
  kept.actions.say(entry, talked, "Tomorrow", { text: "Tomorrow", attachments: [] });
  await watch(kept.where, 20_000);
  expect(seen.splice(0)).toEqual(["with the agent", "open"]);
});

it("names what was accepted, and for a series which dates, and nothing that did not accept", () => {
  const invited = (options: readonly string[], accepts: readonly string[]) =>
    ({
      type: "user_input_request",
      requestId: RuntimeRequestId.make("q"),
      questions: [
        {
          id: "q",
          forkRevision: 1,
          header: "Invite",
          question: "Will you be there?",
          options: options.map((label) => ({ label, description: "" })),
          forkInvite: { event: { title: "Book club", start: "2040-01-14T18:00" } },
          ...(accepts.length ? { forkFacts: { accepts } } : {}),
        },
      ],
    }) as never;
  const did = (pick: string | undefined, accepts: readonly string[]) => {
    const { actions, state } = lagging([entry]);
    const text = pick ?? "Sure";
    const item = invited([...accepts, "Decline"], accepts);
    actions.say(entry, item, text, { text, attachments: [] }, undefined, undefined, pick);
    return state().pending[0]?.did;
  };
  const series = ["Accept all", "Accept Jan 14"];
  expect(did("Accept", ["Accept"])).toEqual({ type: "accepted", name: "Book club" });
  expect(did("Accept all", series)).toMatchObject({ name: "Book club", part: "all" });
  expect(did("Accept Jan 14", series)).toMatchObject({ name: "Book club", part: "Jan 14" });
  expect(did("Decline", series)).toBeUndefined();
  expect(did(undefined, series)).toBeUndefined();
  expect(did(undefined, [])).toBeUndefined();
});

it("undoes a reply before it leaves, and brings back one that was refused with its words", async () => {
  const { actions, session, sent, results, state, where, notify } = lagging([entry]);
  const say = () => actions.say(entry, talked, "Tomorrow", { text: "Tomorrow", attachments: [] });
  say();
  expect(state().pending).toMatchObject([{ kind: "reply", label: entry.title }]);
  expect(session.undoLatest()).toBe(true);
  expect(state()).toMatchObject({ returned: forkInboxVersionId(entry), outgoing: [] });
  expect(where()).toBe("open");
  await vi.advanceTimersByTimeAsync(5_000);
  expect(sent).toEqual([]);

  results.startTurn = [AsyncResult.failure(Cause.fail(new Error("Not allowed.")))];
  say();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(where()).toBe("open");
  expect(forkInboxUnsent(state()).size).toBe(1);
  expect(state().outgoing).toMatchObject([
    { text: "Tomorrow", phase: "failed", error: "Not allowed.", editable: true },
  ]);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
  expect(session.undoLatest()).toBe(false);
});

/** An app with a disk and a connection, and a server that only counts the messages it was handed. */
function mail() {
  const sent: unknown[] = [];
  const wire = { result: AsyncResult.success({ outcome: "sent" }) as unknown };
  let disk: string | null = null;
  const item = {
    type: "comma_draft",
    id: TurnItemId.make("d"),
    threadId,
    draftId: "c1",
    draftUpdatedAt: 1,
    recipientName: "Erin",
    recipientAddress: "erin@example.com",
    platform: "gmail",
    subject: "Dates",
    text: "Hi Erin",
  } as never;
  const start = (connectionState: "connected" | "offline") => {
    const registry = AtomRegistry.make();
    const machines = Atom.make([{ environmentId, connectionState }] as never[]);
    let alive = true;
    const phone = createForkInboxPhone({
      registry,
      machinesAtom: machines,
      list: {
        inboxAtom: Atom.make({ entries: [entry], updates: [], briefings: [] }),
        refresh: async () => {},
      } as never,
      commands: {
        newId: () => "id",
        messages: mSource,
        actOnDraft: async (value: { readonly input: unknown }) => {
          if (!alive) return new Promise(() => {});
          sent.push(value.input);
          return wire.result;
        },
        respond: async (value: { readonly input: unknown }) => {
          if (!alive) return new Promise(() => {});
          sent.push(value.input);
          return AsyncResult.success({ sequence: 1 });
        },
      } as never,
      read: async () => disk,
      write: async (saved) => {
        if (alive) disk = saved;
      },
    });
    phone.install(() => () => {});
    const state = () => registry.get(phone.session.stateAtom);
    return {
      session: phone.session,
      send: () =>
        phone.actions.sendDraft(entry, item, { type: "send", text: "My words", seenMovedAt: null }),
      discard: () => phone.actions.dismiss(entry, item),
      answer: () =>
        phone.actions.answer({ ...entry, key: "asked" }, RuntimeRequestId.make("asked"), {
          answers: { asked: "Yes" },
        }),
      connect: () =>
        registry.set(machines, [{ environmentId, connectionState: "connected" }] as never[]),
      /** What the user sees of the draft: whether it is listed, what its row says, and its text. */
      seen: () => ({
        listed: !state().closed.has(forkInboxVersionId(entry)),
        row: forkInboxReturned(state(), entry),
        text: registry.get(commaDraftEdits(environmentId, item))?.text,
      }),
      quit: async () => {
        phone.session.flush(true);
        await vi.advanceTimersByTimeAsync(0);
        // Its timers run on, since clearing them would also turn back the clock.
        alive = false;
      },
    };
  };
  return { sent, wire, start };
}
const RETURNED = { listed: true, row: "unsent", text: "My words" };

it("never sends a message to a person at a start more than a minute after the press", async () => {
  const { sent, start } = mail();
  const first = start("connected");
  first.send();
  await vi.advanceTimersByTimeAsync(2_000);
  await first.quit();
  await vi.advanceTimersByTimeAsync(58_001);
  const second = start("connected");
  await vi.advanceTimersByTimeAsync(0);
  expect(second.seen()).toEqual(RETURNED);
  // Another restart keeps both the mark and the words, and the time is still that of the press.
  await second.quit();
  const third = start("connected");
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(third.seen()).toEqual(RETURNED);
  expect(sent).toEqual([]);
  third.send();
  await vi.advanceTimersByTimeAsync(6_000);
  expect(sent).toMatchObject([{ action: { type: "send", text: "My words" } }]);
  expect(third.seen().row).toBeNull();
});

it("sends an answer pressed before a quit at the next start, and gives a message to a person back", async () => {
  const { sent, start } = mail();
  const first = start("offline");
  first.answer();
  first.send();
  await vi.advanceTimersByTimeAsync(2_000);
  await first.quit();
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(sent).toEqual([]);
  const second = start("connected");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(sent).toMatchObject([{ requestId: "asked", answers: { asked: "Yes" } }]);
  expect(second.seen()).toEqual(RETURNED);
});

it("sends it at a start within the minute, once", async () => {
  const { sent, start } = mail();
  const first = start("connected");
  first.send();
  await first.quit();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(sent).toEqual([]);
  start("connected");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(sent).toHaveLength(1);
});

it("gives a message back when its minute ends without a connection, and sends it once within it", async () => {
  const late = mail();
  const app = late.start("offline");
  app.send();
  await vi.advanceTimersByTimeAsync(59_000);
  expect(app.seen().listed).toBe(false);
  await vi.advanceTimersByTimeAsync(1_002);
  expect(app.seen()).toEqual(RETURNED);
  app.connect();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(late.sent).toEqual([]);

  const early = mail();
  const other = early.start("offline");
  other.send();
  await vi.advanceTimersByTimeAsync(50_000);
  other.connect();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(early.sent).toHaveLength(1);
});

it("never sends a message again when nobody can tell whether it went out", async () => {
  const { sent, wire, start } = mail();
  wire.result = lost(true);
  const app = start("connected");
  app.send();
  await vi.advanceTimersByTimeAsync(6_000);
  const unconfirmed = { ...RETURNED, row: "unconfirmed" };
  expect(app.seen()).toEqual(unconfirmed);
  app.session.resume();
  await app.quit();
  const next = start("connected");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(next.seen()).toEqual(unconfirmed);
  expect(sent).toHaveLength(1);

  // The app closed before any reply came.
  const cut = mail();
  cut.wire.result = new Promise(() => {});
  const closing = cut.start("connected");
  closing.send();
  await vi.advanceTimersByTimeAsync(6_000);
  await closing.quit();
  const after = cut.start("connected");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(after.seen()).toEqual(unconfirmed);
  expect(cut.sent).toHaveLength(1);
});

it("still discards a draft whenever the connection is back", async () => {
  const { sent, start } = mail();
  const app = start("offline");
  app.discard();
  await vi.advanceTimersByTimeAsync(600_000);
  app.connect();
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toMatchObject([{ action: { type: "discard" } }]);
});

/** A server that runs each command once, whatever the wire makes of its reply, and an app that quits. */
function updatesApp() {
  const ran = new Map<string, unknown>();
  const cleared = new Set<string>();
  const lowered = new Set<string>();
  const asked: unknown[] = [];
  /** What becomes of the next commands: they arrive with a reply, without one, or not at all. */
  const wire: ("ok" | "reply lost" | "never arrived" | "refused")[] = [];
  const made = { ids: 0 };
  let disk: string | null = null;
  const other = EnvironmentId.make("other");
  const update = (id: string, environment = environmentId) => ({
    environmentId: environment,
    threadId,
    botId: "bot",
    id,
    text: id,
    at: "2027-01-01T12:00:00.000Z",
  });
  const all = [update("a"), update("b"), update("c", other)];
  const start = (connected: readonly EnvironmentId[] = [environmentId, other]) => {
    const registry = AtomRegistry.make();
    const machineList = (ids: readonly EnvironmentId[]) =>
      [environmentId, other].map((id) => ({
        environmentId: id,
        connectionState: ids.includes(id) ? "connected" : "offline",
      })) as never[];
    const machines = Atom.make(machineList(connected));
    let alive = true;
    const run = async (id: string, apply: () => void) => {
      if (!alive) return new Promise(() => {});
      const fate = wire.shift() ?? "ok";
      if (fate === "never arrived") return lost(true);
      if (fate === "refused") return AsyncResult.failure(Cause.fail(new Error("Not allowed.")));
      if (!ran.has(id)) {
        ran.set(id, true);
        apply();
      }
      return fate === "ok" ? AsyncResult.success({ sequence: 1 }) : lost(true);
    };
    const phone = createForkInboxPhone({
      registry,
      machinesAtom: machines,
      list: {
        inboxAtom: Atom.make({ entries: [], updates: all, briefings: [] }),
        refresh: async () => {},
      } as never,
      commands: {
        newId: () => `id-${++made.ids}`,
        messages: mSource,
        readThread: () => ({ runtimeMode: "full-access", interactionMode: "default" }),
        startTurn: ({ input }: { input: { commandId: string } }) =>
          run(input.commandId, () => void asked.push(input)),
        actOnInbox: ({
          input,
        }: {
          input: { commandId?: string; change: ForkInboxAct["change"] };
        }) =>
          run(input.commandId ?? `id-${++made.ids}`, () => {
            const { change } = input;
            if (change.type === "acknowledge") for (const id of change.updateIds) cleared.add(id);
            if (change.type === "restore") for (const id of change.updateIds) cleared.delete(id);
            if (change.type === "lower")
              if (change.undo) lowered.delete(change.updateId);
              else lowered.add(change.updateId);
          }),
      } as never,
      read: async () => disk,
      write: async (saved) => {
        if (alive) disk = saved;
      },
    });
    phone.install(() => () => {});
    return {
      actions: phone.actions,
      session: phone.session,
      state: () => registry.get(phone.session.stateAtom),
      connect: () => registry.set(machines, machineList([environmentId, other])),
      quit: async () => {
        phone.session.flush(true);
        await vi.advanceTimersByTimeAsync(0);
        alive = false;
      },
    };
  };
  return { all, cleared, lowered, asked, wire, start };
}

it("sends what was done to updates once across a quit, and it can still be taken back", async () => {
  const { all, cleared, lowered, asked, start } = updatesApp();
  const first = start([]);
  first.actions.acknowledge(all, "3 updates");
  first.actions.lower(all[0]!);
  first.actions.ask(all[1]!, "Who is owed?", { text: "Who is owed?", attachments: [] });
  await first.quit();

  const second = start([]);
  await vi.advanceTimersByTimeAsync(0);
  expect(second.state().pending.map(({ kind }) => kind)).toEqual(["answer", "lower"]);
  expect(second.state().outgoing).toMatchObject([{ phase: "held", text: "Who is owed?" }]);
  // Never sent, so undoing them needs no server.
  expect(second.session.undoLatest()).toBe(true);
  expect(await second.actions.restoreUpdates(all)).toBe(true);
  second.connect();
  await vi.advanceTimersByTimeAsync(60_000);
  expect([cleared.size, lowered.size, asked.length]).toEqual([0, 0, 1]);

  second.actions.acknowledge(all, "3 updates");
  second.actions.lower(all[0]!);
  await second.quit();
  const third = start();
  await vi.advanceTimersByTimeAsync(60_000);
  expect([cleared.size, lowered.size, asked.length]).toEqual([3, 1, 1]);
  expect(await third.actions.restoreUpdates(all)).toBe(true);
  expect(await third.actions.unlower(all[0]!)).toBe(true);
  expect([cleared.size, lowered.size]).toEqual([0, 0]);
});

it.each(["never arrived", "reply lost"] as const)(
  "undo wins over a repeat of what it takes back, when the first try %s",
  async (fate) => {
    const { all, cleared, lowered, wire, start } = updatesApp();
    const { actions } = start();
    const [one] = all as [(typeof all)[0]];
    wire.push(fate);
    actions.acknowledge([one], "a");
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await actions.restoreUpdates([one])).toBe(true);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(cleared.size).toBe(0);

    wire.push(fate);
    actions.lower(one);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await actions.unlower(one)).toBe(true);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(lowered.size).toBe(0);
  },
);

it("restores what it can when one machine fails, and says why an update came back", async () => {
  const { all, cleared, wire, start } = updatesApp();
  const { actions, state } = start();
  actions.acknowledge(all, "3 updates");
  await vi.advanceTimersByTimeAsync(6_000);
  expect(cleared.size).toBe(3);
  wire.push("refused");
  expect(await actions.restoreUpdates(all)).toBe(false);
  expect([...cleared]).toEqual(["a", "b"]);

  wire.push("never arrived", "refused");
  actions.lower(all[0]!);
  await vi.advanceTimersByTimeAsync(60_000);
  expect([...state().errors.values()]).toEqual(["Not allowed."]);
});

it.each(["ask", "say"] as const)(
  "keeps the words of a question whose files were not ready when the app quit (%s)",
  async (how) => {
    const web = () => app(true, { undoesReplies: true }, { keepsRefused: true });
    const update = { environmentId, threadId, botId: "bot", id: "u", text: "Paid", at: "2027" };
    const first = web();
    let isReady = (_reply: { readonly text: string; readonly attachments: [] }) => {};
    const files = () =>
      new Promise<{ readonly text: string; readonly attachments: [] }>((done) => (isReady = done));
    const write = (actions: typeof first.actions) =>
      how === "ask"
        ? actions.ask(update, "Who is owed?", files)
        : actions.say(
            entry,
            { type: "user_input_request", questions: [] } as never,
            "Who is owed?",
            files,
          );
    write(first.actions);
    first.session.flush(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(first.sent).toEqual([]);
    const left = JSON.parse(JSON.stringify(first.disk()));

    const second = web();
    second.session.restore(left);
    await vi.advanceTimersByTimeAsync(60_000);
    // It waits for the user: without its files it may not be what they meant to send.
    expect(second.sent).toEqual([]);
    const [back] = second.state().outgoing;
    expect(back).toMatchObject({ phase: "failed", text: "Who is owed?", editable: true });
    expect(back?.error).toContain("files");
    expect(second.session.recall(back!.id)).toBe("Who is owed?");
    await vi.advanceTimersByTimeAsync(0);
    expect(second.disk()).toEqual([]);

    // Once the files are ready it is stored whole, and an undone one is not stored at all.
    const third = web();
    write(third.actions);
    isReady({ text: "Who is owed?", attachments: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(third.disk()).toMatchObject([{ job: { type: "message" } }]);
    expect(third.disk()[0]).not.toHaveProperty("refused");
    third.session.undoLatest();
    await vi.advanceTimersByTimeAsync(0);
    expect(third.disk()).toEqual([]);
  },
);
