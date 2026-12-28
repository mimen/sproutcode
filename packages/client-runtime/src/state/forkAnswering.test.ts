import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import {
  type Answering,
  choiceWithWords,
  followAnswering,
  isShortContext,
  NOT_ANSWERING,
  openAnswering,
  splitChoice,
  stepAnswering,
} from "./forkAnswering.ts";

const request = (key: string, version = 1) => ({
  requestId: RuntimeRequestId.make(key),
  questions: [{ id: `${key}-${version}` }] as never,
});
const item = (key: string, version = 1, onComposer = true) => ({
  key,
  request: request(key, version),
  onComposer,
});
type State = Answering<ReturnType<typeof request>>;
const follow = (
  state: State,
  items: readonly ReturnType<typeof item>[],
  { done = "", holdsWords = false } = {},
) => followAnswering(state, { items, holdsWords, isDone: (key) => done.includes(key) });

it("opens nothing by itself, moves on from what was dealt with, and never drops typed words", () => {
  const all = [item("a"), item("task", 1, false), item("b"), item("c")];
  const chat = follow(NOT_ANSWERING, all);
  expect(chat.key).toBeNull();

  // Past the task, which has a card of its own, and around the end.
  const a = openAnswering(chat, all[0]!);
  expect(follow(a, all.slice(1), { done: "a", holdsWords: true }).key).toBe("b");
  const c = openAnswering(chat, all[3]!);
  expect(follow(c, all.slice(0, 3), { done: "c" }).key).toBe("a");
  expect(follow(c, [all[1]!], { done: "c" }).key).toBeNull();

  // Changed or closed by someone else.
  const changed = [item("a", 2), ...all.slice(1)];
  expect(follow(a, changed).request).toBe(changed[0]!.request);
  expect(follow(a, changed, { holdsWords: true }).request).toBe(all[0]!.request);
  expect(follow(a, all.slice(1)).key).toBeNull();
  expect(follow(a, all.slice(1), { holdsWords: true })).toBe(a);

  expect(stepAnswering(a, all, -1)?.key).toBe("c");
  expect(stepAnswering(a, all, 1)?.key).toBe("task");
  expect(stepAnswering(chat, all, 1)?.key).toBe("a");
});

it.each([
  ["", true],
  ["The venue holds 700.", true],
  ["x".repeat(161), false],
  ["One.\n\nTwo.", false],
  ["- a list", false],
  ["See [the plan](plan.pdf)", false],
  ["See https://example.com", false],
])("%s is short: %s", (text, short) => {
  expect(isShortContext(text)).toBe(short);
});

it("reads a choice and the words sent with it apart again, and leaves typed words whole", () => {
  const options = [{ label: "Email" }, { label: "Stories" }, { label: "Grid, twice" }];
  const both = choiceWithWords(["Email"], "From noon.\n\nNot before.");
  expect(splitChoice({ options }, both)).toEqual(["Email", "From noon.\n\nNot before."]);
  expect(splitChoice({ options }, "Grid, twice")).toEqual(["Grid, twice"]);
  expect(
    splitChoice({ options, multiSelect: true }, choiceWithWords(["Email", "Stories"], "Today")),
  ).toEqual(["Email", "Stories", "Today"]);
  const typed = "Neither.\n\nEmail";
  expect(splitChoice({ options }, typed)).toEqual([typed]);
});
