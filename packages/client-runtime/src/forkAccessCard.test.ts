import { secretCardTitle } from "@t3tools/contracts/forkAccessCard";
import { TurnItemId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkAccessCard } from "@t3tools/contracts/forkAccessCard";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { accessAnswer, accessDone, accessUnconfirmed, accessView } from "./forkAccessCard.ts";
import type { SecretRequestItem } from "./secretRequest.ts";

const NOW = Date.parse("2026-12-27T20:00:00.000Z");
const at = (ms: number) => DateTime.formatIso(DateTime.makeUnsafe(NOW + ms));
const card = (forkAccess: Partial<ForkAccessCard>, item: Partial<SecretRequestItem> = {}) =>
  ({
    type: "secret_request",
    id: TurnItemId.make("turn-item:secret-request:1"),
    threadId: ThreadId.make("thread"),
    label: "Studio Mac",
    reason: "Install the audio driver",
    secretStatus: "pending",
    forkRevision: 3,
    forkAccess: { line: "Install the audio driver", ...forkAccess },
    ...item,
  }) as SecretRequestItem;

it("a card never stays stuck on its agent or on something that ran out", () => {
  const working = card({ saveIn: ["Agents vault"], waiting: { until: at(1000) } });
  expect(accessView(working, NOW)).toMatchObject({ inputs: [], rows: [], button: undefined });
  // The agent vanished: the field, its place and its button are back.
  expect(accessView(working, NOW + 1000)).toMatchObject({
    inputs: [{ label: "Secret" }],
    rows: [{ value: "Agents vault" }],
    button: { act: "save" },
    waiting: undefined,
  });
  const prompt = card({
    enter: "none",
    show: { label: "Tap this number", number: "58" },
    waiting: { text: "Waiting for your phone", until: at(600_000) },
    expiresAt: at(90_000),
  });
  expect(accessView(prompt, NOW)).toMatchObject({ number: "58", snooze: false });
  expect(accessView(prompt, NOW + 90_000)).toMatchObject({
    number: undefined,
    waiting: undefined,
    snooze: true,
    button: { act: "again" },
  });
  const code = card({ enter: "code", expiresAt: at(1000) });
  expect(accessView(code, NOW + 1000)).toMatchObject({ inputs: [], button: { act: "again" } });
});

it("a value the agent kept without a word is neither asked for again nor called done", () => {
  const handed = card({ handed: true, waiting: { until: at(1000) } });
  expect(accessUnconfirmed(handed, NOW)).toBe(false);
  expect(accessUnconfirmed(handed, NOW + 1000)).toBe(true);
  // Sent in time, a code can't run out while the agent checks it.
  const checking = card({ ...handed.forkAccess, enter: "code", expiresAt: at(-1) });
  expect(accessView(checking, NOW)).toMatchObject({ button: undefined, expiresAt: undefined });
  const closed = card({ unconfirmed: true }, { secretStatus: "cancelled" });
  expect(accessUnconfirmed(closed, NOW)).toBe(true);
  expect(accessDone(closed, "Request ended")).toBe("Sent, not confirmed");
});

it("a code to enter on a page keeps the way to that page while the agent waits", () => {
  const device = card(
    {
      enter: "none",
      opens: true,
      button: "Open GitHub",
      show: { label: "One-time code", number: "4F2A-9C1B" },
      waiting: { until: at(1000) },
    },
    { url: "https://github.com/login/device", fields: [] },
  );
  expect(accessView(device, NOW)).toMatchObject({
    button: undefined,
    link: { href: "https://github.com/login/device" },
  });
});

it("a card nobody planned for is a name and a way to open it", () => {
  const view = accessView(card({ enter: "none" }, { label: "Lantern registry", fields: [] }), NOW);
  expect(view).toMatchObject({ icon: "globe", button: { label: "Open", opens: true } });
  expect(
    accessAnswer(card({ enter: "none" }), { type: "press" }, { "Ask me on": "iPhone" }),
  ).toEqual({
    threadId: "thread",
    turnItemId: "turn-item:secret-request:1",
    forkRevision: 3,
    forkChoices: { "Ask me on": "iPhone" },
    answer: { type: "act", act: "press" },
  });
});

it("names a card with several fields by what they are for", () => {
  const field = (name: string) => ({ name, label: name });
  const of = (...names: string[]) =>
    secretCardTitle({ label: "Hall calendar", fields: names.map(field) });
  expect(of("email", "password")).toBe("Sign in to Hall calendar");
  expect(of("number", "expiry")).toBe("Details for Hall calendar");
});
