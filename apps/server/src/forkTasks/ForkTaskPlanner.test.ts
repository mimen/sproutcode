// fork: tasks
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkTaskScheduleInput } from "@t3tools/contracts/forkTaskPlan";
import type { ForkTaskContent } from "@t3tools/contracts/forkTasks";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as ServerConfig from "../config.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ForkTaskPlanner from "./ForkTaskPlanner.ts";
import * as ForkTasks from "./ForkTasks.ts";
import { testPeers } from "./forkTaskPeers.testkit.ts";

const shop = { threadId: ThreadId.make("thread:shop"), botId: "shop" };
const scheduler = { threadId: ThreadId.make("thread:scheduler"), botId: "scheduler" };
const errand = (title: string): ForkTaskContent => ({
  title,
  kind: "errand",
  part: "Take it there.",
  doneWhen: "It is there.",
  minutes: 15,
  did: ["Found the receipt"],
  why: "place",
  stopped: "Someone has to carry it.",
  place: { name: "Orchard Hardware", address: "12 Orchard Street" },
});
// Monday morning, January 2, 2040, in Los Angeles.
const NOW = Date.parse("2040-01-02T17:00:00Z");
const calendar: NonNullable<ForkTaskScheduleInput["calendar"]> = {
  timeZone: "America/Los_Angeles",
  readAt: "2040-01-02T17:00:00Z",
  from: "2040-01-02",
  to: "2040-01-15",
  events: [
    {
      id: "lunch",
      title: "Lunch",
      start: "2040-01-03T12:00:00-08:00",
      end: "2040-01-03T13:00:00-08:00",
    },
  ],
};
const at = (from: string, to: string, day = "2040-01-03") => ({
  start: `${day}T${from}`,
  end: `${day}T${to}`,
});

const setup = Effect.gen(function* () {
  yield* TestClock.setTime(NOW);
  const tasks = yield* ForkTasks.ForkTasks;
  const planner = yield* ForkTaskPlanner.ForkTaskPlanner;
  const give = (title: string) =>
    tasks.give(shop, { content: errand(title), ready: true }).pipe(Effect.map(({ task }) => task));
  const [brackets, lantern] = [yield* give("Return the brackets"), yield* give("Get the lantern")];
  const say = (input: ForkTaskScheduleInput) => planner.schedule(scheduler, input);
  const refusal = (input: ForkTaskScheduleInput) =>
    say(input).pipe(
      Effect.flip,
      Effect.map(({ message }) => message),
    );
  const shown = Stream.runHead(planner.plans).pipe(
    Effect.map((plan) => Option.getOrThrow(plan)?.blocks ?? null),
  );
  const later = Effect.gen(function* () {
    yield* TestClock.adjust("11 seconds");
    yield* tasks.tellDue;
    yield* planner.tellDue;
  });
  return { tasks, planner, brackets, lantern, say, refusal, shown, later };
});
const withLayer = <A, E>(
  test: (
    sent: string[],
  ) => Effect.Effect<A, E, ForkTasks.ForkTasks | ForkTaskPlanner.ForkTaskPlanner>,
) => {
  const sent: string[] = [];
  // oxlint-disable-next-line t3code/no-mock-soup-in-tests -- only what the scheduler's thread is sent
  const threads = Layer.mock(Threads.ThreadManagementService)({
    getThreadShell: () =>
      Effect.succeed({
        projectId: ProjectId.make("project:1"),
        archivedAt: null,
        deletedAt: null,
      }) as never,
    sendToThread: ({ threadId, text }) =>
      Effect.sync(() => {
        if (threadId === scheduler.threadId) sent.push(text);
      }) as never,
  });
  return test(sent).pipe(
    Effect.provide(
      ForkTaskPlanner.layer.pipe(
        Layer.provideMerge(ForkTasks.layer),
        Layer.provideMerge(threads),
        Layer.provideMerge(testPeers()),
        Layer.provideMerge(DocumentText.layer),
        Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "fork-plan-" })),
        Layer.provideMerge(SecureRandom.layerWebCrypto),
        Layer.provideMerge(ServerSettings.layerTest({})),
        Layer.provideMerge(SqlitePersistence.layerMemory),
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
  );
};

it.effect("only the scheduler suggests times, in free time that is long enough", () =>
  withLayer(() =>
    Effect.gen(function* () {
      const { planner, brackets, lantern, say, refusal, shown } = yield* setup;
      assert.isNull(yield* shown);
      const other = yield* planner.schedule(shop, { calendar }).pipe(Effect.flip);
      assert.include(other.message, "Only the scheduler");
      const both = [brackets.id, lantern.id];
      assert.include(
        yield* refusal({ suggest: [{ taskIds: both, ...at("13:00", "14:00") }] }),
        "Read the calendar first",
      );
      yield* say({ calendar });
      const suggest = (from: string, to: string, more = {}) =>
        refusal({ suggest: [{ taskIds: both, ...at(from, to), ...more }] });
      assert.include(yield* suggest("11:45", "12:30"), "free time only");
      assert.include(yield* suggest("13:00", "13:30", { travel: 25 }), "need 55");
      assert.include(
        yield* refusal({
          suggest: [
            { taskIds: [brackets.id], ...at("13:00", "13:15") },
            { taskIds: [brackets.id], ...at("14:00", "14:15") },
          ],
        }),
        "another suggestion",
      );
      // A refused call leaves everything as it was.
      assert.deepEqual(yield* shown, []);

      const one = { taskIds: both, ...at("13:00", "14:00"), travel: 25 };
      const [first] = (yield* say({ suggest: [one] })).blocks;
      assert.deepInclude(first, { state: "suggested", start: "2040-01-03T13:00" });
      // The same one again is the same block, and a closed one does not come back.
      assert.deepEqual((yield* say({ suggest: [one] })).blocks, [first!]);
      yield* planner.plan({ type: "ignore", blockId: first!.id, version: first!.version });
      const after = yield* say({ suggest: [one] });
      assert.deepEqual(after.blocks, []);
      assert.include(after.notes[0]!, "closed this same suggestion");
    }),
  ),
);

it.effect("asks the scheduler to book a pick once it is too late to undo", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { planner, brackets, lantern, say, shown, later } = yield* setup;
      const taskIds = [brackets.id, lantern.id];
      const [idea] = (yield* say({
        calendar,
        suggest: [{ taskIds, ...at("13:00", "14:00"), travel: 25 }],
      })).blocks;
      const pick = (version: number, time: ReturnType<typeof at>, ids = taskIds) =>
        planner
          .plan({ type: "schedule", taskIds: ids, ...time, block: { blockId: idea!.id, version } })
          .pipe(Effect.map(({ block }) => block!));
      const booking = yield* pick(1, at("13:00", "15:00"));
      const back = yield* planner.plan({ type: "undo", blockId: idea!.id, version: 2 });
      assert.deepInclude(back.block, { state: "suggested", end: "2040-01-03T14:00" });
      yield* later;
      assert.deepEqual(sent, []);

      yield* pick(booking.version + 1, at("13:00", "15:00"));
      yield* later;
      assert.equal(sent.length, 1);
      assert.include(sent[0]!, "Book the time");
      assert.include(sent[0]!, "2040-01-03T13:00-08:00 to 2040-01-03T15:00-08:00");
      assert.include(sent[0]!, "65 minutes more");
      assert.include(sent[0]!, "12 Orchard Street");
      const late = yield* planner
        .plan({ type: "undo", blockId: idea!.id, version: 4 })
        .pipe(Effect.flip);
      assert.equal(late.reason, "told");
      // The list of suggestions never takes a time the user picked.
      const all = yield* say({
        suggest: [],
        booked: [{ blockId: idea!.id, version: 4, eventId: "event-1" }],
      });
      assert.deepInclude(all.blocks[0], { state: "scheduled", eventId: "event-1" });

      // Another time, with one task left out, moves the same event.
      yield* pick(5, at("09:00", "10:00", "2040-01-04"), [brackets.id]);
      yield* later;
      assert.include(sent[1]!, "move event event-1");
      assert.notInclude(sent[1]!, "Get the lantern");
      const [moved] = yield* shown.pipe(Effect.map((blocks) => blocks!));
      assert.deepEqual(moved!.taskIds, [brackets.id]);
    }),
  ),
);

it.effect("says what was in the way, and a change of mind still frees the event", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { planner, brackets, say, shown, later } = yield* setup;
      yield* say({ calendar });
      const pick = (time: ReturnType<typeof at>) =>
        planner
          .plan({ type: "schedule", taskIds: [brackets.id], ...time })
          .pipe(Effect.map(({ block }) => block!));
      const refused = (time: ReturnType<typeof at>) =>
        pick(time).pipe(
          Effect.flip,
          Effect.map(({ reason }) => reason),
        );
      assert.equal(yield* refused(at("08:00", "08:30", "2040-01-02")), "passed");
      assert.equal(yield* refused(at("08:00", "08:30", "2040-02-02")), "invalid");

      const block = yield* pick(at("12:15", "12:30"));
      yield* later;
      assert.include(sent[0]!, "lies over something");
      assert.notInclude(sent[0]!, "Lunch");
      const ref = { blockId: block.id, version: block.version };
      yield* say({ failed: [{ ...ref, reason: "A call was booked there." }] });
      assert.deepInclude((yield* shown)![0], { state: "failed" });
      const [again] = (yield* say({
        suggest: [{ taskIds: [brackets.id], ...at("14:00", "14:15") }],
      })).blocks;
      assert.deepInclude(again, { state: "suggested", problem: "A call was booked there." });

      const second = yield* planner.plan({
        type: "schedule",
        taskIds: [brackets.id],
        ...at("14:00", "14:15"),
        block: { blockId: again!.id, version: 1 },
      });
      yield* later;
      // Cleared while the scheduler was writing the event.
      yield* planner.plan({ type: "clear", blockId: again!.id, version: 2 });
      const { notes } = yield* say({
        booked: [{ blockId: again!.id, version: second.block!.version, eventId: "event-2" }],
      });
      assert.include(notes[0]!, "wait for the message");
      yield* later;
      assert.include(sent.at(-1)!, "Delete event event-2");
      assert.deepEqual(yield* shown, []);
    }),
  ),
);

it.effect("frees a time once every task in it is over, unless that is undone", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { tasks, planner, brackets, lantern, say, shown, later } = yield* setup;
      yield* say({ calendar });
      yield* planner.plan({
        type: "schedule",
        taskIds: [brackets.id, lantern.id],
        ...at("14:00", "15:00"),
      });
      yield* later;
      const done = (task: typeof brackets, version = 1) =>
        tasks.act({ taskId: task.id, version, action: { type: "done" } });
      yield* done(brackets);
      yield* later;
      assert.equal((yield* shown)!.length, 1);
      yield* done(lantern);
      yield* planner.tellDue;
      yield* tasks.act({ taskId: lantern.id, version: 2, action: { type: "undo" } });
      yield* later;
      assert.equal((yield* shown)!.length, 1);
      assert.equal(sent.length, 1);
      yield* done(lantern, 3);
      yield* later;
      assert.include(sent[1]!, "Free a time");
      assert.deepEqual(yield* shown, []);
    }),
  ),
);

it.effect("suggests a new time for what was not done, and leaves the past on the calendar", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { planner, brackets, lantern, say, shown, later } = yield* setup;
      yield* say({ calendar });
      const pick = (task: typeof brackets, time: ReturnType<typeof at>) =>
        planner.plan({ type: "schedule", taskIds: [task.id], ...time });
      const { block: first } = yield* pick(brackets, at("14:00", "15:00"));
      const { block: second } = yield* pick(lantern, at("15:00", "16:00"));
      yield* later;
      yield* say({
        booked: [first!, second!].map(({ id, version }) => ({
          blockId: id,
          version,
          eventId: `event-${id}`,
        })),
      });
      yield* TestClock.adjust("2 days");
      yield* say({ suggest: [{ taskIds: [brackets.id], ...at("09:00", "09:15", "2040-01-05") }] });
      assert.deepEqual(
        (yield* shown)!.map(({ state }) => state),
        ["scheduled", "suggested"],
      );
      yield* planner.plan({ type: "clear", blockId: second!.id, version: 2 });
      yield* later;
      assert.equal(sent.length, 2);
      assert.equal((yield* shown)!.length, 1);
    }),
  ),
);
