import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import {
  arrangeForkInbox,
  createForkInboxPlaces,
  type ForkInboxGroupBy,
} from "./forkInboxFilter.ts";
import {
  type ForkInboxEntry,
  forkInboxLines,
  type ForkInboxUpdateEntry,
  groupForkInbox,
} from "./forkInboxList.ts";
import {
  forkInboxStream,
  type ForkInboxStreamLine,
  holdForkInboxStream,
} from "./forkInboxStream.ts";
import { placeForkInbox } from "./forkInboxUpdates.ts";

const NOW = Date.parse("2027-01-11T12:00:00.000Z");
const scope = {
  environmentId: EnvironmentId.make("m5"),
  threadId: ThreadId.make("bot"),
  botId: "bot",
};
const request = (key: string, facts: Partial<ForkInboxEntry> = {}): ForkInboxEntry => ({
  ...scope,
  key,
  type: "question",
  title: key,
  category: "decision",
  createdAt: "2027-01-11T11:00:00.000Z",
  ...facts,
});
const update = (id: string, more: Partial<ForkInboxUpdateEntry> = {}): ForkInboxUpdateEntry => ({
  ...scope,
  id,
  text: id,
  at: "2027-01-11T10:00:00.000Z",
  ...more,
});
const names = (lines: readonly ForkInboxStreamLine<ForkInboxEntry>[]) =>
  lines.map((line) => {
    if (line.type === "group") return `# ${line.key} ${line.count}`;
    const name =
      line.type === "update"
        ? `${line.beside ? "  " : ""}${line.update.id}`
        : line.type === "entry"
          ? line.entry.key
          : "fold";
    return "closed" in line && line.closed ? `${name} closed` : name;
  });
const stream = (
  open: readonly ForkInboxEntry[],
  updates: readonly ForkInboxUpdateEntry[],
  group: ForkInboxGroupBy = "priority",
) =>
  forkInboxStream(
    forkInboxLines(
      group === "none"
        ? [{ key: "none", entries: open, bare: true }]
        : groupForkInbox(open, "priority", NOW),
      {
        nowMs: NOW,
        unfolded: new Set(),
        fold: true,
      },
    ),
    placeForkInbox({ open, updates }, NOW),
    { group },
  );

const open = [request("deposit", { due: "2027-01-11" }), request("printer")];
const updates = [update("rig is up"), update("sold out", { request: "deposit" })];

it("reads as one list: due today, good to know, then the rest, with news under its request", () => {
  expect(names(stream(open, updates))).toEqual([
    "# today 1",
    "deposit",
    "  sold out",
    "# good-to-know 1",
    "rig is up",
    "# whenever 1",
    "printer",
  ]);
  // Nothing is due today, only what is due today, and an order that is not by date.
  expect(names(stream(open.slice(1), updates.slice(0, 1)))[0]).toBe("# good-to-know 1");
  expect(names(stream(open.slice(0, 1), updates)).at(-1)).toBe("rig is up");
  for (const group of ["kind", "project"] as const)
    expect(names(stream(open, updates, group))[0]).toBe("# good-to-know 1");
  // Without groups nothing has a heading, and the order is the same.
  expect(names(stream(open, updates, "none"))).toEqual([
    "rig is up",
    "deposit",
    "  sold out",
    "printer",
  ]);
});

it("puts each bot's updates under its own heading, every one of them once", () => {
  const bot = (botId: string) => ({ botId, threadId: ThreadId.make(botId) });
  const shells = [
    { ...scope, id: ThreadId.make("rooftop"), botId: "tickets", projectId: "shop" },
    {
      ...scope,
      id: ThreadId.make("errand"),
      botId: null,
      projectId: "shop",
      ownerBotThreadId: ThreadId.make("rooftop"),
    },
  ] as never;
  const places = createForkInboxPlaces({
    shells,
    bots: new Map(),
    projects: [],
    projectGrouping: {
      sidebarProjectGroupingMode: "repository",
      sidebarProjectGroupingOverrides: {},
    },
    machines: [],
    m: mSource,
  });
  const tickets = { botId: "tickets", threadId: ThreadId.make("rooftop") };
  const asked = [
    request("hold", { ...tickets, due: "2027-01-11" }),
    request("price", { ...tickets, createdAt: "2027-01-11T11:30:00.000Z" }),
    request("errand", { botId: "thread:errand", threadId: ThreadId.make("errand") }),
    request("stage plot", { ...bot("stage"), createdAt: "2027-01-11T11:45:00.000Z" }),
  ];
  const told = [
    update("sold out", { ...tickets, request: "hold" }),
    update("refunds fell", tickets),
    update("payout", bot("money")),
    update("fees", { ...bot("money"), at: "2027-01-11T09:00:00.000Z" }),
    update("old news", { ...bot("money"), at: "2027-01-02T09:00:00.000Z" }),
  ];
  const byBot = (
    requests: readonly ForkInboxEntry[],
    news: readonly ForkInboxUpdateEntry[],
    sort: "due" | "newest" = "due",
  ) =>
    names(
      forkInboxStream(
        forkInboxLines(arrangeForkInbox(requests, { group: "bot", sort, places, nowMs: NOW }), {
          nowMs: NOW,
          unfolded: new Set(),
          fold: false,
        }),
        placeForkInbox({ open: requests, updates: news }, NOW),
        { group: "bot" },
      ),
    ).map((name) => name.replace("m5\n", ""));
  const ticketing = [
    "# tickets 4",
    "hold",
    "  sold out",
    "price",
    "refunds fell",
    "# thread:errand 1",
    "errand",
  ];
  // Nothing is left for Good to know, and what is quiet stays out of sight.
  expect(byBot(asked, told)).toEqual([
    ...ticketing,
    "# stage 1",
    "stage plot",
    "# money 2",
    "payout",
    "fees",
  ]);
  // The newest request leads. A bot that only tells something still comes after those that ask.
  expect(byBot(asked, told, "newest").filter((name) => name.startsWith("#"))).toEqual([
    "# stage 1",
    "# tickets 4",
    "# thread:errand 1",
    "# money 2",
  ]);
  expect(byBot([], told.slice(2))).toEqual(["# money 2", "payout", "fees"]);
  expect(byBot(asked.slice(3), [])).toEqual(["# stage 1", "stage plot"]);
});

it("keeps every line in its place under the pointer, and brings one back that was undone", () => {
  const shown = stream(open, updates);
  const held = holdForkInboxStream(shown, open.slice(1), [updates[1]!, update("new")]);
  expect(names(held)).toEqual([
    "# today 1",
    "deposit closed",
    "  sold out",
    "# good-to-know 1",
    "rig is up closed",
    "# whenever 1",
    "printer",
  ]);
  expect(names(holdForkInboxStream(held, open, updates))).toEqual(names(shown));
});
