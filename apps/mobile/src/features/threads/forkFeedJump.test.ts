import {
  finishThreadMessageJump,
  requestThreadMessageJump,
} from "@t3tools/client-runtime/thread-message-jump";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { endKeptJump, keptJump } from "./forkFeedJump";

const question = MessageId.make("item:fork:inbox:lanterns:0");
const jumpTo = (id: MessageId, threadKey = "mac:expenses") =>
  requestThreadMessageJump(threadKey, id);

describe("a jump to an open question", () => {
  afterEach(() => {
    vi.useRealTimers();
    endKeptJump("mac:expenses");
  });

  it("reaches the list although the screen has given up on it", () => {
    jumpTo(question);
    expect(keptJump("mac:expenses")).toBe(question);
    // The screen doesn't find the question among the messages it knows.
    finishThreadMessageJump("mac:expenses");
    expect(keptJump("mac:expenses")).toBe(question);
    expect(keptJump("mac:other")).toBeNull();
    endKeptJump("mac:expenses");
    expect(keptJump("mac:expenses")).toBeNull();
  });

  it("gives way to a later jump, and lapses when the question never shows", () => {
    vi.useFakeTimers();
    jumpTo(question);
    expect(keptJump("mac:expenses")).toBe(question);
    jumpTo(MessageId.make("message-1"));
    expect(keptJump("mac:expenses")).toBeNull();
    jumpTo(question);
    expect(keptJump("mac:expenses")).toBe(question);
    vi.advanceTimersByTime(30_000);
    expect(keptJump("mac:expenses")).toBeNull();
  });
});
