import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import {
  type Answering,
  answeringConflict,
  answeringId,
  dueToOpen,
  choiceWithWords,
  followAnswering,
  NOT_ANSWERING,
  openAnswering,
  putAwayIds,
  letGoOfChoice,
  pickChoice,
  shownChoice,
  splitChoice,
  stepAnswering,
  typeWords,
  withClosedAnswering,
} from "./forkAnswering.ts";
import { withForkTimes } from "./forkItem.ts";
import {
  buildPendingUserInputAnswers,
  type PendingUserInputDraftAnswer,
} from "./pendingUserInput.ts";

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

it("a pick can be taken back, and the first typed words take its place unless it is picked again", () => {
  const options = ["Email", "Stories"].map((label) => ({ label, description: "" }));
  const one = { id: "q", header: "", question: "", options, multiSelect: false };
  const email = pickChoice(one, {}, "Email");
  expect(email).toEqual({ selectedOptionValues: ["Email"] });
  expect(pickChoice(one, email, "Stories")).toEqual({ selectedOptionValues: ["Stories"] });
  expect(pickChoice(one, email, "Email")).toEqual({});

  const both = typeWords("fork:inbox:1", one, email, "No rush");
  expect(both).toEqual({ customAnswer: "No rush", selectedOptionValues: ["Email"] });
  expect(pickChoice(one, both, "Email")).toEqual({ customAnswer: "No rush" });

  // It goes out with the words, so it shows as picked. Words about a pull request go alone.
  expect(shownChoice(one, both)).toEqual({ selectedOptionValues: ["Email"] });
  const ship = { ...one, forkFacts: { pullRequest: { repository: "a/b", number: 1 } } };
  expect(shownChoice(ship as never, both)).toBe(both);

  // The phones ask first, since a new pick there also moves the words out of the way.
  expect(letGoOfChoice(one, email, "Email")).toEqual({});
  expect(letGoOfChoice(one, email, "Stories")).toBeNull();
  expect(letGoOfChoice(one, undefined, "Email")).toBeNull();

  const several = { ...one, multiSelect: true };
  const checked = pickChoice(several, pickChoice(several, {}, "Email"), "Stories");
  expect(typeWords("fork:task:1", several, checked, "Now")).toEqual({
    ...checked,
    customAnswer: "Now",
  });
  // A provider's own form takes one or the other.
  expect(typeWords("call-1", one, email, "Now")).toEqual({ customAnswer: "Now" });
});

it("opens what came back, then a question once its agent is done, and nothing the user closed", () => {
  const ask = (id: string) => ({ item: id, id });
  const weighed = new Set<string>();
  const due = (input: Partial<Parameters<typeof dueToOpen<string>>[0]>) => {
    const found = dueToOpen({
      news: [],
      asks: [ask("a"), ask("closed"), ask("b")],
      endedTurn: null,
      isReturn: false,
      isClosed: (id) => id === "closed",
      isWeighed: (id) => weighed.has(id),
      ...input,
    });
    for (const { id } of found) weighed.add(id);
    return found.map(({ item }) => item);
  };
  // In the middle of a turn only an agent's answer is worth the interruption.
  expect(due({})).toEqual([]);
  expect(due({ news: [ask("said")] })).toEqual(["said"]);
  expect(due({ endedTurn: "one", news: [ask("said")] })).toEqual(["a", "b"]);
  // Passed over while the user was busy, until the next turn ends.
  expect(due({ endedTurn: "one" })).toEqual([]);
  expect(due({ endedTurn: "two" })).toEqual(["a", "b"]);
  expect(due({ isReturn: true })).toEqual(["a", "b"]);
});

it("keeps a question closed until it asks something else", () => {
  const thread = { environmentId: EnvironmentId.make("home"), threadId: ThreadId.make("t") };
  const asks = (question: string, label: string, id = "1") =>
    answeringId(thread, {
      requestId: RuntimeRequestId.make("a"),
      questions: [{ id, question, options: [{ label }] }] as never,
    });
  const closed = withClosedAnswering([], asks("Which hall?", "Harbour"));
  expect(closed).toContain(asks("Which hall?", "Harbour", "2"));
  expect(closed).not.toContain(asks("Which hall?", "Mill"));
  expect(closed).not.toContain(asks("Which day?", "Harbour"));
  expect(withClosedAnswering(closed, closed[0]!)).toBe(closed);
  const many = Array.from({ length: 300 }, (_, at) => String(at));
  expect(withClosedAnswering(many, "new")).toEqual([...many.slice(1), "new"]);
});

it("puts away the open question and all the card steps to, but none with a card of its own", () => {
  const thread = { environmentId: EnvironmentId.make("home"), threadId: ThreadId.make("t") };
  const asks = (key: string, more: object = {}) => ({
    requestId: RuntimeRequestId.make(key),
    questions: [{ id: key, question: `${key}?`, options: [], ...more }] as never,
  });
  const [a, b, task] = [asks("a"), asks("b"), asks("task", { forkTask: true })];
  const ids = [answeringId(thread, a!), answeringId(thread, b!)];
  expect(putAwayIds(thread, a!, [a!, task!, b!])).toEqual(ids);
  // Nothing open, or one that closed while it held words.
  expect(putAwayIds(thread, null, [a!, b!])).toEqual(ids);
  expect(putAwayIds(thread, a!, [b!])).toEqual(ids);
});

it("says why typed words can no longer be sent", () => {
  const open = { live: request("a"), isDone: false, isResolved: false };
  expect(answeringConflict(request("a"), open)).toBeNull();
  expect(answeringConflict(request("a"), { ...open, live: request("a", 2) })).toBe("revised");
  expect(answeringConflict(request("a"), { ...open, live: null })).toBe("closed");
  expect(answeringConflict(request("a"), { ...open, live: null, isResolved: true })).toBe(
    "answered",
  );
  expect(answeringConflict(request("a"), { ...open, live: null, isDone: true })).toBeNull();
});

it("takes no checked time as no answer, and words as one", () => {
  const time = { label: "Tuesday, 10 AM", description: "" };
  const times = { id: "q", options: [time], multiSelect: true, forkFacts: { category: "date" } };
  const answered = (draft: PendingUserInputDraftAnswer) =>
    buildPendingUserInputAnswers(withForkTimes({ questions: [times] as never }).questions, {
      q: draft,
    });
  expect(answered({})).toBeNull();
  expect(answered({ customAnswer: "After lunch" })).toEqual({ q: "After lunch" });
});
