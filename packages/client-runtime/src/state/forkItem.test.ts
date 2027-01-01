import { expect, it } from "vite-plus/test";

import { forkItemLead, forkShipRepeats, splitForkShips } from "./forkItem.ts";
import { normalizeSelectedOptionValues } from "./pendingUserInput.ts";

it("lets no action leave while words wait in the box, and hands the lead to a picked answer", () => {
  expect(forkItemLead({ isPicked: false, holdsUnsent: false })).toBe("filled");
  expect(forkItemLead({ isPicked: true, holdsUnsent: false })).toBe("quiet");
  expect(forkItemLead({ isPicked: false, holdsUnsent: true })).toBe("off");
  expect(forkItemLead({ isPicked: true, holdsUnsent: true })).toBe("off");
});

it("keeps every way to ship apart from the answers", () => {
  const option = (label: string) => ({ label, description: label });
  const asked = {
    id: "decision-1",
    header: "Ship",
    question: "Ship #212?",
    multiSelect: false,
    options: ["Ship today", "Ship on Monday", "Not yet"].map(option),
  };
  const pullRequest = { repository: "larkspur/shop", number: 212 };
  const { ships, question } = splitForkShips({
    ...asked,
    forkFacts: { pullRequest: { ...pullRequest, ships: ["Ship today", "Ship on Monday"] } },
  });
  expect(ships.map(({ label }) => label)).toEqual(["Ship today", "Ship on Monday"]);
  expect(question.options.map(({ label }) => label)).toEqual(["Not yet"]);
  // Picked on another card before, it approves nothing from the reply box.
  expect(normalizeSelectedOptionValues(question, ["Ship today"])).toEqual([]);

  expect(splitForkShips(asked)).toEqual({ ships: [], question: asked });
});

it("leaves a question out only when the title and the button have said all of it", () => {
  const repeats = (question: string) =>
    forkShipRepeats(
      {
        id: "decision-1",
        header: "Ship",
        question,
        multiSelect: false,
        options: [],
        forkFacts: {
          pullRequest: { repository: "larkspur/shop", number: 212, ships: ["Ship today"] },
        },
      },
      "Ship refunds that show their fee",
    );
  expect(repeats("Ship the refund fee?")).toBe(true);
  expect(repeats("Ready to merge #212?")).toBe(true);
  expect(repeats("Ship the refund fee without the email?")).toBe(false);
  expect(repeats("Ship it on Friday?")).toBe(false);
  expect(repeats("払い戻しを出しますか？")).toBe(false);
});
