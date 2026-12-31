import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxRow } from "@t3tools/contracts/forkInboxList";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it } from "vite-plus/test";

import { forkToday } from "./forkToday.ts";
import {
  createForkInboxListAtoms,
  forkInboxBotNames,
  forkInboxStanding,
  viewForkInbox,
} from "./forkInboxAtoms.ts";
import { type ForkInboxBriefingEntry, forkInboxStopsAround } from "./forkInboxBriefings.ts";
import {
  type ForkInboxEntry,
  forkInboxBotKey,
  forkInboxNeighbors,
  forkInboxVersionId,
} from "./forkInboxList.ts";
import { forkInboxPhoneLines } from "./forkInboxPhone.ts";
import type { EnvironmentThreadShell } from "./models.ts";

const NOW = Date.parse("2027-01-11T12:00:00");
const row = (key: string, facts: Partial<ForkInboxRow> = {}): ForkInboxRow => ({
  key,
  threadId: ThreadId.make("bot"),
  botId: "bot",
  type: "question",
  title: key,
  category: "decision",
  createdAt: "2027-01-01T12:00:00.000Z",
  ...facts,
});

type Read = "answered" | "loading" | "failed" | readonly ForkInboxRow[];
type Machine = { readonly read: Read; readonly connection?: string; readonly enabled?: boolean };

const query = (read: Read) =>
  Atom.make(
    read === "loading"
      ? AsyncResult.initial(true)
      : read === "failed"
        ? AsyncResult.failure(Cause.die("Unknown request tag: fork.inbox.list"))
        : AsyncResult.success({ rows: read === "answered" ? [] : read, updates: [], more: 0 }),
  );

function inbox(machines: Readonly<Record<string, Machine>>) {
  const registry = AtomRegistry.make();
  const lists = new Map(Object.entries(machines).map(([id, { read }]) => [id, query(read)]));
  const atoms = createForkInboxListAtoms({
    queries: {
      inboxList: ({ environmentId }: { environmentId: string }) => lists.get(environmentId)!,
    } as never,
    machinesAtom: Atom.make(
      Object.entries(machines).map(([id, { connection, enabled }]) => ({
        environmentId: EnvironmentId.make(id),
        environmentLabel: id,
        connectionState: connection ?? "connected",
        isEnabled: enabled ?? true,
      })),
    ) as never,
    shellsAtom: Atom.make([]),
  });
  return viewForkInbox(registry.get(atoms.inboxAtom), new Set(), NOW);
}

it("calls itself clear only once every machine has answered", () => {
  const standing = (machines: Readonly<Record<string, Machine>>) =>
    forkInboxStanding(inbox(machines));
  expect(standing({ mini: { read: "answered" }, m5: { read: "answered" } })).toBe("clear");
  expect(standing({ mini: { read: "answered" }, m5: { read: "loading" } })).toBe("loading");
  // A server from before the list fails the read.
  expect(standing({ old: { read: "failed" } })).toBe("unreached");
  // A machine the user switched off is not waited for.
  expect(standing({ mini: { read: "answered" }, off: { read: "loading", enabled: false } })).toBe(
    "clear",
  );
  // An empty list read before the connection dropped says nothing about now.
  const dropped = inbox({
    mini: { read: "answered" },
    m5: { read: "answered", connection: "offline" },
  });
  expect(forkInboxStanding(dropped)).toBe("unreached");
  expect(dropped.reach.unreached).toMatchObject([{ label: "m5" }]);
  // What the others show stays, beside the machine that is missing.
  const partly = inbox({ mini: { read: [row("a")] }, m5: { read: "failed" } });
  expect(forkInboxStanding(partly)).toBe("open");
  expect(partly.reach.unreached).toHaveLength(1);
});

it("steps through the list without skipping", () => {
  const { open } = inbox({
    mini: {
      read: [
        row("whenever"),
        row("today", { due: "2027-01-11" }),
        row("week", { due: "2027-01-13" }),
      ],
    },
  });
  const [today, week, whenever] = open as [ForkInboxEntry, ForkInboxEntry, ForkInboxEntry];
  expect(open.map(({ key }) => key)).toEqual(["today", "week", "whenever"]);
  expect(forkInboxNeighbors(open, week)).toEqual({ previous: today, next: whenever });
  expect(forkInboxNeighbors(open, today).previous).toBeUndefined();
  // Nothing below the last one: it never wraps to what the user passed over.
  expect(forkInboxNeighbors(open, whenever)).toEqual({ previous: week, next: undefined });
  expect(forkInboxNeighbors([week, whenever], today)).toEqual({ previous: undefined, next: week });
  // One closed from elsewhere gives way to the one below it, not to the top.
  expect(forkInboxNeighbors([today, whenever], week, 1)).toEqual({
    previous: today,
    next: whenever,
  });
  // Closing one version leaves the next version of the same entry in the list.
  const data = {
    entries: [{ ...week, version: "2" }],
    updates: [],
    briefings: [],
    more: 0,
    reach: { pending: false, unreached: [] },
  };
  const closed = new Set([forkInboxVersionId({ ...week, version: "1" })]);
  expect(viewForkInbox(data, closed, NOW).open).toHaveLength(1);
});

it("goes on from the requests to the reports, and never back to the top", () => {
  const entry = (key: string): ForkInboxEntry => ({
    ...row(key),
    environmentId: EnvironmentId.make("mini"),
  });
  const report = (id: string): ForkInboxBriefingEntry => ({
    environmentId: EnvironmentId.make("mini"),
    threadId: ThreadId.make("bot"),
    botId: "bot",
    id,
    report: id,
    takeaway: "",
    attachmentId: `${id}-html`,
    height: 900,
    at: "2027-01-01T12:00:00.000Z",
  });
  const [first, last] = [entry("first"), entry("last")];
  const [newer, older] = [report("newer"), report("older")];
  const around = (stop: ForkInboxEntry | ForkInboxBriefingEntry) =>
    forkInboxStopsAround([first, last], [newer, older], stop);
  expect(around(first)).toEqual({ previous: undefined, next: last });
  expect(around(last)).toEqual({ previous: first, next: newer });
  expect(around(newer)).toEqual({ previous: last, next: older });
  expect(around(older)).toEqual({ previous: newer, next: undefined });
  // Closed already, the last request still leads down.
  expect(forkInboxStopsAround([first], [newer], last, 1).next).toBe(newer);
  // A report finished elsewhere leads back to the unread ones.
  expect(around(report("gone"))).toEqual({ previous: undefined, next: newer });
});

it("keeps Today links on the publishing machine, follows the item and only crosses off confirmed answers", () => {
  const view = inbox({
    mini: { read: [row("hold")] },
    m5: { read: [row("next", { itemId: "hold" })] },
  });
  const environmentId = EnvironmentId.make("m5");
  const ref = { threadId: ThreadId.make("bot"), key: "hold" };
  const issue = {
    threadId: ThreadId.make("chief"),
    botId: "chief",
    environmentId,
    day: "2027-01-11",
    timeZone: "UTC",
    at: "2027-01-11T08:00:00Z",
    headline: "Your morning",
    closed: [],
    lines: [
      {
        id: "check",
        section: "priority" as const,
        title: "Make a call",
        project: "Festival",
        why: "The hold expires",
        links: [ref],
      },
    ],
  };
  const today = { ...view, nowMs: Date.parse("2027-01-11T12:00:00Z"), issues: [issue] };
  const page = forkToday(today, "projects");
  expect(page.sections[0]?.lines[0]?.entries.map((e) => e.key)).toEqual(["next"]);
  const missing = { ...today, open: today.open.filter((e) => e.environmentId !== environmentId) };
  expect(forkToday(missing, "overview").sections[0]?.lines[0]).toMatchObject({
    done: false,
    missing: 1,
  });
  expect(
    forkToday({ ...missing, issues: [{ ...issue, closed: [ref] }] }, "overview").sections[0]
      ?.lines[0],
  ).toMatchObject({ done: true, missing: 0 });
  expect(
    forkToday({ ...today, nowMs: Date.parse("2027-01-12T00:00:00Z") }, "overview").source,
  ).toBeUndefined();
});

it("hides what a snoozed thread asked until the thread wakes, and names it by its title", () => {
  const environmentId = EnvironmentId.make("mini");
  const shell = {
    environmentId,
    id: ThreadId.make("mine"),
    title: "Ship the fix",
    botId: undefined,
    snoozedAt: "2027-01-11T08:00:00.000Z",
    snoozedUntil: "2027-01-12T08:00:00.000Z",
  } as unknown as EnvironmentThreadShell;
  const entry = {
    ...row("merge", { threadId: ThreadId.make("mine"), botId: "thread:mine" }),
    environmentId,
  };
  const data = {
    entries: [entry, { ...row("hold"), environmentId }],
    putOff: [shell],
    updates: [],
    briefings: [],
    more: 0,
    reach: { pending: false, unreached: [] },
  };
  const open = (at: string) => viewForkInbox(data, new Set(), Date.parse(at)).open;
  expect(open("2027-01-11T12:00:00.000Z").map(({ key }) => key)).toEqual(["hold"]);
  expect(open("2027-01-12T09:00:00.000Z")).toHaveLength(2);
  expect(forkInboxBotNames(new Map(), [shell]).name(forkInboxBotKey(entry))).toBe("Ship the fix");
});

it("hides deprioritized bots and their owned child threads from the default Inbox and restores them immediately", () => {
  const environmentId = EnvironmentId.make("mini");
  const activeBotId = ThreadId.make("bot-active");
  const mutedBotId = ThreadId.make("bot-muted");
  const mutedChildId = ThreadId.make("child-muted");
  const coOwnedChildId = ThreadId.make("child-co-owned");

  const makeShells = (deprioritized: boolean) =>
    [
      { environmentId, id: activeBotId, title: "Active Bot", botId: "active" },
      {
        environmentId,
        id: mutedBotId,
        title: "Muted Bot",
        botId: "muted",
        ...(deprioritized ? { botDeprioritized: true } : {}),
      },
      {
        environmentId,
        id: mutedChildId,
        title: "Muted child",
        botId: null,
        ownerBotThreadId: mutedBotId,
      },
      {
        environmentId,
        id: coOwnedChildId,
        title: "Co-owned child",
        botId: null,
        ownerBotThreadId: mutedBotId,
        coOwnerBotThreadIds: [activeBotId],
      },
    ] as unknown as EnvironmentThreadShell[];

  const registry = AtomRegistry.make();
  const shellsAtom = Atom.make<readonly EnvironmentThreadShell[]>(makeShells(true));
  const listAtom = Atom.make(
    AsyncResult.success({
      rows: [
        row("active-q", { threadId: activeBotId, botId: "active" }),
        row("muted-q", { threadId: mutedBotId, botId: "muted" }),
        row("muted-draft", { threadId: mutedBotId, botId: "muted", type: "draft" }),
        row("muted-child-q", { threadId: mutedChildId, botId: `thread:${mutedChildId}` }),
        row("co-owned-q", { threadId: coOwnedChildId, botId: `thread:${coOwnedChildId}` }),
      ],
      updates: [
        {
          id: "u-active",
          threadId: activeBotId,
          botId: "active",
          text: "Active update",
          at: "2027-01-11T11:00:00.000Z",
        },
        {
          id: "u-muted",
          threadId: mutedBotId,
          botId: "muted",
          text: "Muted update",
          at: "2027-01-11T11:05:00.000Z",
        },
      ],
      briefings: [],
      more: 0,
    }),
  );
  const atoms = createForkInboxListAtoms({
    queries: { inboxList: () => listAtom } as never,
    machinesAtom: Atom.make([
      {
        environmentId,
        environmentLabel: "mini",
        connectionState: "connected",
        isEnabled: true,
      },
    ]) as never,
    shellsAtom,
  });

  const mutedView = viewForkInbox(registry.get(atoms.inboxAtom), new Set(), NOW);
  expect(mutedView.open.map(({ key }) => key)).toEqual(["active-q", "co-owned-q"]);
  expect(mutedView.updates.map(({ id }) => id)).toEqual(["u-active"]);
  expect(mutedView.deprioritized.open.map(({ key }) => key)).toEqual([
    "muted-child-q",
    "muted-draft",
    "muted-q",
  ]);
  expect(mutedView.deprioritized.updates.map(({ id }) => id)).toEqual(["u-muted"]);

  // Phone lines keep deprioritized entries collapsed under their own aside and expand them on demand.
  const collapsedPhone = forkInboxPhoneLines(mutedView, {
    visible: mutedView.open,
    grouping: "priority",
    searching: false,
    quickOnly: false,
    unfolded: new Set(),
    openAsides: new Set(),
    less: null,
  });
  expect(collapsedPhone.find((line) => line.type === "aside")).toMatchObject({
    type: "aside",
    id: "deprioritized",
    count: 4,
    open: false,
  });
  expect(collapsedPhone.some((line) => line.type === "entry" && line.entry.key === "muted-q")).toBe(
    false,
  );

  const expandedPhone = forkInboxPhoneLines(mutedView, {
    visible: mutedView.open,
    grouping: "priority",
    searching: false,
    quickOnly: false,
    unfolded: new Set(),
    openAsides: new Set(["deprioritized"]),
    less: null,
  });
  expect(expandedPhone.some((line) => line.type === "entry" && line.entry.key === "muted-q")).toBe(
    true,
  );
  expect(expandedPhone.some((line) => line.type === "update" && line.update.id === "u-muted")).toBe(
    true,
  );

  // Turning deprioritized off immediately surfaces all pending items and updates again.
  registry.set(shellsAtom, makeShells(false));
  const restoredView = viewForkInbox(registry.get(atoms.inboxAtom), new Set(), NOW);
  expect(restoredView.open.map(({ key }) => key)).toEqual([
    "active-q",
    "co-owned-q",
    "muted-child-q",
    "muted-draft",
    "muted-q",
  ]);
  expect(restoredView.updates.map(({ id }) => id)).toEqual(["u-muted", "u-active"]);
  expect(restoredView.deprioritized.open).toEqual([]);
  expect(restoredView.deprioritized.updates).toEqual([]);
});
