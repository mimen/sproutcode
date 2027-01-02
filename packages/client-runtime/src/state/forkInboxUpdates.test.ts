import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import type { ForkInboxEntry, ForkInboxUpdateEntry } from "./forkInboxList.ts";
import { forkInboxUpdateTalkId, forkUpdateOutcome, placeForkInbox } from "./forkInboxUpdates.ts";

const NOW = DateTime.toEpochMillis(DateTime.makeUnsafe("2027-01-11T12:00:00.000Z"));
const ago = (hours: number) => DateTime.formatIso(DateTime.makeUnsafe(NOW - hours * 3_600_000));
const environmentId = EnvironmentId.make("m5");
const threadId = ThreadId.make("bot");

const request = (key: string, facts: Partial<ForkInboxEntry> = {}): ForkInboxEntry => ({
  environmentId,
  threadId,
  botId: "bot",
  key,
  type: "question",
  title: key,
  category: "decision",
  createdAt: ago(1),
  ...facts,
});
const update = (id: string, hours: number, more: Partial<ForkInboxUpdateEntry> = {}) => ({
  environmentId,
  threadId,
  botId: "bot",
  id,
  text: id,
  at: ago(hours),
  ...more,
});
const place = (
  updates: ForkInboxUpdateEntry[],
  more: Partial<Parameters<typeof placeForkInbox>[0]> = {},
  held?: Parameters<typeof placeForkInbox>[2],
) => {
  const placed = placeForkInbox({ open: [], ...more, updates }, NOW, held);
  const names = (list: readonly { readonly id: string }[]) => list.map(({ id }) => id);
  return {
    ...placed,
    know: names(placed.goodToKnow),
    quiet: names(placed.quiet),
    waiting: names(placed.waiting),
  };
};

it("shows five fresh updates, fills up as they are cleared, and comes to an end", () => {
  const fresh = [1, 2, 3, 4, 5, 6, 7].map((hours) => update(`h${hours}`, hours));
  const all = [...fresh, update("old", 73)];
  expect(place(all).know).toEqual(["h1", "h2", "h3", "h4", "h5"]);
  expect(place(all).quiet).toEqual(["h6", "h7", "old"]);
  expect(place(all.slice(3)).know).toEqual(["h4", "h5", "h6", "h7"]);
  expect(place(all.slice(7))).toMatchObject({ know: [], quiet: ["old"] });
});

it("puts an update beside its open request, and never loses one whose request closed", () => {
  const today = request("deposit", { itemId: "hold", due: "2027-01-11" });
  const later = request("printer");
  const updates = [
    update("sold out", 1, { request: "hold" }),
    update("printer broke", 2, { request: "printer" }),
    update("gone", 3, { request: "withdrawn" }),
    update("gone and old", 80, { request: "withdrawn" }),
    update("elsewhere", 4, { request: "hold", threadId: ThreadId.make("other") }),
  ];
  const open = place(updates, { open: [today, later] });
  const beside = (lines: typeof open.today) =>
    lines.map(({ entry, updates: by }) => [entry.key, by.map(({ id }) => id)]);
  expect(beside(open.today)).toEqual([["deposit", ["sold out"]]]);
  expect(beside(open.later)).toEqual([["printer", ["printer broke"]]]);
  expect(open.know).toEqual(["gone", "elsewhere"]);
  expect(open.quiet).toEqual(["gone and old"]);
  expect(place(updates).know).toEqual(["sold out", "printer broke", "gone", "elsewhere"]);
});

it("follows the user's last word on a kind, and puts an answer first", () => {
  const verdict = (kind: string | undefined, said: string, hours: number, botId = "bot") => ({
    botId,
    ...(kind ? { kind } : {}),
    verdict: said,
    at: ago(hours),
  });
  const updates = [
    update("plain", 1),
    update("refund", 2, { kinds: ["Refunds"] }),
    update("ads", 3, { kinds: ["Ads"] }),
    update("artist", 4, { kinds: ["Artists"] }),
    update("lowered", 5, { lowered: true }),
    update("answered", 90, { talk: { id: "update:answered", news: "replied" }, lowered: true }),
    update("asked", 1, { talk: { id: "update:asked", waitingSince: ago(1) } }),
  ];
  const verdicts = [
    verdict("refunds", "less", 1, "another"),
    verdict("Ads", "lower", 1, "another"),
    verdict("Artists", "less", 9),
    verdict("Artists", "more", 2),
    verdict(undefined, "less", 1, "another"),
  ];
  expect(place(updates, { verdicts })).toMatchObject({
    know: ["answered", "artist", "plain", "ads"],
    quiet: ["refund", "lowered"],
    waiting: ["asked"],
  });
  expect(place(updates, { verdicts: [verdict(undefined, "less", 1)] }).know).toEqual(["answered"]);
  // It leaves the moment the user presses send, before any server knows.
  const sending = new Set([forkInboxUpdateTalkId(updates[0]!)]);
  expect(place(updates, {}, { sending }).waiting.toSorted()).toEqual(["asked", "plain"]);
});

it("keeps reviews in front until they are read, before any other news", () => {
  const less = { botId: "bot", verdict: "less", at: ago(1) };
  const updates = [
    ...[1, 2, 3, 4].map((hours) => update(`h${hours}`, hours)),
    update("old review", 900, { review: true }),
    update("new review", 5, { review: true }),
    update("put off", 6, { review: true, lowered: true }),
  ];
  expect(place(updates)).toMatchObject({
    know: ["new review", "old review", "h1", "h2", "h3"],
    quiet: ["h4", "put off"],
  });
  expect(place(updates, { verdicts: [less] }).know).toEqual(["new review", "old review"]);
});

it("says what a choice did, about the same kind the rating goes by", () => {
  const said = update("payout", 1, { kinds: ["Ticket money", "Deposits"] });
  const line = (...[choice, more]: ["lower" | "less" | "more", object?]) =>
    forkUpdateOutcome(choice, said, { m: mSource, ...more });
  expect(line("less")).toContain("Ticket money");
  expect(line("less", { reason: "Deposits" })).toContain("Deposits");
  // Words of the user's own name no kind, so the main one is what changes.
  expect(line("less", { reason: "too many" })).toContain("Ticket money");
  expect(line("less", { bot: "Video" })).not.toContain("Ticket money");
  expect(forkUpdateOutcome("less", update("bare", 1), { m: mSource })).not.toContain("undefined");
});
