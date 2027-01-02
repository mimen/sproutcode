import type { ForkTask } from "@t3tools/contracts/forkTasks";
import { expect, it } from "vite-plus/test";

import {
  enterForkGroup,
  forkGroupAfterWords,
  forkGroupAnswers,
  type ForkGroupDraft,
  forkGroupFollowUp,
  forkGroupSent,
  forkGroupUndone,
  type ForkQuestionGroup,
  readForkGroup,
  startForkGroup,
} from "./forkQuestionGroup.ts";
import { forkTaskRequest, readForkTaskDraft } from "./forkTaskAnswer.ts";

const followUp = (of: string, id: string, label: string, options?: readonly string[]) =>
  forkGroupFollowUp(`${of}:${id}`, {
    id,
    label,
    question: `${label}?`,
    options: options?.map((option) => ({ label: option })),
  });
const done = [
  followUp("done", "miles", "Miles a year"),
  followUp("done", "rent", "Renting it out", ["Yes", "No, I stopped"]),
];
const group: ForkQuestionGroup = {
  first: {
    key: "how",
    id: "how",
    card: {
      id: "how",
      header: "",
      question: "Did you get it?",
      multiSelect: false,
      options: ["done", "partly", "switched", "fork:drop"].map((label) => ({
        label,
        description: label,
      })),
    },
  },
  followsOf: (picked) =>
    ({ done, partly: [followUp("partly", "miles", "Miles a year")] })[picked] ?? [],
};
const pick = (value: string, customAnswer = "") => ({
  selectedOptionValues: [value],
  customAnswer,
});
const words = (customAnswer: string) => ({ customAnswer });
const enter = (draft: ForkGroupDraft, at = "how", hasFiles = false) =>
  enterForkGroup(group, draft, at, hasFiles);
/** Enter until everything goes out, and which questions were open on the way. */
const through = (draft: ForkGroupDraft) => {
  const open = ["how"];
  for (let step = enter(draft); step?.type === "next"; step = enter(draft, open.at(-1)!))
    open.push(step.to);
  return open;
};

it("asks what the picked option brings, and ends at once where it brings nothing", () => {
  expect(through({ how: pick("done") })).toEqual(["how", "done:miles", "done:rent"]);
  expect(through({ how: pick("partly") })).toEqual(["how", "partly:miles"]);
  for (const ends of ["switched", "fork:drop"])
    expect(enter({ how: pick(ends) })).toEqual({ type: "send" });
});

it("sends words without a pick at once, and nothing at all never", () => {
  expect(enter({})).toBeNull();
  expect(enter({ how: words("  ") })).toBeNull();
  // Answers from before belong to an option that is no longer picked.
  expect(enter({ how: words("Is page two enough?"), "done:miles": words("9") })).toEqual({
    type: "send",
  });
  expect(enter({}, "how", true)).toEqual({ type: "send" });
  // With a pick they go along, and its questions still come.
  expect(enter({ how: pick("done", "On page two") })).toEqual({ type: "next", to: "done:miles" });
});

it("counts from the second question on, and goes back one at a time", () => {
  const read = (draft: ForkGroupDraft, at: string) => {
    const { back, count } = readForkGroup(group, draft, at);
    return [back, count && `${count.at} of ${count.of}`];
  };
  // How many follow depends on the first answer, so it has no count.
  expect(read({ how: pick("done") }, "how")).toEqual([null, null]);
  expect(read({ how: pick("done") }, "done:miles")).toEqual(["how", "2 of 3"]);
  expect(read({ how: pick("done") }, "done:rent")).toEqual(["done:miles", "3 of 3"]);
  expect(read({ how: pick("partly") }, "partly:miles")).toEqual(["how", "2 of 2"]);
});

it("sends only what was answered, as picked or typed", () => {
  const draft = { how: pick("done", "On page two"), "done:rent": pick("Yes", "Until\nMay") };
  expect(forkGroupAnswers(group, draft)).toEqual({ rent: "Yes\n\nUntil\nMay" });
  // Words answer a question with options as well.
  expect(forkGroupAnswers(group, { ...draft, "done:rent": words("Sometimes") })).toEqual({
    rent: "Sometimes",
  });
});

it("keeps the answers of an option that is changed, and never sends them", () => {
  const first = { how: pick("done"), "done:miles": words("12,000"), "done:rent": pick("Yes") };
  const changed = { ...first, how: pick("partly") };
  // The question that was open is not asked any more.
  expect(readForkGroup(group, changed, "done:rent").open.key).toBe("how");
  expect(forkGroupAnswers(group, changed)).toEqual({});
  expect(forkGroupAnswers(group, { ...changed, how: pick("switched") })).toEqual({});
  expect(forkGroupAnswers(group, { ...changed, how: pick("done") })).toEqual({
    miles: "12,000",
    rent: "Yes",
  });
});

it("brings the whole group back after an undo, ready to send again", () => {
  const sent = {
    how: pick("done"),
    "done:miles": words("12,000"),
    "done:rent": pick("Yes", "For now"),
  };
  const restored = forkGroupSent(done, forkGroupAnswers(group, sent));
  expect(forkGroupUndone(undefined, { how: pick("done"), ...restored })).toEqual(sent);
  expect(startForkGroup(group, sent)).toBe("done:rent");
  expect(startForkGroup(group, { how: pick("done"), "done:rent": pick("Yes") })).toBe("done:miles");
  expect(startForkGroup(group, {})).toBe("how");
  // Words alone take nothing else along, and an undo puts them beside what stayed.
  const asked = { how: words("Is it due?"), "done:miles": words("9") };
  const left = forkGroupAfterWords(group, asked);
  expect(left).toEqual({ "done:miles": words("9") });
  expect(forkGroupUndone(left, { how: words("Is it due?") })).toEqual(asked);
});

it("reads a task's outcomes as a group, and a plain question of an old one as well", () => {
  const says = { question: "How did it go?", off: "", done: "Done", handBack: "You", drop: "No" };
  const task = { id: "one", createdAt: "2027-01-01T00:00:00Z" } as unknown as ForkTask;
  const rent = {
    id: "rent",
    label: "Renting",
    question: "Do you still rent it out?",
    options: [{ label: "Yes", description: "Until May" }, { label: "No" }],
  };
  const asked = forkTaskRequest(
    { ...task, outcomes: [{ label: "Got it", questions: [rent] }, { label: "Switched" }] },
    says,
  );
  const [follows] = asked.group.followsOf("Got it");
  expect(follows!.card.options).toEqual([
    { label: "Yes", description: "Until May" },
    { label: "No", description: "No" },
  ]);
  const draft = { outcome: pick("Got it"), [follows!.key]: pick("Yes") };
  expect(readForkTaskDraft(asked, draft)).toMatchObject({
    picked: "Got it",
    filled: { rent: "Yes" },
  });
  const old = forkTaskRequest({ ...task, questions: ["When does it arrive?"] }, says);
  expect(old.group.followsOf("Done").map(({ id, card }) => [id, card.question])).toEqual([
    ["question-0", "When does it arrive?"],
  ]);
  expect(old.group.followsOf("fork:hand-back")).toEqual([]);
});
