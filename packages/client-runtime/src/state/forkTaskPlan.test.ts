import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ForkTaskBlock, ForkTaskBlockId } from "@t3tools/contracts/forkTaskPlan";
import { ForkTaskId } from "@t3tools/contracts/forkTasks";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import {
  forkTaskAsk,
  forkTaskBlockKey,
  forkTaskChoosing,
  forkTaskFirstChoice,
  forkTaskGroups,
  forkTaskResized,
  forkTaskTimeAt,
} from "./forkTaskPlan.ts";
import {
  forkTaskConfirmLabel,
  forkTaskStatusLabel,
  forkTaskTimeLabel,
  forkTaskTimeNote,
} from "./forkTaskPlanText.ts";
import { arrangeForkTasks, type ForkTaskEntry, forkTaskKey } from "./forkTasks.ts";

const mini = EnvironmentId.make("mini");
// Tuesday, January 12, 11:20 AM in Los Angeles.
const NOW = Date.parse("2027-01-12T19:20:00Z");
const words = { locale: "en-US", hour12: true, m: mSource };
const task = (id: string, more: Partial<ForkTaskEntry> = {}): ForkTaskEntry => ({
  environmentId: mini,
  id: ForkTaskId.make(id),
  threadId: ThreadId.make("shop"),
  botId: "shop",
  state: "ready",
  version: 1,
  createdAt: "2027-01-10T10:00:00.000Z",
  updatedAt: "2027-01-10T10:00:00.000Z",
  title: id,
  kind: "errand",
  part: "Take it",
  doneWhen: "It is there",
  minutes: 15,
  did: ["Found it"],
  why: "place",
  stopped: "It has to be carried",
  ...more,
});
const brackets = task("brackets", { deadline: { date: "2027-01-15", lost: "The refund" } });
const lantern = task("lantern", { minutes: 10 });
const call = task("call", { kind: "conversation" });
const open = [brackets, lantern, call];
const block = (id: string, more: Partial<ForkTaskBlock> = {}): ForkTaskBlock => ({
  id: ForkTaskBlockId.make(id),
  state: "suggested",
  version: 1,
  taskIds: [lantern.id, brackets.id],
  start: "2027-01-14T13:00",
  end: "2027-01-14T14:15",
  timeZone: "America/Los_Angeles",
  travel: 45,
  updatedAt: "2027-01-12T10:00:00.000Z",
  ...more,
});
const groupsOf = (...blocks: ForkTaskBlock[]) =>
  forkTaskGroups(
    open,
    new Map([
      [mini, { threadId: ThreadId.make("scheduler"), readAt: "2027-01-12T19:00:00.000Z", blocks }],
    ]),
    NOW,
  );
const week = {
  timeZone: "America/Los_Angeles",
  readAt: "2027-01-12T19:00:00.000Z",
  from: "2027-01-11",
  to: "2027-01-24",
  events: [
    { title: "Supplier", start: "2027-01-12T14:00", end: "2027-01-12T20:30" },
    { title: "Market", start: "2027-01-13T09:00", end: "2027-01-13T20:30" },
    { title: "Lunch", start: "2027-01-14T12:00", end: "2027-01-14T13:00" },
    { title: "Away", start: "2027-01-15", end: "2027-01-16", busy: true },
  ],
};

it("keeps tasks with a time together, and drops a suggestion whose time came", () => {
  const groups = groupsOf(
    block("idea"),
    block("old", { start: "2027-01-12T09:00", end: "2027-01-12T10:00", taskIds: [call.id] }),
  );
  expect(groups.map(({ key, status }) => [key, status])).toEqual([["mini\nidea", "suggested"]]);
  const passed = groupsOf(
    block("idea"),
    block("done", {
      state: "scheduled",
      start: "2027-01-12T09:00",
      end: "2027-01-12T10:00",
      taskIds: [call.id, ForkTaskId.make("finished")],
    }),
  );
  expect(passed.map(({ status, tasks }) => [status, tasks.length])).toEqual([
    ["passed", 1],
    ["suggested", 2],
  ]);
  // A new time for what could not be booked says both what was in the way and why now.
  const [again] = groupsOf(block("again", { problem: "Lunch is there.", reason: "On your way." }));
  expect(forkTaskTimeNote(again!)).toBe("Lunch is there.\nOn your way.");
  // One of the two matches a filter: both stay, and one counts.
  const errands = arrangeForkTasks([lantern], groups).find(({ kind }) => kind === "errand")!;
  expect([errands.groups.length, errands.count, errands.tasks]).toEqual([1, 1, []]);
});

it("offers the free time that is long enough and before the deadline", () => {
  const groups = groupsOf(block("idea"));
  const ask = forkTaskAsk(forkTaskKey(brackets), open, groups)!;
  expect(ask.tasks).toEqual([lantern, brackets]);
  const choice = forkTaskFirstChoice(ask);
  const choosing = forkTaskChoosing(ask, choice, week, groups, NOW, () => "");
  expect([choosing.need, choosing.minutes, choosing.ready]).toEqual([75, 75, true]);
  expect(choosing.fits).toEqual([
    { start: "2027-01-12T11:30", end: "2027-01-12T14:00" },
    { start: "2027-01-14T08:00", end: "2027-01-14T12:00" },
    { start: "2027-01-14T13:00", end: "2027-01-14T21:00" },
  ]);
  const at = (day: string, minute: number) => forkTaskTimeAt(choosing, day, minute, 20).start;
  expect(at("2027-01-12", 13 * 60)).toBe("2027-01-12T12:45");
  // Outside free time it takes the half hour, and says what it lies over.
  expect(at("2027-01-13", 10 * 60 + 40)).toBe("2027-01-13T10:30");
  const over = { ...choice, window: forkTaskTimeAt(choosing, "2027-01-13", 640, 20) };
  expect(forkTaskChoosing(ask, over, week, groups, NOW, () => "").over?.title).toBe("Market");

  // More room keeps the start while it fits there, and is chosen again where it does not.
  const before = { ...choice, window: { start: "2027-01-14T10:30", end: "2027-01-14T11:45" } };
  expect(forkTaskResized(before, choosing.calendar, 90)?.end).toBe("2027-01-14T12:00");
  expect(forkTaskResized(before, choosing.calendar, 120)).toBeNull();
});

it("names a time nobody confirmed apart from one that could not be booked", () => {
  const label = (more: Partial<ForkTaskBlock>) =>
    forkTaskStatusLabel(groupsOf(block("one", { state: "failed", ...more }))[0]!, mSource);
  expect([label({}), label({ unconfirmed: true })]).toEqual(["Not booked", "Not confirmed"]);
});

it("takes the same time again where nobody knows whether it was booked", () => {
  const groups = groupsOf(block("lost", { state: "failed", problem: "Not confirmed." }));
  const ask = forkTaskAsk(groups[0]!.key, open, groups)!;
  const { start, end } = groups[0]!.block;
  const same = { ...forkTaskFirstChoice(ask), window: { start, end } };
  expect(forkTaskChoosing(ask, same, week, groups, NOW, () => "").ready).toBe(true);
});

it("does not ask to confirm what is already scheduled, and shows other times on the week", () => {
  const groups = groupsOf(
    block("mine", { state: "scheduled", eventId: "e1" }),
    block("other", {
      state: "booking",
      taskIds: [call.id],
      start: "2027-01-14T08:00",
      end: "2027-01-14T09:00",
    }),
  );
  const ask = forkTaskAsk(forkTaskBlockKey(mini, ForkTaskBlockId.make("mine")), open, groups)!;
  const choice = forkTaskFirstChoice(ask);
  const events = [
    ...week.events,
    { id: "e1", title: "2 tasks", start: "2027-01-14T13:00", end: "2027-01-14T14:15" },
  ];
  const choosing = forkTaskChoosing(ask, choice, { ...week, events }, groups, NOW, () => "Call");
  expect(choosing.ready).toBe(false);
  expect(choosing.over).toBeNull();
  expect(choosing.calendar.events.map(({ title }) => title)).toContain("Call");
  const fewer = { ...choice, without: [forkTaskKey(lantern)] };
  expect(forkTaskChoosing(ask, fewer, week, groups, NOW, () => "").ready).toBe(true);
});

it("names a time the way someone says it", () => {
  const label = (day: string) =>
    forkTaskTimeLabel({ start: `${day}T13:00`, end: `${day}T14:15` }, week.timeZone, NOW, words);
  expect(["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-21"].map(label)).toEqual(
    [
      "Yesterday, 1 to 2:15 PM",
      "Today, 1 to 2:15 PM",
      "Tomorrow, 1 to 2:15 PM",
      "Thursday, 1 to 2:15 PM",
      "January 21, 1 to 2:15 PM",
    ],
  );
  const window = { start: "2027-01-14T13:00", end: "2027-01-14T14:15" };
  expect(forkTaskConfirmLabel(window, week.timeZone, 2, NOW, words)).toBe(
    "Do them Thursday at 1 PM",
  );
});
