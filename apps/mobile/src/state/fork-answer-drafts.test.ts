import { expect, it } from "vite-plus/test";

import { appAtomRegistry } from "./atom-registry";
import {
  pickBesideWords,
  setUserInputDraftCustomAnswer,
  userInputDraftsByRequestKeyAtom,
} from "./fork-answer-drafts";

const question = {
  id: "q",
  header: "Room",
  question: "Which room?",
  multiSelect: false,
  options: [{ label: "Harbour", description: "By the water" }],
};

it("sends the first words with the outcome picked on a task, and in place of a question's pick", () => {
  const draft = (key: string, isTask: boolean) => {
    pickBesideWords(key, question, "Harbour");
    setUserInputDraftCustomAnswer(key, question, "By noon", isTask);
    return appAtomRegistry.get(userInputDraftsByRequestKeyAtom)[key]?.q;
  };
  expect(draft("task", true)).toEqual({
    customAnswer: "By noon",
    selectedOptionValues: ["Harbour"],
  });
  expect(draft("question", false)).toEqual({ customAnswer: "By noon" });
});
