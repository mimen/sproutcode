// oxlint-disable effecttsgo/global-date -- It stands in for the formatter of an app.

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import type { ForkInboxEntry } from "./forkInboxList.ts";
import { forkInboxRowView, forkInboxShowsLogos } from "./forkInboxRow.ts";

const nowMs = Date.parse("2027-01-02T20:00:00.000Z");
const view = (change: Partial<ForkInboxEntry>, own = true) =>
  forkInboxRowView(
    {
      environmentId: EnvironmentId.make("local"),
      threadId: ThreadId.make("books"),
      key: "one",
      botId: "books",
      type: "question",
      title: "Settle the invoice",
      category: "decision",
      createdAt: "2027-01-02T19:48:00.000Z",
      ...change,
    },
    {
      own,
      logos: own,
      nowMs,
      locale: "en-US",
      formatTime: (iso) =>
        new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
      m: mSource,
    },
  );
const payment = {
  payee: "Rae Finley",
  amount: "675",
  currency: "USD",
  for: "Retouching",
  method: "PayPal",
};

it("warns in place of the purpose, also for a word this app does not know", () => {
  expect(view({ category: "payment", payment })).toMatchObject({
    title: "Rae Finley",
    detail: "Retouching",
    careful: false,
    fact: { text: "$675.00", strong: true },
  });
  expect(
    view({ category: "payment", payment: { ...payment, details: "moved" } }, false),
  ).toMatchObject({ detail: "Changed details", careful: true });
});

it("says nothing it was not told", () => {
  // From an older machine, a payment and a pull request are a title and an age.
  expect(view({ category: "payment" })).toEqual({
    title: "Settle the invoice",
    fact: { text: "12m" },
  });
  const pullRequest = { repository: "finchlight/shop", number: 86 };
  expect(view({ category: "code", pullRequest }).tail).toBeUndefined();
  expect(view({ category: "money" }).fact).toBeUndefined();
  expect(view({ category: "date" }).tile).toBeUndefined();
  // A service without a logo keeps its room and is not guessed at.
  expect(view({ category: "access", service: "Door keypad" }).logo).toBeNull();
});

it("has a column for logos only where at least half the rows fill it", () => {
  const services = (...names: (string | undefined)[]) =>
    forkInboxShowsLogos(
      "access",
      names.map((service) => (service ? { service } : {})),
    );
  expect(services("GitHub", undefined)).toBe(true);
  expect(services("GitHub", undefined, "Door keypad")).toBe(false);
  expect(services()).toBe(false);
});

it("keeps an event on the clock it was saved with, and a day without a time", () => {
  const at = (start: string) => view({ category: "date", event: { start } }).tile;
  expect(at("2027-01-04T09:30")).toEqual({ day: "Mon 4", time: "9:30 AM" });
  expect(at("2027-01-08")).toEqual({ day: "Fri 8", time: undefined });
  expect(at("2027-02-05")).toEqual({ day: "Feb 5", time: undefined });
});
