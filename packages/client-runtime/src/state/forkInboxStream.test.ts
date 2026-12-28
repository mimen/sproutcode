import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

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
  byDue = true,
) =>
  forkInboxStream(
    forkInboxLines(groupForkInbox(open, "priority", NOW), {
      nowMs: NOW,
      unfolded: new Set(),
      fold: true,
    }),
    placeForkInbox({ open, updates }, NOW),
    { byDue },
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
  expect(names(stream(open, updates, false))[0]).toBe("# good-to-know 1");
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
