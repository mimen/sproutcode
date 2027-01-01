import {
  EnvironmentId,
  MessageId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { ForkAgentFilter } from "@t3tools/client-runtime/work-log/fork-agent-messages";
import {
  buildThreadFeed,
  createThreadFeedCache,
  deriveThreadFeedPresentation,
  type ThreadFeedEntry,
} from "@t3tools/client-runtime/work-log/thread-feed";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { forkPreferences } from "../../persistence/forkPreferences";
import {
  createForkAgentArranger,
  createForkAgentReader,
  FORK_EVERYTHING,
  forkFilterHides,
  type ForkFeedRow,
  forkStretchGroup,
} from "./forkAgentFeedRows";

const here = EnvironmentId.make("here");
const threadId = ThreadId.make("bakery");

/** A thread about a bakery, whose agent asks an oven agent for help. */
function thread() {
  let clock = 0;
  const base = (id: string, run: string) => {
    clock += 1;
    const at = DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, 0, clock));
    return {
      id: TurnItemId.make(id),
      threadId,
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
  };
  const prompt = (id: string, run: string, oven = false): OrchestrationV2TurnItem => ({
    ...base(id, run),
    type: "user_message",
    messageId: MessageId.make(`m-${id}`),
    createdBy: oven ? "agent" : "user",
    creationSource: oven ? "mcp" : "mobile",
    ...(oven ? { senderThreadId: ThreadId.make("oven") } : {}),
    inputIntent: "turn_start",
    text: `${id} text`,
    attachments: [],
  });
  const reply = (id: string, run: string): OrchestrationV2TurnItem => ({
    ...base(id, run),
    type: "assistant_message",
    messageId: MessageId.make(`m-${id}`),
    text: id,
    streaming: false,
  });
  const send = (id: string, run: string): OrchestrationV2TurnItem => ({
    ...base(id, run),
    type: "dynamic_tool",
    toolName: "mcp__t3-code__t3_thread_send",
    input: { threadId: "oven", message: `${id} text` },
    output: { threadId: "oven" },
  });
  const command = (id: string, run: string): OrchestrationV2TurnItem => ({
    ...base(id, run),
    type: "command_execution",
    input: "ls",
    output: "",
    exitCode: 0,
  });
  const question = (id: string, run: string): OrchestrationV2TurnItem => ({
    ...base(id, run),
    status: "waiting",
    type: "user_input_request",
    requestId: RuntimeRequestId.make(`r-${id}`),
    responseMode: "message",
    questions: [{ id: "q", header: "Glaze", question: "Which glaze?", options: [] }],
  });
  return { prompt, reply, send, command, question };
}

const project = (item: OrchestrationV2TurnItem, position: number) =>
  ({
    position,
    visibility: "local",
    sourceThreadId: threadId,
    sourceItemId: item.id,
    item,
  }) satisfies OrchestrationV2ProjectedTurnItem;

function screen() {
  const cache = createThreadFeedCache();
  const read = createForkAgentReader();
  const arrange = createForkAgentArranger();
  return (
    projected: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
    filter: ForkAgentFilter = FORK_EVERYTHING,
    expandedGroups: Record<string, boolean> = {},
  ) => {
    const source = buildThreadFeed(projected, { cache });
    const { feed, messages } = read(source, here);
    const rows = deriveThreadFeedPresentation(feed, null, new Set());
    const items = projected.map(({ item }) => item);
    const shown = arrange({ rows, items, messages, filter, expandedGroups });
    return { source, feed, messages, rows, shown };
  };
}

const name = (row: ForkFeedRow) =>
  row.forkStretch
    ? `${row.forkStretch.state} ${row.forkStretch.count}`
    : row.forkAgent
      ? `${row.forkAgent.message.direction}:${row.forkAgent.message.itemId}`
      : row.type === "message"
        ? row.message.text
        : row.type;

function bakery() {
  const { prompt, reply, send, command } = thread();
  return [
    prompt("bake", "run-1"),
    command("look", "run-1"),
    send("heat", "run-1"),
    reply("baking", "run-1"),
    prompt("hot", "run-2", true),
    send("thanks", "run-2"),
    reply("told the oven", "run-2"),
    prompt("how long", "run-3"),
    reply("ten minutes", "run-3"),
  ].map(project);
}

describe("the phone's rows for agents' messages", () => {
  it("leaves a thread without them exactly as it was", () => {
    const { prompt, reply, command } = thread();
    const items = [prompt("bake", "run-1"), command("look", "run-1"), reply("done", "run-1")];
    const { source, feed, rows, shown } = screen()(items.map(project), { show: "me" });
    expect(feed).toBe(source);
    expect(shown).toBe(rows);
  });

  it("gives each message a row of its own and keeps its call out of the work log", () => {
    const { shown, feed } = screen()(bakery());
    expect(shown.map(name)).toEqual([
      "bake text",
      "run-fold",
      "out:heat",
      "baking",
      "in:hot",
      "out:thanks",
      "told the oven",
      "how long text",
      "ten minutes",
    ]);
    const calls = feed.flatMap((entry: ThreadFeedEntry) =>
      entry.type === "activity-group"
        ? entry.activities.map(({ projectedItem: p }) => p.item.id)
        : [],
    );
    expect(calls).toEqual(["look"]);
    // A search or a link finds the message it names.
    expect(shown[4]).toMatchObject({ type: "message", id: "m-hot" });
    expect(shown[2]).toMatchObject({ type: "sent-message", itemId: "heat" });
  });

  it("folds them in Just me, opens a stretch in place, and closes it from below", () => {
    const show = screen();
    const items = bakery();
    expect(show(items, { show: "me" }).shown.map(name)).toEqual([
      "bake text",
      "run-fold",
      "closed 1",
      "baking",
      "closed 2",
      "how long text",
      "ten minutes",
    ]);
    const { shown } = show(items, { show: "me" }, { [forkStretchGroup("hot")]: true });
    expect(shown.map(name).slice(4, 9)).toEqual([
      "open 2",
      "in:hot",
      "out:thanks",
      "told the oven",
      "end 2",
    ]);
    // The row below holds still while the stretch above it closes.
    expect(shown[8]!.forkStretch!.holds).toBe("m-how long");
    expect(new Set(shown.map(({ id }) => id)).size).toBe(shown.length);
  });

  it("redraws only the row that streams", () => {
    const show = screen();
    const items = bakery();
    for (const filter of [FORK_EVERYTHING, { show: "me" }] as const) {
      const before = show(items, filter).shown;
      expect(show(items, filter).shown).toBe(before);
      const last = items.at(-1)!;
      const grown = { ...last.item, text: "ten minutes more" } as OrchestrationV2TurnItem;
      const after = show([...items.slice(0, -1), { ...last, item: grown }], filter).shown;
      expect(after.filter((row, index) => row !== before[index])).toEqual([after.at(-1)]);
    }
  });

  it("keeps an open question in view in every filter", () => {
    const { prompt, send, question } = thread();
    const items = [prompt("hot", "run-1", true), send("ok", "run-1"), question("glaze", "run-1")];
    for (const filter of [{ show: "me" }, { show: "agents", only: null }] as const) {
      const { shown } = screen()(items.map(project), filter);
      expect(shown.at(-1)).toMatchObject({
        type: "activity-group",
        activities: [{ projectedItem: { item: { id: "glaze" } } }],
      });
    }
  });

  it("knows when a filter hides what a jump points to", () => {
    const { shown, rows, feed, messages } = screen()(bakery(), { show: "me" });
    const display = { toolCallVisibility: "showAll" } as const;
    const hides = (target: string) =>
      forkFilterHides(target, shown, {
        feed,
        presented: rows,
        latestRun: null,
        display,
        messages,
      });
    expect(hides("m-told the oven")).toBe(true);
    expect(hides("m-hot")).toBe(true);
    expect(hides("heat")).toBe(true);
    expect(hides("m-baking")).toBe(false);
    expect(hides("not loaded")).toBe(false);
  });
});

it("remembers Just me on the device, and nothing else under its name", () => {
  expect(forkPreferences({ forkJustMe: true })).toEqual({ forkJustMe: true });
  expect(forkPreferences({ forkJustMe: "yes" as never })).toEqual({});
  // The Inbox has a name for each way to arrange it, and none for one it does not know.
  const arranged = { forkInboxGroup: "bot", forkInboxSort: "newest" } as const;
  expect(forkPreferences(arranged)).toEqual(arranged);
  expect(forkPreferences({ forkInboxGroup: "mood", forkInboxSort: 2 } as never)).toEqual({});
});
