import { mSource as m } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import { sendName, shelfWords, withForkShelf } from "./forkAnswers.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

const asks = (labels: readonly string[], more: object = {}) =>
  ({
    requestId: "fork:inbox:a:0",
    questions: [
      {
        id: "q",
        header: "",
        question: "Which?",
        multiSelect: false,
        forkRevision: 1,
        options: labels.map((label) => ({ label, description: "" })),
        ...more,
      },
    ],
  }) as unknown as ThreadPendingUserInput;
const labels = (request: ThreadPendingUserInput) =>
  withForkShelf(request, m).questions[0]!.options.map(({ label }) => label);

it("puts a shelf behind a question's own answers, and no second no", () => {
  const plain = asks(["Oil", "Acrylic"]);
  expect(labels(plain)).toEqual([
    "Oil",
    "Acrylic",
    "Deny with a reason",
    "Put on hold",
    "Blocked by something",
  ]);
  // Whoever follows it would take another object for another version.
  expect(withForkShelf(plain, m)).toBe(withForkShelf(plain, m));
  expect(labels(asks(["Accept", "Decline"]))).not.toContain("Deny with a reason");
  for (const own of [asks([]), asks(["A"], { forkTask: true }), asks(["A"], { multiSelect: true })])
    expect(withForkShelf(own, m)).toBe(own);
});

it("names what goes out, and sends what is on the shelf as words", () => {
  const question = withForkShelf(asks(["Ship with changes", "Keep both"]), m).questions[0]!;
  expect(sendName(question, [], m)).toBeNull();
  expect(sendName(question, ["Keep both"], m)).toEqual({
    name: "Keep both",
    spoken: "Send: Keep both",
  });
  expect(sendName(question, ["Ship with changes"], m)?.name).toBe("Fix & ship");
  expect(sendName(question, ["fork:hold"], m)?.name).toBe("Hold");
  const long = asks(["Move the print call to 4 PM"]).questions[0]!;
  expect(sendName(long, ["Move the print call to 4 PM"], m)).toEqual({
    name: "Send answer",
    spoken: "Send: Move the print call to 4 PM",
  });
  expect(shelfWords("fork:blocked", "the permit")).toMatch(/blocked[\s\S]*\n\nthe permit$/);
  expect(shelfWords("Keep both", "the permit")).toBeNull();
});
