import { expect, it } from "vite-plus/test";

import { forkTaskFolder } from "./forkTaskFolder.ts";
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
  expect(forkTaskFolder(tasks, [], NOW, "hands")).toEqual({
    today: 2,
    parts: [
      { kind: "conversation", today: 1 },
      { kind: "errand", today: 1 },
      { kind: "hands", today: 0 },
      { kind: "garden", today: 0 },
    ],
  });
  expect(forkTaskFolder([], [], NOW, undefined)).toEqual({ today: 0, parts: [] });
});
