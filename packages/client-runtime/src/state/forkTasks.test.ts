import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ForkTaskId, type ForkTask } from "@t3tools/contracts/forkTasks";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import { forkPhoneHref, forkPhoneNumber } from "./forkInboxText.ts";
import { createForkInboxPlaces } from "./forkInboxFilter.ts";
import {
  arrangeForkTasks,
  createForkTaskDrafts,
  filterForkTasks,
  findForkTaskKind,
  forkTaskAnswers,
  forkTaskChecked,
  forkTaskKey,
  forkTaskPicks,
  forkTaskUndo,
  mergeForkTasks,
  NO_FORK_TASK_FILTERS,
  splitForkTasks,
} from "./forkTasks.ts";
import {
  forkTaskAmountLabel,
  forkTaskDayLabel,
  forkTaskEndedLabel,
  forkTaskKindLabel,
  forkTaskPaymentLine,
  isForkTaskDayOver,
} from "./forkTaskText.ts";

const mini = EnvironmentId.make("mini");
const laptop = EnvironmentId.make("laptop");
const task = (id: string, botId: string, more: Partial<ForkTask> = {}): ForkTask => ({
  id: ForkTaskId.make(id),
  threadId: ThreadId.make(botId),
  botId,
  state: "ready",
  version: 1,
  createdAt: "2027-01-10T10:00:00.000Z",
  updatedAt: "2027-01-10T10:00:00.000Z",
  title: id,
  kind: "conversation",
  part: "Call",
  doneWhen: "They answered",
  minutes: 15,
  did: ["Found the number"],
  why: "voice",
  stopped: "They only talk to you",
  ...more,
});
const list = mergeForkTasks([
  {
    environmentId: mini,
    label: "Mini",
    connectionState: "connected",
    result: AsyncResult.success({
      open: [
        task("tax", "books", {
          state: "preparing",
          minutes: 5,
          deadline: { date: "2027-01-12", lost: "" },
        }),
        task("refund", "books"),
        task("rent", "studio", { minutes: 90 }),
        task("insurance", "insurance", { minutes: 20, deadline: { date: "2027-01-22", lost: "" } }),
        task("tiles", "studio", { kind: "errand", place: { name: "Lab" } }),
      ],
      recent: [],
    }),
  },
  {
    environmentId: laptop,
    label: "Laptop",
    connectionState: "error",
    result: AsyncResult.success({ open: [task("wifi", "home", { kind: "hands" })], recent: [] }),
  },
]);
const places = createForkInboxPlaces({
  shells: [],
  bots: new Map([
    ["mini\nbooks", { id: "books", name: "Bookkeeping", group: "Money", path: "" }],
    ["mini\ninsurance", { id: "insurance", name: "Insurance", group: "Money", path: "" }],
    ["mini\nstudio", { id: "studio", name: "Studio Manager", path: "" }],
    ["laptop\nhome", { id: "home", name: "Home Admin", path: "" }],
  ]) as never,
  projects: [],
  projectGrouping: {
    sidebarProjectGroupingMode: "repository",
    sidebarProjectGroupingOverrides: {},
  },
  machines: [],
  m: mSource as never,
});
const ids = (tasks: readonly { readonly id: string }[]) => tasks.map(({ id }) => id);

it("lists every machine's tasks by kind, what can be done soonest first", () => {
  expect(arrangeForkTasks(list.open).map(({ kind, tasks }) => [kind, ids(tasks)])).toEqual([
    ["payment", []],
    ["conversation", ["insurance", "refund", "rent", "tax"]],
    ["computer", []],
    ["errand", ["tiles"]],
    ["hands", ["wifi"]],
  ]);
  expect(list.open.filter(({ offline }) => offline).map(({ id }) => id)).toEqual(["wifi"]);
  expect(list.reach.unreached.map(({ label }) => label)).toEqual(["Laptop"]);
});

it("narrows by department, bot, length and place, and counts what each would show", () => {
  const money = { ...NO_FORK_TASK_FILTERS, from: { level: "department", key: "Money" } } as const;
  expect(ids(filterForkTasks(list.open, places, money))).toEqual(["tax", "refund", "insurance"]);
  const short = { ...money, length: "15" } as const;
  expect(ids(filterForkTasks(list.open, places, short))).toEqual(["tax", "refund"]);
  expect(
    forkTaskPicks(list.open, places, short).map(({ label, count, depth, chosen }) => [
      label,
      count,
      depth,
      chosen,
    ]),
  ).toEqual([
    ["Money", 2, 0, true],
    ["Bookkeeping", 2, 1, false],
    ["Home Admin", 1, 0, false],
    ["Studio Manager", 1, 0, false],
  ]);
  expect(
    ids(filterForkTasks(list.open, places, { ...NO_FORK_TASK_FILTERS, length: "long" })),
  ).toEqual(["rent"]);
  expect(
    ids(filterForkTasks(list.open, places, { ...NO_FORK_TASK_FILTERS, place: "Lab" })),
  ).toEqual(["tiles"]);
});

it("reads a deadline as a day where the reader is", () => {
  const evening = Date.parse("2027-01-12T23:30:00");
  expect(isForkTaskDayOver("2027-01-12", evening)).toBe(false);
  expect(isForkTaskDayOver("2027-01-11", evening)).toBe(true);
  expect(forkTaskDayLabel("2027-01-22", evening, "en-US")).toBe("Jan 22");
  expect(forkTaskDayLabel("2028-01-22", evening, "en-US")).toBe("Jan 22, 2028");
});

it("does not call the list empty when the only machine could not read it", () => {
  const { loading, answered, reach } = mergeForkTasks([
    {
      environmentId: mini,
      label: "Mini",
      connectionState: "connected",
      result: AsyncResult.failure(Cause.fail("busy")),
    },
  ]);
  expect([loading, answered, reach.unreached.map(({ label }) => label)]).toEqual([
    false,
    false,
    ["Mini"],
  ]);
  expect(list.answered).toBe(true);
});

it("keeps an answer with its question, and brings back what was sent after an undo", () => {
  const drafts = createForkTaskDrafts();
  const asked = {
    ...task("refund", "books", { questions: ["When?", "Which?"] }),
    environmentId: mini,
  };
  const key = forkTaskKey(asked);
  const typed = drafts.answer(new Map(), key, "When?", "Friday");
  const reordered = { ...asked, questions: ["Which?", "When?"] };
  expect(forkTaskAnswers(reordered, drafts.of(typed, key))).toEqual(["", "Friday"]);

  const after = (action: "done" | "hand-back" | "drop", result: ForkTask["result"]) => {
    const written = drafts.note(typed, key, "Dana was kind");
    const left = drafts.sent(written, key, action);
    return drafts.of(drafts.restore(left, { ...asked, ...(result ? { result } : {}) }), key);
  };
  const whole = { answers: { "When?": "Friday" }, note: "Dana was kind" };
  expect(after("done", { answers: ["Friday", ""], note: "Dana was kind" })).toEqual(whole);
  expect(after("hand-back", { note: "Dana was kind" })).toEqual(whole);
  expect(after("drop", undefined)).toEqual(whole);
});

it("dials an extension apart from the number", () => {
  expect(forkPhoneHref("(415) 555-0132 ext. 12")).toBe("tel:4155550132,12");
  expect(forkPhoneNumber("+1 415 555 0132 x12")).toBe("(415) 555-0132 x12");
  expect(forkPhoneHref("+44 20 7946 0018")).toBe("tel:+442079460018");
});

it("still shows a task of a kind added after this app was built", () => {
  const entry = { ...task("paint", "studio", { kind: "garden" }), environmentId: mini };
  expect(arrangeForkTasks([entry]).at(-1)).toMatchObject({ kind: "garden", tasks: [entry] });
  expect(forkTaskKindLabel("garden", mSource as never)).toBe("Garden");
});

it("puts a snoozed task away until its time, and takes that back without telling its bot", () => {
  const away = { snoozedUntil: "2027-01-12T09:00:00.000Z" };
  const open = [task("later", "books", away), task("now", "books")].map((entry) => ({
    ...entry,
    environmentId: mini,
  }));
  const at = (time: string) => {
    const { awake, snoozed } = splitForkTasks(open, Date.parse(time));
    return [awake.length, snoozed.length];
  };
  expect([at("2027-01-12T08:59:00Z"), at("2027-01-12T09:00:00Z")]).toEqual([
    [1, 1],
    [2, 0],
  ]);
  expect(forkTaskUndo(open[0]!)).toEqual({ type: "snooze", until: null });
  expect(forkTaskUndo(open[1]!)).toEqual({ type: "undo" });
});

it("lists a task that waits on its bot after those that can be done", () => {
  const open = [
    task("asked", "books", { waitingSince: "2027-01-10T10:00:00.000Z", minutes: 5 }),
    task("ready", "books"),
  ].map((entry) => ({ ...entry, environmentId: mini }));
  expect(
    findForkTaskKind(arrangeForkTasks(open), "conversation")!.tasks.map(({ id }) => id),
  ).toEqual(["ready", "asked"]);
});

it("checks off the likeliest outcome, unless it has something to fill in", () => {
  const draft = { answers: {}, note: " By phone " };
  const outcomes = [{ label: "It is there" }, { label: "They were closed" }];
  const plain = task("drop-off", "books", { outcomes });
  expect(forkTaskChecked(plain, draft)).toEqual({
    type: "done",
    outcome: "It is there",
    note: "By phone",
  });
  const questions = [{ id: "date", label: "Arrives on", question: "When does it arrive?" }];
  const asks = task("refund", "books", {
    outcomes: [{ label: "Refunded", questions }, outcomes[1]!],
  });
  expect(forkTaskChecked(asks, draft)).toBeNull();
  const done = { ...plain, state: "done" as const, result: { outcome: "It is there" } };
  expect(forkTaskEndedLabel(done, mSource)).toBe("It is there");
});

it("opens one kind, also an empty one, and everything for a kind that is not there", () => {
  const columns = arrangeForkTasks(list.open);
  expect(findForkTaskKind(columns, "errand")?.count).toBe(1);
  expect(findForkTaskKind(columns, "computer")?.count).toBe(0);
  expect([findForkTaskKind(columns, "garden"), findForkTaskKind(columns, undefined)]).toEqual([
    null,
    null,
  ]);
});

it("says how much, and first of all that the money goes somewhere new", () => {
  const payment = {
    payee: "Mara Lind",
    amount: "1250",
    currency: "USD",
    for: "Sound for the reading",
    method: "Zelle",
    to: "(619) 555-0100",
    payeeDetails: "known" as const,
  };
  expect([
    forkTaskAmountLabel(payment, "en-US"),
    forkTaskAmountLabel(payment, "en-US", true),
    forkTaskAmountLabel({ ...payment, amount: "64.10" }, "en-US", true),
  ]).toEqual(["$1,250.00", "$1,250", "$64.10"]);
  const draft = { answers: {}, note: "" };
  const due = (payeeDetails: "known" | "changed") =>
    task("pay", "books", { kind: "payment", payment: { ...payment, payeeDetails } });
  expect(forkTaskChecked(due("known"), draft)).toEqual({ type: "done" });
  expect(forkTaskChecked(due("changed"), draft)).toBeNull();
  expect(forkTaskPaymentLine(payment, mSource).text).toBe("Sound for the reading");
  expect(forkTaskPaymentLine({ ...payment, payeeDetails: "changed" }, mSource)).toEqual({
    text: "Changed details",
    careful: true,
  });
});
