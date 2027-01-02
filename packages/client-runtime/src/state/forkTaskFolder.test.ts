import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import { forkTaskFolder } from "./forkTaskFolder.ts";
import { forkTaskDue } from "./forkTaskText.ts";
import type { ForkTaskEntry } from "./forkTasks.ts";

const NOW = Date.parse("2027-01-11T12:00:00");
const task = (id: string, kind: string, date?: string) =>
  ({
    id,
    environmentId: "mini",
    kind,
    minutes: 5,
    ...(date ? { deadline: { date, lost: "It." } } : {}),
  }) as unknown as ForkTaskEntry;

it("lists the kinds that hold something, the open one, and one it does not know", () => {
  const tasks = [
    task("call", "conversation", "2027-01-11"),
    task("late", "errand", "2027-01-08"),
    task("later", "errand", "2027-02-01"),
    task("dig", "garden"),
  ];
  expect(forkTaskFolder(tasks, [], "hands")).toEqual({
    count: 4,
    parts: [
      { kind: "conversation", count: 1 },
      { kind: "errand", count: 2 },
      { kind: "hands", count: 0 },
      { kind: "garden", count: 1 },
    ],
  });
  expect(forkTaskFolder([], [], undefined)).toEqual({ count: 0, parts: [] });
});

it("calls a task late on its last day and after it", () => {
  const due = (day: string) => forkTaskDue(day, NOW, "en-US", mSource as never);
  expect(["2027-01-10", "2027-01-11", "2027-01-12"].map((day) => due(day).late)).toEqual([
    true,
    true,
    false,
  ]);
  expect(due("2027-01-12").label).toBe("Jan 12");
});
