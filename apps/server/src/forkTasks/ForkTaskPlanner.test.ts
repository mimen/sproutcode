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
import * as ForkCalendarReader from "./ForkCalendarReader.ts";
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
    /** The scheduler's thread, as a run of it goes on or ends. */
    thread: { activeRunId: string | null },
    /** What T3 reads itself. Null where it can't. */
    google: {
      read: ForkCalendarReader.ForkCalendarReader["Service"]["read"];
    },
  ) => Effect.Effect<
    A,
    E,
    | ForkTasks.ForkTasks
    | ForkTaskPlanner.ForkTaskPlanner
    | Layer.Services<typeof ForkTaskPlanner.layer>
  >,
) => {
  const sent: string[] = [];
  const thread = { activeRunId: null as string | null };
  // oxlint-disable-next-line t3code/no-mock-soup-in-tests -- only what the scheduler's thread is sent
  const threads = Layer.mock(Threads.ThreadManagementService)({
    getThreadShell: () =>
      Effect.succeed({
        projectId: ProjectId.make("project:1"),
        archivedAt: null,
        deletedAt: null,
        activeRunId: thread.activeRunId,
      }) as never,
    sendToThread: ({ threadId, text }) =>
      Effect.sync(() => {
        if (threadId === scheduler.threadId) sent.push(text);
      }) as never,
  });
  const google = { read: () => Effect.succeed(null) } as Parameters<typeof test>[2];
  const reader = Layer.succeed(ForkCalendarReader.ForkCalendarReader, {
    read: (input) => google.read(input),
  });
  return test(sent, thread, google).pipe(
    Effect.provide(
      ForkTaskPlanner.layer.pipe(
        Layer.provideMerge(ForkTasks.layer),
        Layer.provideMerge(threads),
        Layer.provideMerge(reader),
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
      assert.isUndefined((yield* shown)![0]!.unconfirmed);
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

/** One time that was picked and told to the scheduler, which has said nothing yet. */
const picked = Effect.gen(function* () {
  const all = yield* setup;
  const { planner, brackets, say, later } = all;
  yield* say({ calendar });
  const pick = (time: ReturnType<typeof at>, block?: { blockId: never; version: number }) =>
    planner
      .plan({
        type: "schedule",
        taskIds: [brackets.id],
        ...time,
        ...(block ? { block } : {}),
      })
      .pipe(Effect.map((result) => result.block!));
  const asked = yield* pick(at("14:00", "14:15"));
  yield* later;
  const ref = (version: number) => ({ blockId: asked.id as never, version });
  const wait = (time: Parameters<typeof TestClock.adjust>[0]) =>
    Effect.andThen(TestClock.adjust(time), planner.tellDue);
  return { ...all, pick, asked, ref, wait };
});

it.effect("says so once the scheduler never confirmed a time, and a late report still wins", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { say, shown, asked, ref, wait } = yield* picked;
      yield* wait("8 minutes");
      assert.deepInclude((yield* shown)![0], { state: "booking", version: 1 });
      yield* wait("3 minutes");
      const [late] = (yield* shown)!;
      assert.deepInclude(late, { state: "failed", unconfirmed: true, version: 2 });
      assert.include(late!.problem!, "hasn't confirmed");
      assert.equal(sent.length, 1);
      // It reports the version it was asked for, twice.
      const booked = [{ ...ref(asked.version), eventId: "event-1" }];
      const first = yield* say({ booked });
      assert.deepEqual(first.notes, []);
      assert.deepInclude(first.blocks[0], { state: "scheduled", eventId: "event-1" });
      assert.isUndefined(first.blocks[0]!.problem);
      assert.isUndefined(first.blocks[0]!.unconfirmed);
      const again = yield* say({ booked });
      assert.deepEqual([again.notes, again.blocks], [[], first.blocks]);
      yield* wait("2 days");
      assert.equal(sent.length, 1);
    }),
  ),
);

it.effect("waits longer while the scheduler is at work, but not forever, and over a restart", () =>
  withLayer((_, thread) =>
    Effect.gen(function* () {
      const { planner, shown, wait } = yield* picked;
      thread.activeRunId = "run:1";
      yield* wait("30 minutes");
      assert.deepInclude((yield* shown)![0], { state: "booking" });
      // A server that starts again knows of it from what is saved.
      const restarted = yield* Effect.provide(
        ForkTaskPlanner.ForkTaskPlanner,
        Layer.fresh(ForkTaskPlanner.layer),
      );
      assert.notStrictEqual(restarted, planner);
      assert.isNotNull(yield* restarted.tellDue);
      thread.activeRunId = null;
      yield* restarted.tellDue;
      assert.deepInclude((yield* shown)![0], { state: "failed" });
    }),
  ),
);

it.effect("gives up on a run that never ends", () =>
  withLayer((_, thread) =>
    Effect.gen(function* () {
      const { shown, wait } = yield* picked;
      thread.activeRunId = "run:1";
      yield* wait("61 minutes");
      assert.deepInclude((yield* shown)![0], { state: "failed" });
    }),
  ),
);

it.effect("asks again in a way that makes no second event", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { say, pick, shown, later, ref, asked, wait } = yield* picked;
      yield* wait("11 minutes");
      yield* pick(at("15:00", "15:15"), ref(2));
      yield* later;
      assert.include(sent[1]!, "[Book the time");
      assert.include(sent[1]!, "may have added an event");
      assert.include(sent[1]!, "2040-01-03T14:00-08:00 to 2040-01-03T14:15-08:00");
      // The report of the first try is about a time the user gave up.
      const { notes, blocks } = yield* say({
        booked: [{ ...ref(asked.version), eventId: "event-1" }],
      });
      assert.include(notes[0]!, "the user changed this block");
      assert.deepInclude(blocks[0], { state: "booking", start: "2040-01-03T15:00" });
      // A move that nobody confirms says what the calendar may still show.
      yield* say({ booked: [{ ...ref(3), eventId: "event-1" }] });
      yield* pick(at("16:00", "16:15"), ref(4));
      yield* later;
      assert.include(sent[2]!, "move event event-1");
      assert.notInclude(sent[2]!, "may have added");
      yield* wait("11 minutes");
      const [moved] = (yield* shown)!;
      assert.deepInclude(moved, { state: "failed", eventId: "event-1" });
      assert.include(moved!.problem!, "old time");
    }),
  ),
);

it.effect("a time put away that may be on the calendar is freed there too", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { planner, say, shown, later, asked, ref, wait } = yield* picked;
      yield* wait("11 minutes");
      // What the page's cross does to a time that is not booked.
      yield* planner.plan({ type: "ignore", ...ref(2) });
      yield* later;
      assert.include(sent[1]!, "[Free a time");
      assert.deepEqual(yield* shown, []);
      // Booked all the same: the scheduler hears which event to delete.
      const { notes } = yield* say({ booked: [{ ...ref(asked.version), eventId: "event-1" }] });
      assert.include(notes[0]!, "wait for the message");
      yield* later;
      assert.include(sent[2]!, "Delete event event-1");
      yield* say({ removed: [asked.id] });
      yield* wait("2 hours");
      assert.deepEqual(yield* shown, []);
      assert.equal(sent.length, 3);
    }),
  ),
);

it.effect("a time that nobody confirmed is gone comes back to the page", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { planner, say, shown, later, pick, asked, ref, wait } = yield* picked;
      yield* say({ booked: [{ ...ref(asked.version), eventId: "event-1" }] });
      yield* planner.plan({ type: "clear", ...ref(2) });
      yield* later;
      assert.include(sent[1]!, "Delete event event-1");
      yield* wait("11 minutes");
      const [back] = (yield* shown)!;
      assert.deepInclude(back, { state: "failed", eventId: "event-1" });
      assert.include(back!.problem!, "may still be on your calendar");
      // Picked again, it is the same event, if that is still there.
      yield* pick(at("15:00", "15:15"), ref(back!.version));
      yield* later;
      assert.include(sent[2]!, "move event event-1");
      assert.include(sent[2]!, "If it is gone, add one new event");
    }),
  ),
);

it.effect("a second thought that is taken back changes nothing about the first report", () =>
  withLayer((sent) =>
    Effect.gen(function* () {
      const { planner, say, pick, shown, later, asked, ref, wait } = yield* picked;
      yield* pick(at("15:00", "15:15"), ref(1));
      yield* planner.plan({ type: "undo", ...ref(2) });
      yield* later;
      assert.equal(sent.length, 1);
      const { notes } = yield* say({ booked: [{ ...ref(asked.version), eventId: "event-1" }] });
      assert.deepEqual(notes, []);
      assert.deepInclude((yield* shown)![0], { state: "scheduled", start: "2040-01-03T14:00" });
      // Cleared and picked again before the scheduler says that the first is gone.
      yield* planner.plan({ type: "clear", ...ref(4) });
      yield* later;
      yield* wait("11 minutes");
      yield* pick(at("16:00", "16:15"), ref(6));
      yield* say({ removed: [asked.id] });
      const [block] = (yield* shown)!;
      assert.deepInclude(block, { state: "booking", start: "2040-01-03T16:00" });
      assert.isUndefined(block!.eventId);
      yield* later;
      assert.include(sent.at(-1)!, "[Book the time");
      assert.notInclude(sent.at(-1)!, "event-1");
    }),
  ),
);

const dentist = {
  id: "dentist",
  title: "Dentist",
  start: "2040-01-03T14:00:00-08:00",
  end: "2040-01-03T15:00:00-08:00",
};
/** Lets what goes on in the background end. */
const settle = TestClock.adjust("1 millis");

it.effect("reads the calendar when the days are opened, and only once the copy is old", () =>
  withLayer((_sent, _thread, google) =>
    Effect.gen(function* () {
      const { planner, say } = yield* setup;
      const asked: string[] = [];
      google.read = ({ from, until }) =>
        Effect.sync(() => {
          asked.push(`${from} ${until}`);
          return [...calendar.events, dentist];
        });
      const open = Stream.runHead(planner.weeks).pipe(
        Effect.map(Option.getOrThrow),
        Effect.tap(() => settle),
      );
      // Nobody reads for a scheduler that never did.
      assert.isNull(yield* open);
      yield* say({ calendar });
      yield* open;
      assert.deepEqual(asked, []);

      yield* TestClock.adjust("1 day");
      // The last copy is there at once, and the new one follows.
      assert.equal((yield* open)!.events.length, 1);
      const read = (yield* open)!;
      assert.deepEqual(asked, ["2040-01-02 2040-01-18"]);
      assert.deepInclude(read, { from: "2040-01-03", to: "2040-01-16" });
      assert.deepEqual(
        read.events.map(({ id }) => id),
        ["lunch", "dentist"],
      );

      // What the scheduler read before that is older, whenever it arrives.
      const { readAt } = yield* say({ calendar });
      assert.equal(readAt, read.readAt);
      assert.equal((yield* open)!.events.length, 2);
      const newer = { ...calendar, readAt: "2040-01-03T17:02:00Z" };
      yield* TestClock.adjust("2 minutes");
      yield* say({ calendar: newer });
      assert.equal((yield* open)!.events.length, 1);
    }),
  ),
);

it.effect("keeps the last copy when a reading fails or comes back empty", () =>
  withLayer((sent, _thread, google) =>
    Effect.gen(function* () {
      const { planner, say } = yield* setup;
      yield* say({ calendar });
      const answers: Array<typeof google.read> = [
        () => Effect.fail(new ForkCalendarReader.CalendarUnread({ reason: "refused" })),
        () => Effect.succeed([]),
        () => Effect.succeed(null),
      ];
      for (const read of answers) {
        google.read = read;
        yield* TestClock.adjust("4 minutes");
        yield* Stream.runHead(planner.weeks);
        yield* settle;
        const week = Option.getOrThrow(yield* Stream.runHead(planner.weeks))!;
        assert.equal(week.events.length, 1);
        assert.equal(Date.parse(week.readAt), NOW);
      }
      assert.deepEqual(sent, []);
      // Read again still reaches the scheduler then, once.
      for (let press = 0; press < 2; press++) {
        yield* planner.plan({ type: "refresh" });
        yield* settle;
      }
      assert.equal(sent.length, 1);
      assert.include(sent[0]!, "Read the calendar");
      google.read = () => Effect.succeed([dentist]);
      yield* TestClock.adjust("10 minutes");
      yield* planner.plan({ type: "refresh" });
      yield* settle;
      assert.equal(sent.length, 1);
    }),
  ),
);

it.effect("a time that was taken meanwhile goes back to the user, not to the scheduler", () =>
  withLayer((sent, _thread, google) =>
    Effect.gen(function* () {
      const { planner, brackets, lantern, say, shown, later } = yield* setup;
      yield* say({ calendar });
      google.read = () => Effect.succeed([...calendar.events, dentist]);
      yield* TestClock.adjust("1 minute");
      const pick = (task: typeof brackets, time: ReturnType<typeof at>) =>
        planner.plan({ type: "schedule", taskIds: [task.id], ...time });
      const { block } = yield* pick(brackets, at("14:30", "14:45"));
      yield* settle;
      // Undo is still the user's until then.
      assert.deepInclude((yield* shown)![0], { state: "booking" });
      yield* later;
      assert.deepEqual(sent, []);
      assert.deepInclude((yield* shown)![0], {
        id: block!.id,
        state: "failed",
        problem: "Something new is on your calendar at that time.",
      });
      // Now they see it, so picking it again is a choice.
      yield* planner.plan({
        type: "schedule",
        taskIds: [brackets.id],
        ...at("14:30", "14:45"),
        block: { blockId: block!.id, version: block!.version + 1 },
      });
      yield* later;
      assert.include(sent[0]!, "The user saw that and chose it");
      yield* pick(lantern, at("16:00", "16:15"));
      yield* later;
      assert.notInclude(sent[1]!, "The user saw that");
    }),
  ),
);
