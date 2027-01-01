import { EnvironmentId, CommandId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { forkInboxRequestId } from "@t3tools/contracts/forkInbox";
import { expect, it } from "vite-plus/test";

import { forkInboxExchange } from "./forkInboxExchange.ts";
import {
  followForkInboxEntry,
  type ForkInboxEntry,
  forkInboxEntryId,
  forkInboxLines,
  forkInboxTalkId,
  groupForkInbox,
  splitForkInbox,
  withClosedForkInboxEntry,
} from "./forkInboxList.ts";
import type { ForkInboxQuestionItem } from "./forkInboxText.ts";

const requestId = forkInboxRequestId(CommandId.make("ask"), 0);
const at = "2027-01-01T12:00:00.000Z";
const asked = {
  type: "user_input_request",
  requestId,
  forkTalk: {
    id: requestId,
    messages: [{ id: "why", from: "user", text: "why this one?", at, revision: 1 }],
  },
} as unknown as ForkInboxQuestionItem;

it("moves an item to its bot with the words, keeps words that did not go out, and brings it back", () => {
  const entry: ForkInboxEntry = {
    environmentId: EnvironmentId.make("mini"),
    threadId: ThreadId.make("bot"),
    botId: "bot",
    key: requestId,
    type: "question",
    title: "Publish the set",
    category: "review",
    createdAt: at,
  };
  const about = forkInboxTalkId(entry);
  const outgoing = (messageId: string) =>
    [
      { id: "1", about, messageId, text: "one more", at, phase: "sending", editable: false },
    ] as const;
  expect(forkInboxExchange(asked, outgoing("new"))).toEqual({
    unsent: [],
    workingSince: at,
    arrived: false,
  });
  // The server has these words, and the bot is done with them.
  expect(forkInboxExchange(asked, outgoing("why"))).toMatchObject({ workingSince: null });
  const waiting = { ...asked, forkTalk: { ...asked.forkTalk!, waitingSince: at } };
  expect(forkInboxExchange(waiting, [])).toMatchObject({ workingSince: at, arrived: true });
  const failed = { ...outgoing("new")[0], phase: "failed" as const };
  expect(forkInboxExchange(asked, [failed])).toMatchObject({
    unsent: [{ text: "one more" }],
    workingSince: null,
  });

  const sending = splitForkInbox([entry], Date.parse(at), { sending: new Set([about]) });
  expect([sending.open.length, sending.bots.length]).toEqual([0, 1]);
  const replaced = { ...entry, key: "comma-draft:two", talk: { id: requestId, waitingSince: at } };
  expect(forkInboxTalkId(replaced)).toBe(about);
  expect(splitForkInbox([replaced], Date.parse(at)).bots).toHaveLength(1);
  const returned = { ...entry, talk: { id: requestId, news: "changed" } };
  const back = splitForkInbox([returned], Date.parse(at));
  expect([back.open.length, back.bots.length]).toEqual([1, 0]);
});

it("follows a draft through its rewrite to the settled card, which keeps its place in the list", () => {
  const nowMs = Date.parse(at);
  const entry = (key: string, more: Partial<ForkInboxEntry> = {}): ForkInboxEntry => ({
    environmentId: EnvironmentId.make("mini"),
    threadId: ThreadId.make("bot"),
    botId: `bot-${key}`,
    key,
    type: "draft",
    title: key,
    category: "message",
    createdAt: at,
    ...more,
  });
  const first = entry("a");
  const second = entry("b", { talk: { id: "a", news: "changed" } });
  const others = [entry("0"), entry("c")];
  const id = forkInboxEntryId(first);
  const rewritten = followForkInboxEntry([...others, second], id, first);
  expect(rewritten).toMatchObject({ entry: second, remember: second, replaced: false });
  // Settled, it is in no list any more, and the page still has the card that replaced the first.
  const settled = followForkInboxEntry(others, id, rewritten.remember);
  expect(settled.entry).toBe(second);
  const lines = forkInboxLines(
    groupForkInbox(withClosedForkInboxEntry(others, second, nowMs), "priority", nowMs),
    { nowMs, unfolded: new Set(), fold: true, closed: forkInboxEntryId(second) },
  );
  expect(lines).toMatchObject([
    { type: "group", count: 2 },
    { entry: { key: "0" } },
    { entry: { key: "b" }, closed: true },
    { entry: { key: "c" } },
  ]);
  // Asked anew by its bot alone, the page keeps saying that it changed.
  const reported = entry("r1", { itemId: "mix", type: "question" });
  const again = entry("r2", { itemId: "mix", type: "question" });
  const asked = followForkInboxEntry([again], forkInboxEntryId(reported), reported);
  expect(asked).toMatchObject({ entry: again, remember: reported, replaced: true });
});
