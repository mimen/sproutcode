import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import type { ForkInboxEntry } from "./forkInboxList.ts";
import { forkInboxMessageColumns, groupForkInboxMessages } from "./forkInboxMessages.ts";

const NOW = Date.parse("2027-01-11T12:00:00");
const DAY = 24 * 60 * 60_000;
const message = (key: string, by?: string, days?: number, more: Partial<ForkInboxEntry> = {}) =>
  ({
    environmentId: EnvironmentId.make("mini"),
    threadId: ThreadId.make("bot"),
    botId: "bot",
    key,
    type: "draft",
    title: key,
    category: "message",
    createdAt: "2027-01-10T12:00:00.000Z",
    ...(by
      ? { lastMessage: { by, ...(days === undefined ? {} : { at: NOW - days * DAY - 1 }) } }
      : {}),
    ...more,
  }) as ForkInboxEntry;
const open = [
  message("asked yesterday", "them", 1),
  message("asked long ago", "them", 29),
  message("asked, due today", "them", 3, { due: "2027-01-11" }),
  message("quiet for a month", "them", 30),
  message("first ever", "nobody", undefined, { createdAt: "2027-01-11T09:00:00.000Z" }),
  message("wrote it", "me", 4),
  message("nobody knows"),
  message("blast", undefined, undefined, { sendsBy: "mass" }),
];
const shown = (groups: ReturnType<typeof groupForkInboxMessages>) =>
  groups.map(({ key, entries }) => `${key}: ${entries.map((entry) => entry.key).join(", ")}`);

it("files each message by who wrote last, the most pressing first", () => {
  const groups = groupForkInboxMessages(open, "turn", { nowMs: NOW, sorted: false });
  expect(shown(groups)).toEqual([
    "waiting: asked, due today, asked long ago, asked yesterday",
    "new: first ever, quiet for a month",
    "follow-up: wrote it",
    "mass: blast",
    "other: nobody knows",
  ]);
  expect(forkInboxMessageColumns(groups, "turn").map((column) => column.length)).toEqual([1, 1, 3]);
  const picked = groupForkInboxMessages(open, "turn", { nowMs: NOW, sorted: true });
  expect(shown(picked)[0]).toBe("waiting: asked yesterday, asked long ago, asked, due today");
});

it("keeps one topic together however it is written, the largest first and the rest last", () => {
  const topics = ["Shop", undefined, "Spring fair", "spring  FAIR"].map((topic, index) =>
    message(`m${index}`, undefined, undefined, topic ? { topic } : {}),
  );
  expect(shown(groupForkInboxMessages(topics, "topic", { nowMs: NOW, sorted: true }))).toEqual([
    "Spring fair: m2, m3",
    "Shop: m0",
    "other: m1",
  ]);
});
