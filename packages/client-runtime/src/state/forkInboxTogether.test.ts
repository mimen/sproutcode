import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { isForkSnoozedForever } from "@t3tools/contracts/forkSnoozeNews";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { mSource } from "gt-i18n";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  createForkInboxActions,
  type ForkInboxClient,
  type ForkInboxJob,
  forkInboxJobMachines,
  forkInboxSends,
  replayForkInboxJob,
} from "./forkInboxActions.ts";
import { forkInboxUpdateId } from "./forkInboxAtoms.ts";
import { type ForkInboxEntry, forkInboxVersionId } from "./forkInboxList.ts";
import { createForkInboxSelection, planForkInboxSelection } from "./forkInboxSelection.ts";
import { createForkInboxSession } from "./forkInboxSession.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const mini = EnvironmentId.make("mini");
const studio = EnvironmentId.make("studio");
const entry = (key: string, more: Partial<ForkInboxEntry> = {}): ForkInboxEntry => ({
  environmentId: mini,
  threadId: ThreadId.make("bot"),
  botId: "bot",
  key,
  version: "1",
  type: "question",
  title: key,
  category: "decision",
  createdAt: "2027-01-01T12:00:00.000Z",
  ...more,
});
const update = (id: string, threadId = "bot") => ({
  environmentId: mini,
  threadId: ThreadId.make(threadId),
  botId: threadId,
  id,
  text: id,
  at: "2027-01-01T12:00:00.000Z",
});

function app() {
  const sent: { readonly name: string; readonly input: Record<string, unknown> }[] = [];
  const refuse = new Set<string>();
  const offline = new Set<string>();
  /** What the server holds by now, where its bot rewrote one. */
  const revisions = new Map<string, number>();
  const command = (name: string) => async (value: { readonly input: object }) => {
    const input = value.input as Record<string, unknown>;
    sent.push({ name, input });
    return (
      refuse.has(String(input.requestId))
        ? AsyncResult.failure(Cause.fail(new Error("It closed.")))
        : AsyncResult.success({})
    ) as never;
  };
  const refresh = vi.fn(async () => true);
  const notify = vi.fn();
  let ids = 0;
  const unused = command("unexpected") as never;
  const client: ForkInboxClient = {
    respond: unused,
    dismiss: command("dismiss"),
    startTurn: unused,
    actOnInbox: command("actOnInbox"),
    snoozeQuestion: command("snoozeQuestion"),
    snoozeItem: command("snoozeItem"),
    actOnDraft: unused,
    answerSecret: unused,
    scheduleTask: unused,
    interruptTurn: unused,
    cancelQueuedRun: unused,
    readThread: () => null,
    refresh,
    listed: () => null,
    readItem: async ({ key, threadId }) =>
      ({
        item: {
          type: "user_input_request",
          responseMode: "message",
          threadId,
          requestId: RuntimeRequestId.make(key),
          questions: [{ id: "decision", forkRevision: revisions.get(key) ?? 1 }],
        },
      }) as never,
    newId: () => `id-${++ids}`,
    messages: mSource,
    notify,
    holds: true,
  };
  const registry = AtomRegistry.make();
  const session = createForkInboxSession<ForkInboxJob>({
    registry,
    windowMs: 1_000,
    holding: {
      save: async () => {},
      reachable: (job) => forkInboxJobMachines(job).every((id) => !offline.has(id)),
      replay: (job, submission) => replayForkInboxJob(client, job, submission),
      stillOpen: () => true,
      sends: forkInboxSends(client, () => {}),
      retryMs: 1_000,
    },
  });
  return {
    actions: createForkInboxActions(client, session),
    selection: createForkInboxSelection(registry),
    session,
    registry,
    state: () => registry.get(session.stateAtom),
    sent,
    refuse,
    offline,
    revisions,
    refresh,
    notify,
  };
}

it("takes back everything done at once, before any of it has left", async () => {
  const { actions, session, state, sent } = app();
  actions.dismissTogether(["a", "b", "c"].map((key) => entry(key)));
  await vi.advanceTimersByTimeAsync(900);
  expect(state().closed.size).toBe(3);
  expect(state().pending.at(-1)?.together?.count).toBe(3);
  expect(session.undoLatest()).toBe(true);
  expect(state().closed.size).toBe(0);
  // None of them was being read, so none opens.
  expect(state().returned).toBeNull();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(sent).toEqual([]);
  expect(session.undoLatest()).toBe(false);
});

it("sends each once, reads the list once, and keeps only what failed selected", async () => {
  const { actions, selection, registry, state, sent, refuse, revisions, refresh, notify } = app();
  const entries = Array.from({ length: 12 }, (_, index) => entry(`q${index}`));
  const ids = entries.map(forkInboxVersionId);
  selection.all(ids);
  refuse.add("q3");
  // Its bot rewrote this one, and the user never saw what it asks now.
  revisions.set("q5", 2);
  selection.act(ids);
  actions.dismissTogether(entries);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(sent.map(({ input }) => input.requestId)).toHaveLength(11);
  expect(sent.some(({ input }) => input.requestId === "q5")).toBe(false);
  expect(refresh).toHaveBeenCalledOnce();
  const { errors, pending, closed } = state();
  expect(new Set(errors.keys())).toEqual(new Set([ids[3], ids[5]]));
  expect([pending, closed.size]).toEqual([[], 0]);
  const plan = planForkInboxSelection(
    registry.get(selection.atom),
    errors,
    { open: entries, updates: [] },
    0,
  );
  expect([plan.count, plan.failed]).toEqual([2, 2]);
  // One line says it, not a notice for each.
  expect(notify).not.toHaveBeenCalled();
});

it("does not let a machine that is away hold up the others", async () => {
  const { actions, state, sent, offline, session } = app();
  offline.add(studio);
  expect(isForkSnoozedForever(INDEFINITE_SNOOZE_UNTIL)).toBe(true);
  actions.snoozeTogether(
    [
      entry("here"),
      entry("away", { environmentId: studio }),
      entry("bot-item", { reported: true, itemId: "I-1" as never }),
    ],
    INDEFINITE_SNOOZE_UNTIL,
  );
  await vi.advanceTimersByTimeAsync(3_000);
  expect(sent.map(({ name }) => name).toSorted()).toEqual(["snoozeItem", "snoozeQuestion"]);
  expect(state().pending).toMatchObject([{ held: true }]);
  offline.clear();
  session.resume();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent.at(-1)?.input).toMatchObject({
    requestId: "away",
    revision: 1,
    snoozedUntil: INDEFINITE_SNOOZE_UNTIL,
  });
  expect(state().pending).toEqual([]);
});

it("clears the updates of one bot with one command", async () => {
  const { actions, sent } = app();
  actions.acknowledgeTogether([update("one"), update("other", "second"), update("two")]);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(sent.map(({ input }) => input.change)).toEqual([
    { type: "acknowledge", updateIds: ["one", "two"] },
    { type: "acknowledge", updateIds: ["other"] },
  ]);
});

it("picks a range, and leaves out what would start a run or cannot be put off", () => {
  const { selection, registry } = app();
  const open = [
    entry("a"),
    entry("card", { type: "secret" }),
    entry("live", { version: "" }),
    entry("b"),
  ];
  const ids = open.map(forkInboxVersionId);
  selection.toggle(ids[0]!, false);
  selection.rangeTo(ids[3]!, ids);
  selection.rangeTo(ids[1]!, ids);
  expect([...registry.get(selection.atom).picked]).toEqual(ids.slice(0, 2));
  selection.all([...ids, forkInboxUpdateId(update("news"))]);
  const plan = planForkInboxSelection(
    registry.get(selection.atom),
    new Map(),
    { open, updates: [update("news")] },
    0,
  );
  expect(plan.count).toBe(5);
  expect(plan.dismiss.map(({ key }) => key)).toEqual(["a", "live", "b"]);
  expect(plan.snooze.map(({ key }) => key)).toEqual(["a", "card", "b"]);
  expect(plan.gotIt.map(({ id }) => id)).toEqual(["news"]);
});
