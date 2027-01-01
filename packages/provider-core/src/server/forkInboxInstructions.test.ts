import { expect, it } from "vite-plus/test";

import {
  dropForkTypedReplyRules,
  withForkTypedReplyRules,
  withoutForkTypedReplyRules,
} from "./forkInboxInstructions.ts";
import {
  stripT3PromptInstructions,
  t3AcpPromptWithInstructions,
  t3CodeOrchestrationInstructions,
} from "./orchestrationInstructions.ts";

const typed = "[Inbox reply · Send [it] · v1 · fork:inbox:1:0 · still open]\nyes, send it";
const from = (text: string, more: object = {}) =>
  withForkTypedReplyRules({ text, createdBy: "user", ...more }, text);

it("adds the rules after the user's words on an open item or an update, and nowhere else", () => {
  expect(from(typed)).toMatch(/yes, send it\n\n\[T3 Code: how to handle this\]\n- The user typed/);
  expect(from("[Inbox reply · Paid · v1 · update:1 · update]\nwhen?")).toContain("how to handle");
  for (const text of [
    typed.replace("still open", "already closed"),
    "[Inbox answer · Send it · v1]\nYes",
    `Look at this:\n${typed}`,
    "yes, send it",
  ])
    expect(from(text)).toBe(text);
  expect(from(typed, { createdBy: "agent" })).toBe(typed);
  expect(from(typed, { scheduledTaskId: "task" })).toBe(typed);
  expect(from(typed, { senderThreadId: "other" })).toBe(typed);
});

it("takes the rules out of a prompt a provider hands back, whatever they said then", () => {
  const joined = `${from(typed)}\n\nAnd one more thing.`;
  expect(withoutForkTypedReplyRules(joined)).toBe(`${typed}\n\nAnd one more thing.`);
  expect(withoutForkTypedReplyRules(`${typed}\n\n[T3 Code: how to handle this]\n- Older.`)).toBe(
    typed,
  );
  const sent = t3AcpPromptWithInstructions({
    prompt: from(typed),
    state: {
      interactionMode: "default",
      hasT3Mcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
    },
  });
  expect(stripT3PromptInstructions(sent)).toBe(typed);
  const imported = [
    { role: "user", text: from(typed) },
    { role: "assistant", text: from(typed) },
  ];
  dropForkTypedReplyRules(imported);
  expect(imported).toEqual([{ role: "user", text: typed }, imported[1]]);
  expect(imported[1]!.text).toContain("how to handle this");
});

it("treats 60 words as a target on Inbox cards rather than a hard cap", () => {
  const text = t3CodeOrchestrationInstructions();
  expect(text).toContain(
    "Aim for about 60 words, running longer when needed to make sense on its own.",
  );
  expect(text).toContain("a real example when the choice is abstract");
  expect(text).not.toContain("60 words at most");
});
