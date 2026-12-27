import { RunId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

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
