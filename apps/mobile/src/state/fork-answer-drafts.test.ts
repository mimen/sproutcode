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

it("keeps what is picked beside the words, and in a provider's own form lets them take its place", () => {
  const draft = (requestId: string) => {
    pickBesideWords(requestId, question, "Harbour");
    setUserInputDraftCustomAnswer(requestId, question, "By noon", requestId);
    return appAtomRegistry.get(userInputDraftsByRequestKeyAtom)[requestId]?.q;
  };
  const both = { customAnswer: "By noon", selectedOptionValues: ["Harbour"] };
  expect(draft("fork:task:one")).toEqual(both);
  expect(draft("fork:inbox:one")).toEqual(both);
  expect(draft("call-one")).toEqual({ customAnswer: "By noon" });
});
