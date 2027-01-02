// fork: tasks
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ChatAttachmentId } from "@t3tools/contracts/chatAttachment";
import {
  ForkTask,
  type ForkTaskContent,
  forkTaskGap,
  forkTaskOutcomes,
  forkTaskPart,
} from "@t3tools/contracts/forkTasks";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { createPendingAttachmentId } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ForkTasks from "./ForkTasks.ts";
import { moveForkTasks } from "./forkTasksMove.ts";
import { HERE, testPeers } from "./forkTaskPeers.testkit.ts";
import { forkTaskMessage } from "./forkTaskText.ts";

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
};
/** As saved before outcomes, which no bot can send any more. */
const oldQuestions = ["When does it arrive?", "What is the case number?"];

/** The real service on a real database. Only the threads it writes to are stood in for. */
const setup = (
  thread: {
    archived?: boolean;
    deleted?: boolean;
    failing?: boolean;
    /** Where the bot is now. Its old thread stays behind. */
    moved?: { environmentId: string; threadId: string };
  } = {},
  peers = testPeers(),
) => {
  const sent: string[] = [];
  const files: string[] = [];
  const told = Deferred.makeUnsafe<string>();
  const left: string[] = [];
  const had = new Set<string>();
  // oxlint-disable-next-line t3code/no-mock-soup-in-tests -- a thread that is archived, deleted or out of reach
  const threads = Layer.mock(Threads.ThreadManagementService)({
    getThreadShell: (threadId) =>
      Effect.succeed({
        projectId: ProjectId.make("project:1"),
        botId: giver.botId,
        ...(thread.moved && threadId === giver.threadId
          ? { handoff: { state: "departed", ...thread.moved } }
          : {}),
        archivedAt: thread.archived ? DateTime.makeUnsafe(0) : null,
        deletedAt: thread.deleted ? DateTime.makeUnsafe(0) : null,
      }) as never,
    getThreadRecords: (_threadId, _fields, filter) =>
      Effect.succeed({ messages: filter?.messageIds?.filter((id) => had.has(id)) ?? [] }) as never,
    sendToThread: ({ threadId, messageId, text, attachments }) =>
      Effect.suspend(() => {
        if (thread.failing) return Effect.die("offline");
        if (thread.moved && threadId === giver.threadId) return Effect.die("This thread moved");
        had.add(messageId);
        sent.push(text);
        files.push(...attachments.map(({ id }) => id));
        return Deferred.succeed(told, text);
      }) as never,
    dispatch: (command) =>
      Effect.sync(() => {
        if (command.type === "thread.bot.inbox" && command.add) left.push(command.add.text);
      }) as never,
  });
  const layer = ForkTasks.layer.pipe(
    Layer.provideMerge(threads),
    Layer.provideMerge(peers),
    Layer.provideMerge(DocumentText.layer),
    Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "fork-tasks-" })),
    Layer.provideMerge(SecureRandom.layerWebCrypto),
    Layer.provideMerge(ServerSettings.layerTest({ forkTaskBotsOff: ["social"] })),
    Layer.provideMerge(SqlitePersistence.layerMemory),
    Layer.provideMerge(NodeServices.layer),
  );
  return { sent, files, left, told, thread, layer };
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
      assert.deepEqual(yield* list(tasks), { open: [], recent: [], rates: true });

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

const saveOldQuestions = Effect.fn("test.saveOldQuestions")(function* (id: string) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    UPDATE fork_items SET content_json =
      json_set(content_json, '$.questions', json(${JSON.stringify(oldQuestions)}))
    WHERE item_id = ${id}`;
});

it.effect("tells the bot what the user did, unless they undo it first", () => {
  const { layer, sent } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { task } = yield* tasks.give(giver, { content: refund, ready: true });
    yield* saveOldQuestions(task.id);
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

it.effect("takes feedback on a task, open or ended, which changes and tells nothing else", () => {
  const { layer, sent } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { task } = yield* tasks.give(giver, { content: refund, ready: true });
    const rate = (rating: "less" | "more" | null, more: object = {}) =>
      // A screen from before the last change may say so too.
      tasks.act({ taskId: task.id, version: 99, action: { type: "rate", rating, ...more } });
    const feedback = { rating: "less", reason: "Not worth asking", words: "Just call them" };
    yield* rate("more");
    yield* rate("less", { reason: feedback.reason, words: feedback.words });
    const open = yield* list(tasks);
    assert.isTrue(open.rates);
    assert.deepEqual(open.open, [{ ...task, feedback }] as never);
    yield* tasks.act({ taskId: task.id, version: 1, action: { type: "done" } });
    assert.deepEqual((yield* list(tasks)).recent[0]?.feedback, feedback as never);
    yield* rate(null);
    assert.notProperty((yield* list(tasks)).recent[0], "feedback");
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.lengthOf(sent, 1);
    assert.notInclude(sent[0]!, "Just call them");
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
    assert.deepEqual(yield* list(tasks), { open: [], recent: [], rates: true });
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
    assert.deepEqual(yield* sql`SELECT 1 FROM fork_items WHERE tell_at IS NOT NULL`, []);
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

const form: ForkTaskContent = {
  ...refund,
  outcomes: [
    {
      label: "I got the refund",
      questions: [
        { id: "date", label: "Arrives on", question: "When does it arrive?" },
        { id: "case", label: "Case number", question: "What is the case number?" },
      ],
    },
    { label: "They said no" },
  ],
};
it.effect("tells the bot which outcome it was, with what was filled in and the files", () => {
  const { layer, sent, files } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { attachmentsDir } = yield* ServerConfig.ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const { task } = yield* tasks.give(giver, { content: form, ready: true });
    const id = createPendingAttachmentId(".txt");
    yield* fs.makeDirectory(attachmentsDir, { recursive: true });
    yield* fs.writeFileString(`${attachmentsDir}/${id}.txt`, "Refund 64.10");
    const letter = {
      type: "file" as const,
      id: ChatAttachmentId.make(id),
      name: "letter.txt",
      mimeType: "text/plain",
      sizeBytes: 12,
    };
    const act = (version: number, outcome: string) =>
      tasks.act({
        taskId: task.id,
        version,
        action: {
          type: "done",
          outcome,
          fields: { date: "January 20", old: "x" },
          files: [letter],
        },
      });
    assert.equal((yield* act(1, "Something else").pipe(Effect.flip)).reason, "changed");
    const done = yield* act(1, "I got the refund");
    assert.deepEqual(done.result?.fields, { date: "January 20" });
    // The upload is gone within a day. The bot's copy has to outlive it.
    yield* fs.remove(`${attachmentsDir}/${id}.txt`);
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.include(sent[0]!, "Outcome: I got the refund");
    assert.include(sent[0]!, "When does it arrive?\nJanuary 20");
    assert.include(sent[0]!, "Not answered: What is the case number?");
    assert.include(sent[0]!, "letter.txt");
    assert.equal(files.length, 1);
    assert.isTrue(yield* fs.exists(`${attachmentsDir}/${files[0]}.txt`));
  }).pipe(Effect.scoped, Effect.provide(layer));
});

it.effect("words alone keep the task open until the bot gives it again", () => {
  const { layer, sent } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { task } = yield* tasks.give(giver, { content: form, ready: true });
    const act = (version: number, action: Parameters<typeof tasks.act>[0]["action"]) =>
      tasks.act({ taskId: task.id, version, action });
    const until = "2040-01-01T00:00:00.000Z";
    assert.equal((yield* act(1, { type: "reply", note: " " }).pipe(Effect.flip)).reason, "empty");
    yield* act(1, { type: "reply", note: "Which account?" });
    const back = yield* act(2, { type: "undo" });
    assert.deepEqual([back.state, back.waitingSince, back.result], ["ready", undefined, undefined]);
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.deepEqual(sent, []);

    yield* act(3, { type: "reply", note: "Which account?" });
    yield* act(4, { type: "reply", note: "And until when?" });
    // Putting it away does not take the words back.
    const away = yield* act(5, { type: "snooze", until });
    assert.deepEqual([away.snoozedUntil, away.waitingSince !== undefined], [until, true]);
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.equal(sent.length, 1);
    assert.include(sent[0]!, "Which account?\n\nAnd until when?");
    const [waiting] = (yield* list(tasks)).open;
    assert.deepEqual([waiting?.result, waiting?.waitingSince !== undefined], [undefined, true]);
    assert.equal((yield* act(6, { type: "undo" }).pipe(Effect.flip)).reason, "told");

    const again = yield* tasks.give(giver, {
      content: { ...form, part: "Call Dana about account 40-2291-7 by Friday." },
      ready: true,
      change: { taskId: task.id, version: 6 },
    });
    assert.deepEqual([again.task.waitingSince, again.task.snoozedUntil], [undefined, until]);
    yield* act(7, { type: "drop", note: "I sold the shop." });
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.include(sent[1]!, "I sold the shop.");
  }).pipe(Effect.provide(layer));
});

it.effect("a task saved with its own questions still reads, and takes answers either way", () => {
  const { layer, sent } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { task } = yield* tasks.give(giver, { content: refund, ready: true });
    yield* saveOldQuestions(task.id);
    const [saved] = (yield* list(tasks)).open;
    const [only] = forkTaskOutcomes(saved!, "Done");
    assert.deepEqual(
      only?.questions?.map(({ id, question }) => [id, question]),
      oldQuestions.map((question, index) => [`question-${index}`, question]),
    );
    const done = yield* tasks.act({
      taskId: task.id,
      version: 1,
      action: { type: "done", outcome: "Done", fields: { "question-1": "4471" } },
    });
    assert.deepEqual(done.result, { answers: ["", "4471"] });
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.include(sent[0]!, "What is the case number?\n4471");
    assert.include(sent[0]!, "Not answered: When does it arrive?");
  }).pipe(Effect.provide(layer));
});

it.effect("keeps a change that could not be copied for an older build, and logs which", () => {
  const { layer } = setup();
  const logged: string[] = [];
  const logger = Logger.make(({ message }) => logged.push(JSON.stringify(message)));
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const sql = yield* SqlClient.SqlClient;
    const { task } = yield* tasks.give(giver, { content: refund, ready: true });
    const copied = yield* sql`SELECT state FROM fork_tasks WHERE task_id = ${task.id}`;
    assert.deepEqual(copied, [{ state: "ready" }]);
    yield* sql`DROP TABLE fork_tasks`;
    const done = yield* tasks.act({ taskId: task.id, version: 1, action: { type: "done" } });
    assert.deepEqual([done.state, (yield* list(tasks)).open], ["done", []]);
    const line = logged.find((text) => text.includes("an older build will not see this change"));
    assert.include(line ?? "", task.id);
  }).pipe(Effect.provide(Layer.merge(layer, Logger.layer([logger]))));
});

const invoice: ForkTaskContent = {
  title: "Pay Mara Lind",
  kind: "payment",
  part: "Send it.",
  doneWhen: "It is sent.",
  minutes: 5,
  did: ["Checked the invoice against the hours"],
  why: "identity",
  stopped: "Only you can send money.",
  payment: {
    payee: "Mara Lind",
    amount: "750",
    currency: "USD",
    for: "Invoice 2027010442",
    method: "Zelle",
    to: "(619) 555-0100",
    payeeDetails: "known",
  },
};
it.effect("takes a payment without the numbers that could take money", () => {
  const { layer } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const refusal = (more: Partial<ForkTaskContent>) =>
      tasks.give(giver, { content: { ...invoice, ...more }, ready: true }).pipe(
        Effect.flip,
        Effect.map(({ message }) => message),
      );
    const by = (to: string) => refusal({ payment: { ...invoice.payment!, to } });
    for (const to of [
      "Card 4242 4242 4242 4242",
      "Chase account 000123456789",
      "Wire to 6195550100",
      "DE89 3704 0044 0532 0130 00",
    ])
      assert.include(yield* by(to), "Leave out the full card", to);
    assert.include(
      yield* refusal({ facts: [{ label: "Routing number", value: "322271627" }] }),
      "Leave out the full card",
    );
    for (const value of [
      "Chase, routing 322271627, account 000123456789",
      "Account no. 000-123-456",
    ])
      assert.include(
        yield* refusal({ facts: [{ label: "Pays into", value }] }),
        "Leave out",
        value,
      );
    assert.include(yield* refusal({ did: ["Matched routing number 322271627"] }), "Leave out");
    assert.include(yield* refusal({ did: ["Saved card 4242-4242-4242-4242"] }), "Leave out");
    const changed = { ...invoice.payment!, payeeDetails: "changed" as const };
    assert.include(yield* refusal({ payment: changed }), "payeeNote");
    assert.include(
      yield* refusal({ payment: { ...changed, payeeNote: "It went to account 000123456789." } }),
      "Leave out",
    );
    const noted = { ...changed, payeeNote: "A new address, by email." };
    const confirm = { label: "Ask Mara to confirm it", confirms: true as const };
    assert.include(yield* refusal({ payment: noted }), "confirms:true");
    const first = { payment: noted, outcomes: [confirm, { label: "Paid" }] };
    assert.include(yield* refusal(first), "after the first");
    assert.include(yield* refusal({ outcomes: [{ label: "Paid" }, confirm] }), "No other payment");
    assert.include(yield* refusal({ payment: undefined }), "needs payment");
    assert.include(yield* refusal({ kind: "computer" }), "only for the kind payment");
    const asks = [{ id: "when", label: "Sent on", question: "When did you send it?" }];
    assert.include(
      yield* refusal({ outcomes: [{ label: "Paid", questions: asks }, { label: "Not paid" }] }),
      "asks nothing more",
    );
    for (const to of ["+1 619 555 0100", "@mara", "Chase card ending 4721"]) {
      const payment = { ...invoice.payment!, to, for: `To ${to}` };
      yield* tasks.give(giver, {
        content: { ...invoice, title: `Pay Mara at ${to}`, payment },
        ready: true,
      });
    }
  }).pipe(Effect.provide(layer));
});

/**
 * What the apps of 2027-01-01 require of a task. Written out, so that a change of today's shape does
 * not change it: one task they cannot read makes their whole list unreadable.
 */
const readAsOlderApps = Schema.decodeUnknownEffect(
  Schema.Struct({
    ...Object.fromEntries(
      [
        "id",
        "threadId",
        "botId",
        "state",
        "title",
        "kind",
        "part",
        "doneWhen",
        "why",
        "stopped",
      ].map((field) => [field, Schema.NonEmptyString]),
    ),
    version: Schema.Int,
    minutes: Schema.Int,
    did: Schema.NonEmptyArray(Schema.String),
    createdAt: Schema.String,
    updatedAt: Schema.String,
  }),
);
const encodeTask = Schema.encodeEffect(ForkTask);

it.effect("takes a payment without a part, and no other task", () => {
  const { layer } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const { part: _, ...bare } = invoice;
    const { task } = yield* tasks.give(giver, { content: bare, ready: true });
    assert.strictEqual(task.part, "Pay Mara Lind $750.");
    assert.isNull(forkTaskPart(task));
    const sent = JSON.stringify(yield* encodeTask(task));
    yield* readAsOlderApps(JSON.parse(sent));
    const { payment: _payment, ...other } = bare;
    const refused = yield* tasks
      .give(giver, { content: { ...other, kind: "computer", title: "Export it" }, ready: true })
      .pipe(Effect.flip);
    assert.include(refused.message, "Say in part");
  }).pipe(Effect.provide(layer));
});

/** Its thread is deleted and T3 starts again, which keeps only what guards against a repeat. */
const loseThread = Effect.fn("test.loseThread")(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Only which threads are deleted matters here.
  yield* sql`DROP TABLE orchestration_v2_projection_threads`;
  yield* sql`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, deleted_at TEXT)`;
  yield* sql`INSERT INTO orchestration_v2_projection_threads VALUES (${giver.threadId}, 'now')`;
  yield* sql.withTransaction(moveForkTasks(sql, DateTime.formatIso(yield* DateTime.now)));
  return yield* sql<{ readonly state: string }>`
    SELECT state FROM fork_items WHERE state NOT IN ('ready', 'preparing')`;
});

it.effect("does not ask for the same payment twice, from any bot", () => {
  const { layer } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const outcomes = [{ label: "Paid" }, { label: "They want it another way" }];
    const pay = (botId: string, more: Partial<NonNullable<ForkTaskContent["payment"]>> = {}) =>
      tasks.give(
        { ...giver, botId },
        {
          content: {
            ...invoice,
            title: `Pay Mara, says ${botId}`,
            outcomes,
            payment: { ...invoice.payment!, ...more },
          },
          ready: true,
        },
      );
    const { task } = yield* pay("books");
    const again = { payee: "mara lind", amount: "750.00" };
    assert.include((yield* pay("shop", again).pipe(Effect.flip)).message, "already has");
    yield* pay("shop", { for: "Invoice 2027010443" });
    yield* tasks.act({ taskId: task.id, version: 1, action: { type: "done", outcome: "Paid" } });
    assert.include((yield* pay("club", again).pipe(Effect.flip)).message, "already finished");
    // Also when it ended otherwise, as it may have been paid before. The bot has to say why.
    yield* tasks.act({ taskId: task.id, version: 2, action: { type: "undo" } });
    yield* tasks.act({
      taskId: task.id,
      version: 3,
      action: { type: "done", outcome: outcomes[1]!.label },
    });
    assert.include((yield* pay("club", again).pipe(Effect.flip)).message, outcomes[1]!.label);
    // Also once its thread is deleted.
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.deepEqual(yield* loseThread(), [{ state: "paid" }]);
    assert.include((yield* pay("club", again).pipe(Effect.flip)).message, outcomes[1]!.label);
    yield* pay("club", { ...again, method: "Venmo", for: "Invoice 2027010442, by Venmo" });
  }).pipe(Effect.provide(layer));
});

it.effect("a payment to confirm first comes back once its bot asked", () => {
  const { layer, sent } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const payment = {
      ...invoice.payment!,
      payeeDetails: "changed" as const,
      payeeNote: "A new address, by email. Earlier ones went to (619) 555-0100.",
    };
    const content = {
      ...invoice,
      payment,
      outcomes: [{ label: "Paid" }, { label: "Ask Mara to confirm it", confirms: true as const }],
    };
    const { task } = yield* tasks.give(giver, { content, ready: true });
    yield* tasks.act({
      taskId: task.id,
      version: 1,
      action: { type: "done", outcome: "Ask Mara to confirm it" },
    });
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    assert.include(sent[0]!, "Nothing was paid");
    assert.deepEqual(yield* loseThread(), []);
    const known = { ...payment, payeeDetails: "known" as const };
    yield* tasks.give(giver, { content: { ...invoice, payment: known }, ready: true });
  }).pipe(Effect.provide(layer));
});

it.effect("a bank transfer or a payment page is ready only with the way there", () => {
  const { layer } = setup();
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const links = [{ label: "Invoice 88", url: "https://books.example/88" }];
    const pay = (method: string, to: string, ready: boolean, more: Partial<ForkTaskContent> = {}) =>
      tasks.give(giver, {
        content: {
          ...invoice,
          title: `Pay by ${method}, ${ready}`,
          payment: { ...invoice.payment!, method, to, for: `${method}, ${ready}` },
          ...more,
        },
        ready,
      });
    for (const method of ["ACH", "Wire", "Direct deposit"]) {
      const refused = yield* pay(method, "Chase ••4821", true).pipe(Effect.flip);
      assert.include(refused.message, "where the full details are", method);
      const open = [{ label: "Invoice 88", url: "http://books.example/88" }];
      const plain = yield* pay(method, "Chase ••4821", true, { links: open }).pipe(Effect.flip);
      assert.include(plain.message, "https", method);
      assert.equal((yield* pay(method, "Chase ••4821", false)).task.state, "preparing");
      assert.equal((yield* pay(method, "Chase ••4821", true, { links })).task.state, "ready");
    }
    const { to: _to, ...page } = { ...invoice.payment!, method: "Payment link" };
    const byLink = (url?: string) =>
      pay("Payment link", "", false, {
        payment: page,
        ...(url ? { links: [{ label: "Invoice 88", url }] } : {}),
      });
    assert.include((yield* byLink().pipe(Effect.flip)).message, "needs the address");
    const open = yield* byLink("http://pay.example/88").pipe(Effect.flip);
    assert.include(open.message, "https");
    yield* byLink("https://pay.example/88");
    const { to: _none, ...nowhere } = invoice.payment!;
    const refused = yield* pay("Zelle", "", true, { payment: nowhere }).pipe(Effect.flip);
    assert.include(refused.message, "where the money goes");
    yield* pay("Check", "Mara Lind, 1200 Linden Street, Springfield 92101", true);
  }).pipe(Effect.provide(layer));
});

it("tells a bot when a pick and its words could disagree, or words are missing", () => {
  const outcomes = [{ label: "Done" }, { label: "Something's off", words: true }];
  const said = (outcome: string, note?: string) =>
    forkTaskMessage({
      ...refund,
      outcomes,
      id: "one",
      version: 2,
      state: "done",
      result: { outcome, ...(note ? { note } : {}) },
    } as unknown as ForkTask);
  assert.notInclude(said("Done"), "contradict");
  assert.include(said("Done", "wait, not yet"), "If the words contradict the pick, ask.");
  // From an app that does not know the field.
  assert.include(said("Something's off"), "They added no words. Ask what they mean.");
  assert.include(
    forkTaskGap({ ...invoice, outcomes: [{ label: "Paid", words: true }, { label: "No" }] }) ?? "",
    "take no words",
  );
});

/** The linked machines, each with the threads that are there or left from there. */
const machines = () => {
  const got: string[] = [];
  const keys = new Set<string>();
  const state = {
    got,
    /** What the machine does with the next calls. */
    answers: "always" as "always" | "never" | "hangs" | "loses its reply",
    movedOn: {} as Record<string, { environmentId: string; label: string; threadId: string }>,
  };
  const layer = testPeers(
    ({ environmentId, tool, arguments: input }) =>
      Effect.suspend((): Effect.Effect<unknown, OrchestratorMcpFailure> => {
        const at = `${environmentId}/${input.threadId}`;
        const refused = (code: "orchestration_error" | "thread_not_sendable") =>
          Effect.fail(new OrchestratorMcpFailure({ code, message: "no" }));
        if (state.answers === "hangs") return Effect.never;
        if (state.answers === "never") return refused("orchestration_error");
        const movedTo = state.movedOn[at];
        if (tool === "t3_thread_read") return Effect.succeed({ thread: { movedTo } });
        if (movedTo) return refused("thread_not_sendable");
        const key = String(input.clientRequestId);
        if (!keys.has(key)) got.push(`${at} ${input.message}`);
        keys.add(key);
        return state.answers === "loses its reply"
          ? refused("orchestration_error")
          : Effect.succeed({});
      }) as never,
  );
  return { state, layer };
};
const laptop = { environmentId: "env:laptop", label: "Laptop", threadId: "thread:there" };
const answered = Effect.fn("test.answered")(function* (
  tasks: ForkTasks.ForkTasks["Service"],
  content = refund,
) {
  const { task } = yield* tasks.give(giver, { content, ready: true });
  yield* tasks.act({
    taskId: task.id,
    version: 1,
    action: { type: "done", note: "On the 20th." },
  });
  return task;
});
const untold = (tasks: ForkTasks.ForkTasks["Service"]) =>
  list(tasks).pipe(Effect.map(({ recent }) => recent[0]?.untold === true));

it.effect(
  "an answer follows its bot to another machine, once, also when it moved meanwhile",
  () => {
    const thread: NonNullable<Parameters<typeof setup>[0]> = {};
    const there = machines();
    const { layer, sent } = setup(thread, there.layer);
    return Effect.gen(function* () {
      const tasks = yield* ForkTasks.ForkTasks;
      yield* answered(tasks);
      // The copy left behind is often archived, and must not keep the answer.
      thread.moved = laptop;
      thread.archived = true;
      there.state.answers = "loses its reply";
      yield* TestClock.adjust("11 seconds");
      yield* tasks.tellDue;
      assert.isTrue(yield* untold(tasks));
      there.state.answers = "always";
      yield* TestClock.adjust("5 minutes");
      assert.isNull(yield* tasks.tellDue);
      assert.isFalse(yield* untold(tasks));
      assert.equal(there.state.got.length, 1);
      assert.match(there.state.got[0]!, /^env:laptop\/thread:there \[Task done/);
      assert.include(there.state.got[0]!, "On the 20th.");
      assert.deepEqual(sent, []);
    }).pipe(Effect.provide(layer));
  },
);

it.effect("an answer its bot had before it moved is not sent again", () => {
  const thread: NonNullable<Parameters<typeof setup>[0]> = {};
  const there = machines();
  const { layer, sent } = setup(thread, there.layer);
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const sql = yield* SqlClient.SqlClient;
    yield* answered(tasks);
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    // As if T3 stopped before it noted that the bot has it.
    yield* sql`UPDATE fork_items SET tell_at = updated_at`;
    thread.moved = laptop;
    assert.isNull(yield* tasks.tellDue);
    assert.deepEqual([sent.length, there.state.got.length], [1, 0]);
  }).pipe(Effect.provide(layer));
});

it.effect("an answer follows a bot that moved on, and one that came back", () => {
  const thread: NonNullable<Parameters<typeof setup>[0]> = { moved: laptop };
  const there = machines();
  const { layer, sent } = setup(thread, there.layer);
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const studio = { environmentId: "env:studio", label: "Studio", threadId: "thread:third" };
    there.state.movedOn = { "env:laptop/thread:there": studio };
    const task = yield* answered(tasks);
    yield* TestClock.adjust("11 seconds");
    assert.isNull(yield* tasks.tellDue);
    assert.match(there.state.got[0]!, /^env:studio\/thread:third /);

    const here = { environmentId: HERE, label: "Here", threadId: "thread:back" };
    there.state.movedOn = { "env:laptop/thread:there": here };
    yield* tasks.act({ taskId: task.id, version: 2, action: { type: "undo" } });
    yield* TestClock.adjust("11 seconds");
    assert.isNull(yield* tasks.tellDue);
    assert.deepEqual([there.state.got.length, sent.length], [1, 1]);
    assert.include(sent[0]!, "[Task reopened");
  }).pipe(Effect.provide(layer));
});

it.effect("a machine that sleeps or hangs keeps the answer, and the task says so", () => {
  const there = machines();
  const { layer } = setup({ moved: laptop }, there.layer);
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    yield* answered(tasks);
    assert.isFalse(yield* untold(tasks));
    yield* TestClock.adjust("11 seconds");
    for (const answers of ["never", "hangs"] as const) {
      there.state.answers = answers;
      const telling = yield* Effect.forkChild(tasks.tellDue, { startImmediately: true });
      yield* TestClock.adjust("1 minute");
      assert.isNotNull(yield* Fiber.join(telling));
      assert.isTrue(yield* untold(tasks));
      yield* TestClock.adjust("5 minutes");
    }
    there.state.answers = "always";
    assert.isNull(yield* tasks.tellDue);
    assert.isFalse(yield* untold(tasks));
    assert.equal(there.state.got.length, 1);
  }).pipe(Effect.provide(layer));
});

it.effect("what an older build left of a deleted thread is told, and refuses a repeat", () => {
  const there = machines();
  const { layer } = setup({ moved: laptop, deleted: true }, there.layer);
  return Effect.gen(function* () {
    const tasks = yield* ForkTasks.ForkTasks;
    const sql = yield* SqlClient.SqlClient;
    const move = Effect.gen(function* () {
      const now = DateTime.formatIso(yield* DateTime.now);
      return yield* sql.withTransaction(moveForkTasks(sql, now));
    });
    const left = sql`SELECT item_id AS id, state FROM fork_items ORDER BY state`;
    // Only which threads are deleted matters here: the one left behind is.
    yield* sql`DROP TABLE orchestration_v2_projection_threads`;
    yield* sql`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, deleted_at TEXT)`;
    yield* sql`INSERT INTO orchestration_v2_projection_threads VALUES (${giver.threadId}, 'x')`;
    // At the first move, and when an older build was used again after it.
    for (const first of [true, false]) {
      const name = first ? "first" : "again";
      const bill = {
        ...invoice,
        title: `Pay Mara, ${name}`,
        payment: { ...invoice.payment!, for: `Invoice ${name}` },
      };
      const unwanted = { ...refund, title: `Call the bank, ${name}` };
      there.state.answers = "always";
      const { task: paid } = yield* tasks.give(giver, { content: bill, ready: true });
      yield* tasks.act({ taskId: paid.id, version: 1, action: { type: "done" } });
      const { task: dropped } = yield* tasks.give(giver, { content: unwanted, ready: true });
      yield* tasks.act({ taskId: dropped.id, version: 1, action: { type: "drop" } });
      yield* TestClock.adjust("11 seconds");
      assert.isNull(yield* tasks.tellDue);

      there.state.answers = "never";
      there.state.got.length = 0;
      const stuck = yield* answered(tasks, { ...refund, title: `Call Dana, ${name}` });
      yield* TestClock.adjust("11 seconds");
      yield* tasks.tellDue;
      // What is left is what an older build has: its own tables, with that answer still due.
      yield* sql`DELETE FROM fork_items`;
      yield* sql`DELETE FROM fork_item_history`;
      if (first) yield* sql`DELETE FROM fork_item_moves`;
      const moved = yield* move;
      assert.sameMembers(moved.added, [paid.id, dropped.id, stuck.id]);
      assert.sameMembers(moved.ended, [paid.id, dropped.id]);
      const records = [
        { id: paid.id, state: "paid" },
        { id: dropped.id, state: "refused" },
      ];
      assert.deepEqual(yield* left, [{ id: stuck.id, state: "done" }, ...records]);
      assert.isTrue(yield* untold(tasks));

      there.state.answers = "always";
      yield* TestClock.adjust("5 minutes");
      assert.isNull(yield* tasks.tellDue);
      assert.equal(there.state.got.length, 1);
      assert.include(there.state.got[0]!, "On the 20th.");
      // Told in both tables, so its thread takes it along at the next start.
      assert.deepEqual((yield* move).ended, [stuck.id]);
      const { added, taken, ended } = yield* move;
      assert.deepEqual([added, taken, ended], [[], [], []]);
      assert.deepEqual(yield* left, records);
      assert.deepEqual(yield* sql`SELECT task_id FROM fork_tasks`, []);
      const repeat = (content: ForkTaskContent) =>
        tasks.give(giver, { content, ready: true }).pipe(Effect.flip);
      const other = { ...bill, title: "Mara's invoice" };
      assert.include((yield* repeat(other)).message, "already finished");
      assert.include((yield* repeat(unwanted)).message, "dropped");
    }
  }).pipe(Effect.provide(layer));
});
