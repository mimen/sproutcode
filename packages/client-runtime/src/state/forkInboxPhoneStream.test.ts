import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import type { ForkInboxView } from "./forkInboxAtoms.ts";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxUpdateEntry,
  groupForkInbox,
} from "./forkInboxList.ts";
import {
  type ForkInboxFoot,
  forkInboxPagesAround,
  type ForkInboxPhoneRow,
  forkInboxPhoneRows,
} from "./forkInboxPhoneStream.ts";
import { forkInboxUpdateTalkId, placeForkInbox } from "./forkInboxUpdates.ts";

const arranged = (view: ForkInboxView, by: "priority" | "bot" | "none" = "priority") => ({
  groups:
    by === "none"
      ? [{ key: "none", entries: view.open, bare: true as const }]
      : groupForkInbox(view.open, by, NOW),
  group: by,
  fold: false,
});

const NOW = Date.parse("2027-01-11T12:00:00.000Z");
const scope = {
  environmentId: EnvironmentId.make("m5"),
  threadId: ThreadId.make("bot"),
  botId: "bot",
};
const request = (key: string, due?: string): ForkInboxEntry => ({
  ...scope,
  key,
  type: "question",
  title: key,
  category: "decision",
  createdAt: "2027-01-11T11:00:00.000Z",
  ...(due ? { due } : {}),
});
const update = (id: string, more: Partial<ForkInboxUpdateEntry> = {}): ForkInboxUpdateEntry => ({
  ...scope,
  id,
  text: id,
  at: "2027-01-11T10:00:00.000Z",
  ...more,
});
const quiet = [
  update("fees", { lowered: true }),
  update("old", { at: "2027-01-02T10:00:00.000Z" }),
];
const inbox = (over: Partial<ForkInboxView> = {}): ForkInboxView => ({
  open: [request("deposit", "2027-01-11"), request("printer")],
  bots: [request("with its bot")],
  snoozed: [],
  waiting: [],
  updates: [update("rig"), update("sold out", { request: "deposit" }), ...quiet],
  toRead: [],
  briefings: [{ ...scope, id: "weekly", report: "Weekly", takeaway: "", at: "" } as never],
  deprioritized: {
    open: [],
    bots: [],
    snoozed: [],
    waiting: [],
    updates: [],
    briefings: [],
  },
  more: 0,
  reach: { unreached: [], pending: false } as never,
  nowMs: NOW,
  ...over,
});
const rows = (
  view: ForkInboxView,
  open: readonly ForkInboxFoot[] = [],
  searching = false,
  by?: "none",
) =>
  forkInboxPhoneRows(view, {
    arranged: arranged(view, by),
    reports: view.briefings,
    placed: placeForkInbox(view, NOW),
    searching,
    unfolded: new Set(),
    open: new Set(open),
  }).map((row: ForkInboxPhoneRow) =>
    row.type === "update"
      ? row.update.id
      : row.type === "entry"
        ? row.entry.key
        : row.type === "report"
          ? row.briefing.id
          : row.type === "group"
            ? `# ${row.key}`
            : `> ${row.id} ${"count" in row ? (row.count ?? "") : ""}`.trim(),
  );

it("ends with what can wait, folded away, and opens what a search finds", () => {
  const list = ["# today", "deposit", "sold out", "# good-to-know", "rig", "# whenever", "printer"];
  expect(rows(inbox())).toEqual([...list, "> quiet 2", "> agents 1", "> more"]);
  // Without groups no heading is left, and the end stays as it is.
  expect(rows(inbox(), [], false, "none")).toEqual([
    "rig",
    "deposit",
    "sold out",
    "printer",
    "> quiet 2",
    "> agents 1",
    "> more",
  ]);
  expect(rows(inbox(), ["quiet", "more"]).slice(list.length)).toEqual([
    "> quiet 2",
    "fees",
    "old",
    "> agents 1",
    "> more",
    "> reports 1",
    "> history",
  ]);
  expect(rows(inbox(), [], true).slice(list.length)).toEqual(["fees", "old", "weekly"]);
  // History stays in reach with nothing left.
  expect(rows(inbox({ open: [], bots: [], updates: [], briefings: [] }))).toEqual(["> more"]);
});

it("turns pages in the order the list reads, and keeps the quiet ones to themselves", () => {
  const around = (
    id: string,
    view = inbox(),
    was?: Parameters<typeof forkInboxPagesAround>[4],
    by?: "bot",
  ) => {
    const { previous, next, place } = forkInboxPagesAround(
      view,
      placeForkInbox(view, NOW),
      arranged(view, by),
      id,
      was,
    );
    return { previous: previous?.id, next: next?.id, place };
  };
  const ids = (id: string) => forkInboxUpdateTalkId(update(id));
  const deposit = forkInboxEntryId(request("deposit"));
  const printer = forkInboxEntryId(request("printer"));
  const soldOut = around(ids("sold out"));
  expect(soldOut).toMatchObject({ previous: deposit, next: ids("rig") });
  expect(around(ids("rig")).next).toBe(printer);
  expect(around(printer).next).toContain("weekly");
  // Dealt with, it has left the list, and what was below it comes next.
  const without = inbox({ updates: [update("rig"), ...quiet] });
  expect(around(ids("sold out"), without, soldOut.place).next).toBe(ids("rig"));
  expect(around(ids("fees"))).toMatchObject({ previous: undefined, next: ids("old") });
  expect(around(ids("old")).next).toBeUndefined();
  // Grouped by bot its updates follow what it asks, and the pages with them.
  const weekly = around(printer).next!;
  expect(around(ids("rig"), inbox(), undefined, "bot")).toMatchObject({
    previous: printer,
    next: weekly,
  });
  expect(around(weekly)).toMatchObject({ previous: printer, next: undefined });
});

it("keeps deprioritized requests, updates and reports folded until opened", () => {
  const view = inbox({
    deprioritized: {
      open: [request("quiet-task")],
      bots: [],
      snoozed: [],
      waiting: [],
      updates: [update("quiet-note")],
      briefings: [],
    },
  });
  const closed = rows(view);
  expect(closed).toContain("> deprioritized 2");
  expect(closed).not.toContain("quiet-task");

  const opened = rows(view, ["deprioritized"]);
  expect(opened).toContain("quiet-task");
  expect(opened).toContain("quiet-note");
});
