import type { ForkTask } from "@t3tools/contracts/forkTasks";
import { expect, it } from "vite-plus/test";

import {
  forkTaskAnswer,
  forkTaskCardChecked,
  forkTaskRequest,
  forkTaskSentDraft,
  readForkTaskDraft,
} from "./forkTaskAnswer.ts";
import { enterForkGroup } from "./forkQuestionGroup.ts";

const words = {
  question: "How did it go?",
  off: "If something's off",
  done: "Erledigt",
  handBack: "Scout should do it",
  drop: "I won't do it",
};
const miles = { id: "miles", label: "Miles a year", question: "How many miles a year?" };
const task = (more: Partial<ForkTask>) =>
  ({ id: "one", createdAt: "2027-01-01T00:00:00Z", ...more }) as unknown as ForkTask;
const withOutcomes = task({
  outcomes: [
    { label: "Done, PDF attached", questions: [miles] },
    { label: "I've switched insurers", description: "Say to whom", questions: [miles] },
  ],
});
/** Where the answer to the first question of an outcome is kept, or of an old task's `at`. */
const keyOf = (from: ForkTask, outcome: string, at = 0) =>
  forkTaskRequest(from, words).group.followsOf(outcome)[at]!.key;
const file = { type: "file", id: "pdf" } as never;
/** What goes out with the option at `at` picked, and these words and answers on the card. */
const send = (from: ForkTask, at: number | null, fill: Record<string, string> = {}, note = "") => {
  const asked = forkTaskRequest(from, words);
  const option = at === null ? undefined : asked.question.options[at]!;
  const value = option && String("value" in option ? option.value : option.label);
  const draft = readForkTaskDraft(asked, {
    outcome: { customAnswer: note, ...(value ? { selectedOptionValues: [value] } : {}) },
    ...Object.fromEntries(
      Object.entries(fill).map(([key, customAnswer]) => [key, { customAnswer }]),
    ),
  });
  return forkTaskAnswer(from, draft, { words: note, files: [file] });
};

it("offers how it can turn out, and always the bot and not at all", () => {
  const { question, lastOutcome } = forkTaskRequest(withOutcomes, words);
  expect(question.options.map(({ label }) => label)).toEqual([
    "Done, PDF attached",
    "I've switched insurers",
    "Scout should do it",
    "I won't do it",
  ]);
  expect(lastOutcome).toBe("I've switched insurers");
  expect(question.question).toBe("How did it go?");
  const asked = task({ question: "Did you get the PDF?" });
  expect(forkTaskRequest(asked, words).question.question).toBe("Did you get the PDF?");
});

it("sends the picked outcome with its own answers, the words and the files", () => {
  const mine = keyOf(withOutcomes, "Done, PDF attached");
  const other = keyOf(withOutcomes, "I've switched insurers");
  expect(send(withOutcomes, 0, { [mine]: " 12,000 ", [other]: "9" }, " There it is ")).toEqual({
    type: "done",
    outcome: "Done, PDF attached",
    fields: { miles: "12,000" },
    note: "There it is",
    files: [file],
  });
  expect(send(withOutcomes, 1)).toEqual({
    type: "done",
    outcome: "I've switched insurers",
    files: [file],
  });
  expect(send(withOutcomes, 2, {}, "You can")).toEqual({
    type: "hand-back",
    note: "You can",
    files: [file],
  });
  expect(send(withOutcomes, 3, {}, "Too late")).toEqual({
    type: "drop",
    note: "Too late",
    files: [file],
  });
  // Words or files alone go to the bot, and nothing at all goes nowhere.
  expect(send(withOutcomes, null, {}, "Is it due?")).toEqual({
    type: "reply",
    note: "Is it due?",
    files: [file],
  });
  const blank = { picked: null, filled: {} };
  expect(forkTaskAnswer(withOutcomes, blank, { words: " ", files: [] })).toBeNull();
});

it("fills in the questions of a task without outcomes under its one", () => {
  const old = task({ questions: ["When does it arrive?", "Is anything owed?"] });
  const owed = keyOf(old, "Erledigt", 1);
  expect(send(old, 0, { [owed]: "No" })).toEqual({
    type: "done",
    fields: { "question-1": "No" },
    files: [file],
  });
  expect(send(task({}), 0)).toEqual({ type: "done", files: [file] });
});

it("sends the words and files on a card when it is checked off from the list", () => {
  const given = { words: " It is there ", files: [file] };
  const plain = task({ outcomes: [{ label: "Sent" }, { label: "Already paid" }] });
  // The circle says the first outcome, whatever else is picked on the card.
  expect(forkTaskCardChecked(plain, { filled: {} }, given)).toEqual({
    type: "done",
    outcome: "Sent",
    note: "It is there",
    files: [file],
  });
  const old = task({ questions: ["When?", "How much?"] });
  expect(
    forkTaskCardChecked(old, { filled: { "question-1": "$4" } }, { words: "", files: [] }),
  ).toEqual({ type: "done", answers: ["", "$4"] });
  expect(forkTaskCardChecked(withOutcomes, { filled: {} }, given)).toBeNull();
});

it("has the card as it was sent when a task is opened again", () => {
  const again = (given: ForkTask) =>
    forkTaskAnswer(
      given,
      readForkTaskDraft(forkTaskRequest(given, words), forkTaskSentDraft(given, words.done)),
      {
        words: given.result?.note ?? "",
        files: [],
      },
    );
  const { outcomes } = withOutcomes;
  const result = { outcome: "Done, PDF attached", fields: { miles: "9" }, note: "See page two" };
  expect(again(task({ outcomes, state: "done", result }))).toEqual({ type: "done", ...result });
  const old = { questions: ["When?", "How much?"], state: "done" as const };
  expect(again(task({ ...old, result: { answers: ["", "$4"] } }))).toEqual({
    type: "done",
    fields: { "question-1": "$4" },
  });
  expect(again(task({ state: "handed-back", result: { note: "You can" } }))).toEqual({
    type: "hand-back",
    note: "You can",
  });
  // Words alone left the task open.
  expect(again(task({ state: "ready", result: { note: "Is it due?" } }))).toEqual({
    type: "reply",
    note: "Is it due?",
  });
  expect(again(task({ state: "dropped" }))).toEqual({ type: "drop" });
});

it("waits for words on an outcome that says little by itself, also from the list", () => {
  const off = task({ outcomes: [{ label: "Something's off", words: true }, { label: "Done" }] });
  const { group } = forkTaskRequest(off, words);
  const picked = { selectedOptionValues: ["Something's off"] };
  expect(enterForkGroup(group, { outcome: picked }, "outcome", false)).toBeNull();
  expect(enterForkGroup(group, { outcome: picked }, "outcome", true)).toEqual({ type: "send" });
  const said = { ...picked, customAnswer: "The date" };
  expect(enterForkGroup(group, { outcome: said }, "outcome", false)).toEqual({ type: "send" });
  expect(forkTaskCardChecked(off, { filled: {} }, { words: "", files: [] })).toBeNull();
});
