import { MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { placeForkRequests } from "../../forkRequestEntries";
import type { TimelineEntry } from "../../session-logic";
import { deriveMessagesTimelineRows } from "./MessagesTimeline.logic";

describe("v2 run and attempt history", () => {
  it.each([true, false])(
    "shows an open question by itself between tool calls while the agent works: %s",
    (isWorking) => {
      const runId = RunId.make("run-question");
      const at = (second: number) => `2026-01-01T00:00:0${second}.000Z`;
      const work = (id: string, second: number, more: object): TimelineEntry => ({
        id,
        kind: "work",
        createdAt: at(second),
        entry: { id, createdAt: at(second), runId, label: id, tone: "tool", ...more },
      });
      const question = {
        type: "user_input_request",
        status: "waiting",
        requestId: "fork:inbox:art:0",
        questions: [{ id: "cover", forkRevision: 1 }],
      };
      const shown = deriveMessagesTimelineRows({
        timelineEntries: [
          work("ask", 1, { toolLifecycleStatus: "completed" }),
          work("question", 2, { projectedItem: { item: question } }),
          work("next", 3, { toolLifecycleStatus: "completed" }),
        ],
        isWorking,
        runningRunId: isWorking ? runId : null,
        activeTurnStartedAt: isWorking ? at(0) : null,
        turnDiffSummaries: [],
        supportsConversationRollback: false,
      });
      expect(
        shown.flatMap((row) =>
          row.kind === "work" ? [row.groupedEntries.map(({ id }) => id)] : [],
        ),
      ).toContainEqual(["question"]);
    },
  );
});

describe("the line of a question that is over", () => {
  const at = (minute: number) => `2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z`;
  const said = (id: string, minute: number, role: "user" | "assistant", run: string, text = id) =>
    ({
      id,
      kind: "message",
      createdAt: at(minute),
      message: {
        id: MessageId.make(id),
        role,
        text,
        runId: RunId.make(run),
        createdAt: at(minute),
        updatedAt: at(minute),
        streaming: false,
      },
    }) as unknown as TimelineEntry;
  const tool = (id: string, minute: number, run: string) =>
    ({
      id,
      kind: "work",
      createdAt: at(minute),
      entry: {
        id,
        createdAt: at(minute),
        runId: RunId.make(run),
        label: id,
        tone: "tool",
        itemType: "command_execution",
        command: id,
        toolLifecycleStatus: "completed",
      },
    }) as unknown as TimelineEntry;
  const PLAN = `Here is the plan.\n\n${"The hall is by the water. ".repeat(20)}`;
  const ask = (name: string, minute: number, answeredAt?: number) => {
    const requestId = `fork:inbox:${name}`;
    const id = `item:${requestId}`;
    const item = {
      id,
      type: "user_input_request",
      requestId,
      questions: [{ id: "q", question: name, header: "", options: [], forkRevision: 1 }],
      status: answeredAt === undefined ? "waiting" : "completed",
      ...(answeredAt === undefined
        ? {}
        : { completedAt: DateTime.makeUnsafe(at(answeredAt)), questionAnswer: { answers: {} } }),
    };
    return {
      id,
      kind: "work",
      createdAt: at(minute),
      entry: {
        id,
        createdAt: at(minute),
        runId: RunId.make("one"),
        label: name,
        tone: "info",
        projectedItem: { item },
        ...(answeredAt === undefined ? {} : { questionAnswer: item.questionAnswer }),
      },
    } as unknown as TimelineEntry;
  };
  const SETTINGS = ["showAll", "hideSuccessful", "hideAll", "zen"] as const;
  const rowsOf = (
    entries: readonly TimelineEntry[],
    toolCallVisibility: (typeof SETTINGS)[number],
    workingRun: string | null = null,
  ) =>
    deriveMessagesTimelineRows({
      timelineEntries: entries,
      toolCallVisibility,
      isWorking: workingRun !== null,
      runningRunId: workingRun === null ? null : RunId.make(workingRun),
      activeTurnStartedAt: workingRun === null ? null : at(0),
      turnDiffSummaries: [],
      supportsConversationRollback: false,
    });
  const isAsk = (row: ReturnType<typeof rowsOf>[number]) =>
    row.kind === "work" &&
    row.groupedEntries.every(
      ({ projectedItem }) => projectedItem?.item.type === "user_input_request",
    );

  /** One turn with work on both sides of its questions, a reply, and what came after it. */
  const thread = (
    answers: readonly (number | undefined)[],
    after: readonly TimelineEntry[] = [],
  ) => [
    said("prompt", 0, "user", "one"),
    tool("read", 1, "one"),
    said("plan", 2, "assistant", "one", PLAN),
    ...answers.map((answer, index) => ask(`q${index}`, 3, answer)),
    tool("write", 4, "one"),
    said("reply", 5, "assistant", "one", "Two questions are open."),
    ...after,
  ];
  const secondTurn = [tool("build", 30, "two"), said("built", 31, "assistant", "two")];
  const thirdTurn = [
    said("next", 40, "user", "three"),
    tool("test", 41, "three"),
    said("tested", 42, "assistant", "three"),
  ];

  it.each(
    SETTINGS.flatMap(
      (setting) =>
        [
          [setting, "after the turn", [20], [], null],
          [setting, "while the agent works", [4], [], "one"],
          [setting, "two turns later", [50], [...secondTurn, ...thirdTurn], null],
          [setting, "six between turns", [20, 21, 22, 23, 24, 25], secondTurn, null],
        ] as const,
    ),
  )("with %s, answering %s only adds the lines", (setting, _when, answers, after, working) => {
    const rest = (entries: readonly TimelineEntry[]) =>
      rowsOf(entries, setting, working).flatMap((row) =>
        // How close a row sits to the one above it.
        isAsk(row) ? [] : [{ ...row, continuesWorkLog: undefined }],
      );
    const answered = thread(answers, after);
    // Folds, their times, and each reply's time and buttons stay as they were.
    expect(rest(placeForkRequests(answered))).toEqual(rest(answered));
    if (working === null)
      expect(rest(placeForkRequests(answered))).toEqual(
        rest(
          thread(
            answers.map(() => undefined),
            after,
          ),
        ),
      );
    const now = rowsOf(placeForkRequests(answered), setting, working);
    const lines = now.filter((row) => isAsk(row) && !row.id.endsWith(":asked"));
    expect(lines.map(({ id }) => id)).toEqual(
      answers.map((_, index) => `item:fork:inbox:q${index}`),
    );
    const order = now.map(({ id }) => id);
    const reply = order.indexOf("reply");
    for (const [index, { id }] of lines.entries())
      if (answers[index]! > 5) expect(order.indexOf(id)).toBeGreaterThan(reply);
    if (after === secondTurn)
      expect(order.indexOf("built")).toBeGreaterThan(order.indexOf(lines.at(-1)!.id));
  });
});
