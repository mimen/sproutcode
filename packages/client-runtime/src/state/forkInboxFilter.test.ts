import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import {
  arrangeForkInbox,
  createForkInboxPlaces,
  filterForkInboxRows,
  type ForkInboxFilter,
  forkInboxPicks,
} from "./forkInboxFilter.ts";
import { type ForkInboxEntry, forkInboxLines } from "./forkInboxList.ts";

const NOW = Date.parse("2027-01-11T12:00:00");
const mini = EnvironmentId.make("mini");
const m5 = EnvironmentId.make("m5");
const shell = (id: string, facts: object, environmentId = mini) => ({
  environmentId,
  id: ThreadId.make(id),
  title: id,
  projectId: "office",
  ...facts,
});
const project = (id: string, environmentId = mini) => ({
  environmentId,
  id,
  title: id,
  workspaceRoot: `/work/${id}`,
  repositoryIdentity: null,
});
const places = createForkInboxPlaces({
  shells: [
    shell("tickets", { botId: "tickets" }),
    shell("ads", { botId: "ads", projectId: "promo" }, m5),
    shell("loose", { botId: "loose" }),
    shell("door", { ownerBotThreadId: "tickets", coOwnerBotThreadIds: ["loose"] }),
    shell("mine", {}),
  ] as never,
  bots: new Map([
    ["mini\ntickets", { id: "tickets", name: "Tickets", group: "Operations", path: "" }],
    ["m5\nads", { id: "ads", name: "Ads", group: "Marketing", path: "" }],
    ["mini\nloose", { id: "loose", name: "Loose", path: "" }],
  ]) as never,
  projects: [project("office"), project("promo", m5)] as never,
  projectGrouping: {
    sidebarProjectGroupingMode: "repository",
    sidebarProjectGroupingOverrides: {},
  },
  machines: [
    { environmentId: mini, environmentLabel: "Mini" },
    { environmentId: m5, environmentLabel: "Laptop" },
  ],
  m: mSource as never,
});
const entry = (key: string, thread: string, facts: Partial<ForkInboxEntry> = {}) =>
  ({
    environmentId: thread === "ads" ? m5 : mini,
    threadId: ThreadId.make(thread),
    botId: ["door", "mine"].includes(thread) ? `thread:${thread}` : thread,
    key,
    type: "question",
    title: key,
    category: "decision",
    createdAt: "2027-01-01T12:00:00.000Z",
    ...facts,
  }) as ForkInboxEntry;
const open = [
  entry("t1", "tickets", { due: "2027-01-11", createdAt: "2027-01-03T12:00:00.000Z" }),
  entry("d1", "door", { quick: true, due: "2027-01-12", createdAt: "2027-01-05T12:00:00.000Z" }),
  entry("a1", "ads", { due: "2027-01-13", createdAt: "2027-01-04T12:00:00.000Z" }),
  entry("m1", "mine", { createdAt: "2027-01-02T12:00:00.000Z" }),
  entry("t2", "tickets", { createdAt: "2027-01-06T12:00:00.000Z" }),
];
const bot = (key: string): ForkInboxFilter => ({ level: "bot", key });
const kept = (...filters: ForkInboxFilter[]) =>
  filterForkInboxRows(open, places, filters).map(({ key }) => key);
const picks = (options: Partial<Parameters<typeof forkInboxPicks>[2]> = {}) =>
  forkInboxPicks(open, places, { filters: [], search: "", expanded: new Set(), ...options }).map(
    (section) =>
      `${section.id}: ${section.picks
        .map(({ label, count, depth }) => `${">".repeat(depth)}${label} ${count}`)
        .join(", ")}`,
  );

it("widens within a type and narrows across types", () => {
  expect(kept(bot("mini\ntickets"))).toEqual(["t1", "d1", "t2"]);
  expect(kept(bot("mini\ntickets"), bot("m5\nads"))).toEqual(["t1", "d1", "a1", "t2"]);
  expect(kept(bot("mini\ntickets"), { level: "kind", key: "thread" })).toEqual(["d1"]);
  // Being quick is a type of its own.
  expect(kept(bot("mini\ntickets"), { level: "quick", key: "quick" })).toEqual(["d1"]);
  // A thread two bots own answers to both.
  expect(kept(bot("mini\nloose"))).toEqual(["d1"]);
  expect(
    kept({ level: "department", key: "Marketing" }, { level: "machine", key: "mini" }),
  ).toEqual([]);
});

it("lists only what has open requests, nested, with counts that follow the other types", () => {
  expect(picks()).toEqual([
    "kind: Bots only 3, Threads only 2, Quick 1",
    "bots: Marketing 1, Operations 3, Loose 1",
    "projects: office 4, promo 1",
    "machines: Laptop 1, Mini 4",
  ]);
  const operations = "department\nOperations";
  const tickets = `${operations}\nbot\nmini\ntickets`;
  expect(picks({ expanded: new Set([operations, tickets]) })[1]).toBe(
    "bots: Marketing 1, Operations 3, >Tickets 3, >>door 1, Loose 1",
  );
  // Its own type still offers the others; the rest count what is left.
  expect(picks({ filters: [{ level: "department", key: "Operations" }] }).slice(0, 2)).toEqual([
    "kind: Bots only 2, Threads only 1, Quick 1",
    "bots: Marketing 1, Operations 3, Loose 1",
  ]);
  expect(picks({ search: "door" })).toEqual(["bots: door 1, door 1"]);
  // A thread no bot owns is under its project.
  expect(picks({ search: "mine" })).toEqual(["projects: mine 1"]);
});

it("groups a bot's threads under it and sorts groups by their first entry", () => {
  const draw = (
    group: Parameters<typeof arrangeForkInbox>[1]["group"],
    sort: Parameters<typeof arrangeForkInbox>[1]["sort"],
  ) =>
    forkInboxLines(arrangeForkInbox(open, { group, sort, places, nowMs: NOW }), {
      nowMs: NOW,
      unfolded: new Set(),
      fold: false,
    }).map((line) =>
      line.type === "group"
        ? `${line.depth ? "##" : "#"} ${line.key.slice(line.key.indexOf("\n") + 1)} ${line.count}`
        : line.type === "entry"
          ? line.entry.key
          : "fold",
    );
  expect(draw("bot", "due")).toEqual([
    "# tickets 3",
    "t1",
    "t2",
    "## thread:door 1",
    "d1",
    "# ads 1",
    "a1",
    "# thread:mine 1",
    "m1",
  ]);
  expect(draw("none", "newest")).toEqual(["t2", "d1", "a1", "t1", "m1"]);
  expect(draw("none", "oldest")).toEqual(["m1", "t1", "a1", "d1", "t2"]);
  // Today stays on top, whatever is newest.
  expect(draw("priority", "newest")).toEqual([
    "# today 1",
    "t1",
    "# week 2",
    "d1",
    "a1",
    "# whenever 2",
    "t2",
    "m1",
  ]);
});
