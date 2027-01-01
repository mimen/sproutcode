import {
  EnvironmentId,
  MessageId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  type ForkAgentFilter,
  forkAgentMessagesIn,
  forkAgentPeers,
  forkAgentPreview,
  forkArrangeRows,
  forkInboxReplyParts,
} from "./forkAgentMessages.ts";

const here = EnvironmentId.make("here");
let clock = 0;

function base(id: string, run: string) {
  clock += 1;
  const at = DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, 0, clock));
  return {
    id: TurnItemId.make(id),
    threadId: ThreadId.make("this-thread"),
    runId: RunId.make(run),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: clock,
    status: "completed" as const,
    title: null,
    startedAt: at,
    completedAt: at,
    updatedAt: at,
  };
}
const prompt = (
  id: string,
  run: string,
  from: "user" | "infra" | "t3code",
  inputIntent: "turn_start" | "steer" = "turn_start",
): OrchestrationV2TurnItem => ({
  ...base(id, run),
  type: "user_message",
  messageId: MessageId.make(`message-${id}`),
  createdBy: from === "user" ? "user" : "agent",
  creationSource: from === "user" ? "web" : from === "infra" ? "mcp" : "server",
  ...(from === "infra" ? { senderThreadId: ThreadId.make("infra") } : {}),
  inputIntent,
  text: `${id} text`,
  attachments: [],
});
const reply = (id: string, run: string): OrchestrationV2TurnItem => ({
  ...base(id, run),
  type: "assistant_message",
  messageId: MessageId.make(`message-${id}`),
  text: id,
  streaming: false,
});
const send = (id: string, run: string, to: string): OrchestrationV2TurnItem => ({
  ...base(id, run),
  type: "dynamic_tool",
  toolName: "mcp__t3-code__t3_thread_send",
  input: { threadId: to, message: `${id} text` },
  output: { threadId: to },
});
const question = (id: string, run: string): OrchestrationV2TurnItem => ({
  ...base(id, run),
  type: "user_input_request",
  requestId: RuntimeRequestId.make(`request-${id}`),
  questions: [],
});

/** The rows as short strings, each item on a row of its own unless it is a fold. */
function arrange(
  items: ReadonlyArray<OrchestrationV2TurnItem | { readonly fold: string }>,
  filter: ForkAgentFilter,
  open: ReadonlyArray<string> = [],
) {
  const real = items.flatMap((item) => ("fold" in item ? [] : [item]));
  return forkArrangeRows({
    rows: items,
    facts: (row) =>
      "fold" in row
        ? { items: [], runId: RunId.make(row.fold), isFold: true }
        : { items: [row], runId: row.runId, isFold: false },
    items: real,
    messages: forkAgentMessagesIn(real, here),
    filter,
    openStretches: new Set(open),
  }).map((row) => {
    if (row.type === "row") return "fold" in row.row ? "fold" : row.row.id;
    if (row.type === "stretch") return `${row.state} ${row.count}`;
    return `${row.message.direction}:${row.message.itemId}${row.first ? "" : " joined"}`;
  });
}

const thread = () => [
  prompt("ask", "run-1", "user"),
  reply("answer", "run-1"),
  prompt("ping", "run-2", "infra"),
  { fold: "run-2" },
  send("pong", "run-2", "infra"),
  reply("update", "run-2"),
  prompt("server-restarted", "run-3", "t3code"),
  reply("noted", "run-3"),
  prompt("ask-again", "run-4", "user"),
  send("other", "run-4", "designer"),
  reply("done", "run-4"),
];

describe("messages between agents", () => {
  it("joins an answer to the message above it, with the work folded below both", () => {
    expect(arrange(thread(), { show: "everything" })).toEqual([
      "ask",
      "answer",
      "in:ping",
      "out:pong joined",
      "fold",
      "update",
      "server-restarted",
      "noted",
      "ask-again",
      "out:other",
      "done",
    ]);
  });

  it("leaves the user's own turns in Just me, and one line for what agents said between them", () => {
    const shown = ["ask", "answer", "closed 2", "ask-again", "closed 1", "done"];
    expect(arrange(thread(), { show: "me" })).toEqual(shown);
    expect(arrange(thread(), { show: "me" }, ["ping"])).toEqual([
      "ask",
      "answer",
      "open 2",
      "in:ping",
      "out:pong joined",
      "fold",
      "update",
      "server-restarted",
      "noted",
      "end 2",
      "ask-again",
      "closed 1",
      "done",
    ]);
  });

  it("keeps a stretch open when an earlier page puts messages in front of it", () => {
    const newer = [prompt("ping", "run-2", "infra"), prompt("ask", "run-3", "user")];
    const withOlder = [prompt("older", "run-1", "infra"), ...newer];
    expect(arrange(newer, { show: "me" }, ["ping"])).toEqual(["open 1", "in:ping", "end 1", "ask"]);
    expect(arrange(withOlder, { show: "me" }, ["ping"])[0]).toBe("open 2");
  });

  it("leaves the divider of a moved thread to the client", () => {
    const moved = {
      ...prompt("moved", "run-1", "infra"),
      messageId: MessageId.make("thread:import:0a1b:continue"),
      linkedSender: { threadId: ThreadId.make("before-the-move"), title: "Before the move" },
    } as OrchestrationV2TurnItem;
    expect(forkAgentMessagesIn([moved], here)).toEqual([]);
  });

  it("shows only the exchange in Agents, and one agent of it", () => {
    expect(arrange(thread(), { show: "agents", only: null })).toEqual([
      "in:ping",
      "out:pong joined",
      "out:other",
    ]);
    expect(arrange(thread(), { show: "agents", only: "here\ndesigner" })).toEqual(["out:other"]);
  });

  it("keeps what the user has to answer, and a turn they stepped into, in every filter", () => {
    const asked = [prompt("ping", "run-1", "infra"), question("approve?", "run-1")];
    const steered = [
      prompt("ping-2", "run-2", "infra"),
      prompt("wait", "run-2", "user", "steer"),
      reply("waiting", "run-2"),
    ];
    for (const filter of [{ show: "me" }, { show: "agents", only: null }] as const) {
      const shown = arrange([...asked, ...steered], filter);
      expect(shown).toContain("approve?");
      expect(shown).toContain("wait");
      expect(shown).toContain("waiting");
    }
  });

  it("does not hide a turn whose start is not loaded", () => {
    expect(arrange([reply("tail", "run-0")], { show: "me" })).toEqual(["tail"]);
  });

  it("counts both directions of one agent together", () => {
    const items = thread().flatMap((item) => ("fold" in item ? [] : [item]));
    expect(
      forkAgentPeers(forkAgentMessagesIn(items, here)).map(({ peer, count }) => [peer.key, count]),
    ).toEqual([
      ["here\ninfra", 2],
      ["here\ndesigner", 1],
    ]);
  });
});

it("reads an Inbox reply without the label its agent needs", () => {
  const text =
    "[Inbox reply · Build it · or not · v3 · fork:inbox:mcp:a5:0 · still open]\nAre tasks\nlinked?";
  expect(forkInboxReplyParts({ text, createdBy: "user" })).toEqual({
    title: "Build it · or not",
    words: "Are tasks\nlinked?",
  });
  expect(forkInboxReplyParts({ text, createdBy: "agent" })).toBeNull();
  expect(forkInboxReplyParts({ text: "[Inbox answer · x]\ny", createdBy: "user" })).toBeNull();
});

it("previews a message without repeating who sent it", () => {
  const text = "\nFrom the Infra (2026-12-31 16:35 PT): **both** runners are [back](https://x.y)";
  expect(forkAgentPreview(text, "Infra")).toBe("both runners are back");
  expect(forkAgentPreview(text, "Umbrella")).toContain("From the Infra");
});
