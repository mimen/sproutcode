import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { MessageId } from "./baseSchemas.ts";
import {
  acknowledgeForkBotUpdates,
  ForkBotReport,
  forkBotReport,
  forkBotWireReport,
} from "./forkBots.ts";
import { ForkInboxListResult } from "./forkInboxList.ts";
import {
  FORK_UPDATE_BYTES,
  type ForkBotUpdateSent,
  forkUpdateBody,
  forkUpdateKey,
  forkUpdateRow,
  forkUpdateVerdicts,
  lowerForkUpdate,
  rateForkUpdate,
  restoreForkUpdates,
  talkedForkUpdate,
} from "./forkUpdates.ts";

const at = (minute: number) =>
  DateTime.makeUnsafe(`2026-12-03T12:${String(minute).padStart(2, "0")}:00.000Z`);
const sends = (minute: number, updates: ForkBotUpdateSent[], previous?: ForkBotReport) =>
  forkBotReport({ asks: 0, due: false, status: "", updates }, at(minute), previous);
const texts = (report: ForkBotReport) => report.updates?.map(({ text }) => text);
const ids = (report: ForkBotReport) => report.updates!.map(({ id }) => id);

/** The shapes installed apps and older servers decode, copied from before updates had a body. */
const oldUpdate = {
  id: Schema.String,
  text: Schema.String,
  url: Schema.optional(Schema.String),
  kinds: Schema.optional(Schema.Array(Schema.String)),
  at: Schema.String,
};
const OldList = Schema.Struct({
  rows: Schema.Array(Schema.Unknown),
  updates: Schema.Array(
    Schema.Struct({ ...oldUpdate, threadId: Schema.String, botId: Schema.String }),
  ),
  more: Schema.Number,
});
const OldReport = Schema.Struct({
  asks: Schema.Number,
  status: Schema.String,
  due: Schema.Boolean,
  updates: Schema.optional(Schema.Array(Schema.Struct(oldUpdate))),
  seenUpdates: Schema.optional(Schema.Array(Schema.String)),
  ratedUpdates: Schema.optional(
    Schema.Array(
      Schema.Struct({
        ...oldUpdate,
        botId: Schema.String,
        rating: Schema.Literals(["more", "less"]),
        reason: Schema.optional(Schema.String),
        ratedAt: Schema.String,
      }),
    ),
  ),
  reportedAt: Schema.String,
});

const encodeReport = Schema.encodeSync(ForkBotReport);
const decodeReport = Schema.decodeSync(ForkBotReport);
const decodeList = Schema.decodeUnknownSync(ForkInboxListResult);
const decodeOldReport = Schema.decodeSync(OldReport);
const decodeOldList = Schema.decodeSync(OldList);

it("reads old updates, and lets old apps and servers read new ones", () => {
  const sent = sends(1, [
    { text: "Maya said yes", url: "https://example.com", kinds: ["Artists"], story: "maya" },
    { text: "Refunds went out", kinds: ["Refunds"], content: true, detail: "payment" },
    { text: "Ads cost less", kinds: ["Ads"] },
  ]);
  const [maya, refunds, ads] = ids(sent) as [string, string, string];
  const lowered = lowerForkUpdate(sent, { botId: "cfo", updateId: refunds }, at(2));
  const report = rateForkUpdate(
    lowered,
    { botId: "cfo", updateId: ads, rating: "less", scope: "bot" },
    at(3),
  );
  const old = decodeOldReport(encodeReport(report));
  expect(old.updates?.map(({ id, text }) => [id, text])).toEqual([
    [maya, "Maya said yes"],
    [refunds, "Refunds went out"],
  ]);
  expect(old.ratedUpdates?.[0]?.rating).toBe("less");

  const list = {
    rows: [],
    more: 0,
    updates: report.updates!.map((update) => ({
      ...forkUpdateRow(update),
      threadId: "bot",
      botId: "cfo",
    })),
    verdicts: forkUpdateVerdicts(report),
  };
  expect(decodeOldList(list).updates[0]).toMatchObject({
    text: "Maya said yes",
    url: "https://example.com",
  });
  const { verdicts: _verdicts, ...before } = list;
  const oldList = decodeOldList(before);
  expect(decodeList(oldList).updates).toHaveLength(2);
  const stored = { asks: 0, status: "", due: false, reportedAt: "2026-12-01T00:00:00.000Z" };
  const news = { id: "u", text: "Ana booked", at: "2026-12-01T00:00:00.000Z" };
  expect(texts(decodeReport({ ...stored, updates: [news] }))).toEqual(["Ana booked"]);
});

it("keeps a story as one update, and never clears news the user has not seen", () => {
  const first = sends(1, [{ text: "Presale opens at ten", story: "rooftop" }]);
  const [old] = ids(first);
  const second = sends(2, [{ text: "Half are gone", story: "rooftop" }], first);
  expect(texts(second)).toEqual(["Half are gone"]);
  expect(second.updates?.[0]?.earlier?.map(({ text }) => text)).toEqual(["Presale opens at ten"]);
  // The user pressed Got it on the first, from a screen that had not heard of the second.
  expect(acknowledgeForkBotUpdates(second, [old!], at(3))).toBe(second);
  const cleared = acknowledgeForkBotUpdates(second, ids(second), at(3));
  expect(cleared).not.toHaveProperty("updates");
  // Said again it changes nothing. Something new brings the whole story back.
  expect(sends(4, [{ text: "Half are gone", story: "rooftop" }], cleared)).not.toHaveProperty(
    "updates",
  );
  const third = sends(5, [{ text: "It sold out", story: "rooftop" }], cleared);
  expect(third.updates?.[0]?.earlier?.map(({ text }) => text)).toEqual([
    "Half are gone",
    "Presale opens at ten",
  ]);
  expect(third).not.toHaveProperty("pastUpdates");
});

it("says so when a story returns to an earlier headline, and stays quiet for a repeat", () => {
  const down = { text: "The Mini is down", story: "mini" };
  const back = { text: "The Mini is back", story: "mini" };
  const read = (report: ForkBotReport) => acknowledgeForkBotUpdates(report, ids(report), at(9));
  const recovered = sends(2, [back], sends(1, [down]));
  const again = sends(3, [down], recovered);
  expect(texts(again)).toEqual(["The Mini is down"]);
  // Clients key what a story said before by id, and the newest entry has this one.
  expect(again.updates?.[0]?.earlier?.map(({ text }) => text)).toEqual(["The Mini is back"]);
  expect(read(again).updates).toBeUndefined();

  // The whole report sent again ends where the story stands, read or not.
  expect(sends(4, [down, back], recovered).updates).toEqual(recovered.updates);
  const known = read(recovered);
  expect(sends(4, [down, back], known)).not.toHaveProperty("updates");
  expect(texts(sends(4, [down], known))).toEqual(["The Mini is down"]);

  // A headline the user never had still arrives, under the one that ends the report.
  const slow = sends(4, [{ text: "The Mini is slow", story: "mini" }, back], known);
  expect(texts(slow)).toEqual(["The Mini is back"]);
  expect(slow.updates?.[0]?.earlier?.map(({ text }) => text)).toEqual([
    "The Mini is slow",
    "The Mini is down",
  ]);

  // Long after, when the bot no longer remembers the story whole.
  let later = known;
  for (let n = 0; n < 12; n++) later = read(sends(5, [{ text: `News ${n}` }], later));
  expect(later.pastUpdates?.some(({ story }) => story === "mini")).toBe(false);
  expect(sends(6, [back], later)).not.toHaveProperty("updates");
  expect(texts(sends(6, [down], later))).toEqual(["The Mini is down"]);

  // Taking back a rating of the first time leaves the news of the second as it is.
  const first = sends(1, [down]);
  const change = { botId: "ops", updateId: ids(first)[0]! };
  const rated = rateForkUpdate(first, { ...change, rating: "less" }, at(2));
  const returned = sends(4, [down], sends(3, [back], rated));
  const unrated = rateForkUpdate(returned, { ...change, rating: null }, at(5));
  expect(unrated.updates).toEqual(returned.updates);
  expect(unrated).not.toHaveProperty("ratedUpdates");
});

it("takes every choice back", () => {
  let many = sends(0, []);
  for (let n = 0; n < 7; n++)
    many = sends(
      n,
      [0, 1, 2].map((k) => ({ text: `News ${n}-${k}`, kinds: ["News"] })),
      many,
    );
  expect(ids(many)).toHaveLength(20);
  // Quiet's one button clears more than a bot otherwise remembers, and still comes back whole.
  const cleared = acknowledgeForkBotUpdates(many, ids(many), at(8));
  expect(cleared).not.toHaveProperty("updates");
  expect(restoreForkUpdates(cleared, new Set(ids(many))).updates).toEqual(many.updates);

  const [id] = ids(many) as [string];
  const change = { botId: "cfo", updateId: id };
  const lowered = lowerForkUpdate(many, change, at(8));
  expect(lowered.updates?.[0]?.lowered).toBe(true);
  expect(forkUpdateVerdicts(lowered)).toMatchObject([{ kind: "News", verdict: "lower" }]);
  expect(lowerForkUpdate(lowered, { ...change, undo: true }, at(9)).updates).toEqual(many.updates);

  const rated = rateForkUpdate(many, { ...change, rating: "less" }, at(8));
  expect(ids(rated)).not.toContain(id);
  const unrated = rateForkUpdate(rated, { ...change, rating: null }, at(9));
  expect(ids(unrated).toSorted()).toEqual(ids(many).toSorted());
  expect(unrated).not.toHaveProperty("ratedUpdates");
});

it("keeps a review one until it is read, whatever its bot adds to it", () => {
  const first = sends(1, [{ text: "Evening orders are right", story: "orders", review: true }]);
  const more = sends(2, [{ text: "The export is right too", story: "orders" }], first);
  expect(more.updates).toMatchObject([{ text: "The export is right too", review: true }]);
  const read = acknowledgeForkBotUpdates(more, ids(more), at(3));
  const news = sends(4, [{ text: "A record evening", story: "orders" }], read);
  expect(texts(news)).toEqual(["A record evening"]);
  expect(news.updates?.[0]).not.toHaveProperty("review");
});

it("brings a read update back for its bot's answer, and not for opening it", () => {
  const sent = sends(1, [{ text: "Half are gone", story: "rooftop" }]);
  const key = forkUpdateKey(sent.updates![0]!);
  const read = acknowledgeForkBotUpdates(sent, ids(sent), at(2));
  const talk = { id: key, messages: [] };
  const answered = talkedForkUpdate(read, key, { ...talk, news: "changed" });
  expect(texts(answered)).toEqual(["Half are gone"]);
  // Got it on one device, then the answer opened on another.
  const cleared = acknowledgeForkBotUpdates(answered, ids(answered), at(3));
  const opened = talkedForkUpdate(cleared, key, talk);
  expect(opened).not.toHaveProperty("updates");
  expect(opened.pastUpdates?.map((update) => update.talk)).toEqual([talk]);
});

it("shows a rewrite that answers the user as it is now, and keeps real news under Earlier", () => {
  const first = sends(1, [{ text: "Presale opens at ten", story: "rooftop" }]);
  const second = sends(2, [{ text: "Half are gone", story: "rooftop" }], first);
  const key = forkUpdateKey(second.updates![0]!);
  const asked = talkedForkUpdate(second, key, {
    id: key,
    messages: [],
    awaiting: MessageId.make("words"),
    waitingSince: "2026-12-01T00:02:00.000Z",
  });
  const earlier = (report: ForkBotReport) => report.updates?.[0]?.earlier?.map(({ text }) => text);
  const answer = { text: "Half are gone", story: "rooftop", id: "answer" };
  const answered = sends(3, [answer], asked);
  expect(texts(answered)).toEqual(["Half are gone"]);
  expect(earlier(answered)).toEqual(["Presale opens at ten"]);
  // The same run sends its whole report again, which ends where the story stands.
  const whole = [{ text: "Half are gone", story: "rooftop" }, answer];
  expect(sends(4, whole, answered).updates).toEqual(answered.updates);
  // Once the run is over, what it says next is news, and the answer is what came before.
  const { awaiting: _over, ...talk } = answered.updates![0]!.talk!;
  const news = sends(
    5,
    [{ text: "It sold out", story: "rooftop" }],
    talkedForkUpdate(answered, key, talk),
  );
  expect(earlier(news)).toEqual(["Half are gone", "Presale opens at ten"]);
});

it("stays within its size with everything full, and gives up history before anything unread", () => {
  const fill = (from: number, count: number, minute: number, previous?: ForkBotReport) =>
    Array.from({ length: count * 6 }, (_, n) => n).reduce<ForkBotReport | undefined>(
      (report, n) =>
        sends(
          minute,
          [
            {
              text: `${n} `.padEnd(160, "é"),
              story: `story-${from + (n % count)}`,
              url: "https://example.com/".padEnd(2_000, "x"),
            },
          ],
          report,
        ),
      previous,
    )!;
  const read = fill(100, 10, 1);
  let report = fill(0, 20, 3, acknowledgeForkBotUpdates(read, ids(read), at(2)));
  for (const key of report.updates!.map(forkUpdateKey))
    report = talkedForkUpdate(report, key, {
      id: key,
      messages: [{ id: key, from: "user", text: "é".repeat(4_000), at: "2026-12-04", revision: 1 }],
    });
  expect(report.updates).toHaveLength(20);
  expect(report.updates!.every(({ url }) => url?.length === 2_000)).toBe(true);
  const size = JSON.stringify([report.updates, report.pastUpdates ?? []]);
  // The exchange around the words is not counted, and is small.
  expect(new TextEncoder().encode(size).length).toBeLessThan(FORK_UPDATE_BYTES * 1.05);
});

it("sends a client only the count of updates with a thread", () => {
  const report = acknowledgeForkBotUpdates(
    sends(1, [
      { text: "Private news", story: "a" },
      { text: "More news", story: "b" },
    ]),
    [sends(1, [{ text: "More news", story: "b" }]).updates![0]!.id],
    at(2),
  );
  expect(report.pastUpdates).toHaveLength(1);
  const wire = forkBotWireReport(report);
  expect(wire.updateCount).toBe(1);
  expect(JSON.stringify(wire)).not.toContain("news");
});

it("keeps web links in a body, and drops pictures, HTML and links to anything else", () => {
  expect(
    forkUpdateBody(
      "See [the page](https://example.com/a) and [notes](file:///etc/passwd).\n\n![Plan](/home/me/plan.png) <img src=x onerror=y>**Done**, 3 < 4.",
    ),
  ).toBe("See [the page](https://example.com/a) and notes.\n\nPlan **Done**, 3 < 4.");
});
