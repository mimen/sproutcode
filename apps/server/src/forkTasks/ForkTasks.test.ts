// fork: tasks
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkTaskContent } from "@t3tools/contracts/forkTasks";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ForkTasks from "./ForkTasks.ts";

const giver = { threadId: ThreadId.make("thread:books"), botId: "bookkeeping" };
const refund: ForkTaskContent = {
  title: "Get the double water charge refunded",
  kind: "conversation",
  part: "Call Dana and ask for one of the two charges back.",
  doneWhen: "You have a refund date.",
  minutes: 15,
  did: ["Matched both payments to the bank statement"],
  why: "identity",
  stopped: "They only discuss an account with its owner.",
  contact: { name: "Dana Whitlock", phone: "(415) 555-0132" },
  questions: ["When does it arrive?", "What is the case number?"],
};

/** The real service on a real database. Only the threads it writes to are stood in for. */
const setup = (thread: { archived?: boolean; deleted?: boolean; failing?: boolean } = {}) => {
  const sent: string[] = [];
  const told = Deferred.makeUnsafe<string>();
  const left: string[] = [];
  // oxlint-disable-next-line t3code/no-mock-soup-in-tests -- a thread that is archived, deleted or out of reach
  const threads = Layer.mock(Threads.ThreadManagementService)({
    getThreadShell: () =>
      Effect.succeed({
        projectId: ProjectId.make("project:1"),
        botId: giver.botId,
        archivedAt: thread.archived ? DateTime.makeUnsafe(0) : null,
        deletedAt: thread.deleted ? DateTime.makeUnsafe(0) : null,
      }) as never,
    sendToThread: ({ text }) =>
      Effect.suspend(() => {
        if (thread.failing) return Effect.die("offline");
        sent.push(text);
        return Deferred.succeed(told, text);
      }) as never,
    dispatch: (command) =>
      Effect.sync(() => {
        if (command.type === "thread.bot.inbox" && command.add) left.push(command.add.text);
      }) as never,
  });
  const layer = ForkTasks.layer.pipe(
    Layer.provideMerge(threads),
    Layer.provideMerge(SecureRandom.layerWebCrypto),
    Layer.provideMerge(ServerSettings.layerTest({ forkTaskBotsOff: ["social"] })),
    Layer.provideMerge(SqlitePersistence.layerMemory),
    Layer.provideMerge(NodeServices.layer),
  );
  return { sent, left, told, thread, layer };
};
const list = Effect.fn("test.list")(function* (tasks: ForkTasks.ForkTasks["Service"]) {
  return Option.getOrThrow(yield* Stream.runHead(tasks.snapshots));
});

it.effect(
  "takes a task from any bot not turned off, with what the user needs, and only once",
  () => {
    const { layer } = setup();
    return Effect.gen(function* () {
      const tasks = yield* ForkTasks.ForkTasks;
      const refusal = (from: ForkTasks.ForkTaskGiver, content: ForkTaskContent) =>
        tasks.give(from, { content, ready: true }).pipe(
          Effect.flip,
          Effect.map(({ message }) => message),
        );
      assert.include(yield* refusal({ ...giver, botId: "social" }, refund), "may not hand");
      assert.include(yield* refusal({ ...giver, botId: null }, refund), "may not hand");
      assert.include(
        yield* refusal(giver, { ...refund, contact: { name: "Dana Whitlock" } }),
        "how to reach them",
      );
      const { contact: _contact, ...errand } = refund;
      assert.include(yield* refusal(giver, { ...errand, kind: "errand" }), "place");
      assert.deepEqual(yield* list(tasks), { open: [], recent: [] });

      // Talking in person needs a place, not a number.
      const inPerson = { ...errand, title: "Talk to Dana", place: { name: "The water office" } };
      yield* tasks.give(giver, { content: { ...inPerson, person: "Dana" }, ready: true });
      const { task } = yield* tasks.give(giver, { content: refund, ready: true });
      assert.include(yield* refusal(giver, refund), task.id);
      yield* tasks.act({ taskId: task.id, version: 1, action: { type: "drop" } });
      assert.include(yield* refusal(giver, refund), "dropped");
    }).pipe(Effect.provide(layer));
  },
);

it.effect("tells the bot what the user did, unless they undo it first", () => {
  const { layer, sent } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { task } = yield* tasks.give(giver, { content: refund, ready: true });
    const act = (version: number, action: Parameters<typeof tasks.act>[0]["action"]) =>
      tasks.act({ taskId: task.id, version, action });

    yield* act(1, { type: "done", answers: ["January 20", ""], note: "Dana was kind" });
    yield* TestClock.adjust("5 seconds");
    assert.equal((yield* act(2, { type: "undo" })).state, "ready");
    yield* TestClock.adjust("1 minute");
    yield* tasks.tellDue;
    assert.deepEqual(sent, []);

    yield* act(3, { type: "done", answers: ["January 20", ""], note: "Dana was kind" });
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.equal(sent.length, 1);
    assert.include(sent[0]!, "When does it arrive?\nJanuary 20");
    assert.include(sent[0]!, "Not answered: What is the case number?");
    assert.include(sent[0]!, "Dana was kind");

    // Once it was told, taking it back is news too.
    yield* act(4, { type: "undo" });
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.include(sent[1]!, "Task reopened");
    assert.equal((yield* list(tasks)).open.length, 1);
  }).pipe(Effect.provide(layer));
});

it.effect("a handed back task is the bot's again, and a stale screen changes nothing", () => {
  const { layer } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { task } = yield* tasks.give(giver, { content: refund, ready: false });
    const change = (version: number, content = refund) =>
      tasks.give(giver, { content, ready: true, change: { taskId: task.id, version } });
    yield* change(1);
    const stale = yield* tasks
      .act({ taskId: task.id, version: 1, action: { type: "drop" } })
      .pipe(Effect.flip);
    assert.equal(stale.reason, "changed");

    yield* tasks.act({
      taskId: task.id,
      version: 2,
      action: { type: "hand-back", reason: "missing" },
    });
    // It has not read why yet.
    assert.include((yield* change(3).pipe(Effect.flip)).message, "Wait for the message");
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    const [back] = yield* tasks.listFor(giver);
    assert.deepEqual([back?.state, back?.result?.reason], ["handed-back", "missing"]);

    const again = yield* change(3, { ...refund, script: "Ask for the December bill too." });
    assert.deepEqual([again.task.state, again.task.result], ["ready", undefined]);
    yield* tasks.withdraw(giver, task.id);
    const gone = yield* tasks
      .act({ taskId: task.id, version: 5, action: { type: "undo" } })
      .pipe(Effect.flip);
    assert.equal(gone.reason, "withdrawn");
    assert.deepEqual(yield* list(tasks), { open: [], recent: [] });
  }).pipe(Effect.provide(layer));
});

it.effect("keeps trying a thread it cannot reach, and leaves a note in an archived one", () => {
  const { layer, sent, left, thread } = setup({ failing: true });
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const sql = yield* SqlClient.SqlClient;
    const finish = Effect.fn("test.finish")(function* (title: string) {
      const { task } = yield* tasks.give(giver, { content: { ...refund, title }, ready: true });
      yield* tasks.act({ taskId: task.id, version: 1, action: { type: "done" } });
    });
    yield* finish("First");
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.deepEqual(sent, []);
    thread.failing = false;
    yield* TestClock.adjust("6 minutes");
    yield* tasks.tellDue;
    assert.equal(sent.length, 1);

    thread.archived = true;
    yield* finish("Second");
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.equal(left.length, 1);
    thread.archived = false;
    thread.deleted = true;
    yield* finish("Third");
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.deepEqual([sent.length, left.length], [1, 1]);
    assert.deepEqual(yield* sql`SELECT 1 FROM fork_tasks WHERE tell_at IS NOT NULL`, []);
  }).pipe(Effect.provide(layer));
});

it.effect("tells it by itself once the time to undo is over", () => {
  const { layer, told } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { task } = yield* tasks.give(giver, { content: refund, ready: true });
    yield* tasks.act({ taskId: task.id, version: 1, action: { type: "drop" } });
    // As after a restart: it was not running when the user pressed Drop.
    yield* Effect.forkScoped(tasks.start());
    const text = yield* Effect.forkScoped(Deferred.await(told));
    yield* TestClock.adjust("11 seconds");
    assert.include(yield* Fiber.join(text), "Task dropped");
  }).pipe(Effect.scoped, Effect.provide(layer));
});
