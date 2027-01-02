import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { readInboxAnswer } from "./ForkInboxAnswer.ts";

const question = {
  id: "decision-1",
  forkRevision: 1,
  header: "Recap",
  question: "Good to post on Friday?",
  options: ["Post it on Friday", "Something's off"].map((label) => ({ label, description: label })),
  forkFacts: { words: ["Something's off"] },
};
type Input = Parameters<typeof readInboxAnswer>;
const read = (answer: string, more: object = {}) =>
  readInboxAnswer(
    {
      type: "runtime-request.respond",
      threadId: "thread",
      requestId: "fork:inbox:recap",
      createdBy: "user",
      answers: { "decision-1": answer },
      ...more,
    } as unknown as Input[0],
    { type: "user_input_request", questions: [question] } as unknown as Input[1],
    true,
  ).pipe(Effect.map(({ labelled }) => labelled([question])[0]!.question));

it.effect("says above a pick what its words, or missing ones, mean for the agent", () =>
  Effect.gen(function* () {
    assert.notInclude(yield* read("Post it on Friday"), "ask");
    const both = yield* read("Post it on Friday\n\nwait, the date is wrong");
    assert.include(both, "If the words contradict the pick, ask.");
    // Words alone are no pick, so there is nothing to contradict.
    assert.notInclude(yield* read("wait, the date is wrong"), "contradict");
    // From an app that does not know the field. A file says it as well.
    assert.include(yield* read("Something's off"), "They added no words. Ask what they mean.");
    const file = { attachmentsByQuestionId: { "decision-1": [{ id: "shot" }] } };
    assert.notInclude(yield* read("Something's off", file), "no words");
  }),
);
