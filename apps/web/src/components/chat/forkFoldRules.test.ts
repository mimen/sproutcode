import { expect, it } from "vite-plus/test";

import { deriveMessagesTimelineRows } from "./MessagesTimeline.logic";

const runId = "turn-1" as never;
const at = (second: number) => `2027-01-01T00:00:0${second}Z`;
const reply = (id: string, second: number, text: string) => ({
  id,
  kind: "message" as const,
  createdAt: at(second),
  message: {
    id: id as never,
    role: "assistant" as const,
    text,
    runId,
    createdAt: at(second),
    updatedAt: at(second),
    streaming: false,
  },
});
const work = {
  id: "work",
  kind: "work" as const,
  createdAt: at(2),
  entry: {
    id: "work",
    createdAt: at(2),
    runId,
    label: "Ran command",
    tone: "tool" as const,
    itemType: "command_execution" as const,
    toolLifecycleStatus: "completed" as const,
  },
};
const folds = (last: string, expanded = false) =>
  deriveMessagesTimelineRows({
    latestRun: { runId, status: "completed", startedAt: at(0), completedAt: at(5) },
    isWorking: false,
    activeTurnStartedAt: null,
    turnDiffSummaries: [],
    supportsConversationRollback: false,
    ...(expanded ? { expandedRunIds: new Set([runId]) } : {}),
    timelineEntries: [
      reply("first", 1, "Mended it. [Small repairs](rule:r1)"),
      work,
      reply("last", 4, last),
    ],
  }).flatMap((row) => (row.kind === "turn-fold" ? [row.forkRules?.map(({ name }) => name)] : []));

it("a folded turn names the rule that only its hidden replies name", () => {
  expect(folds("All done.")).toEqual([["Small repairs"]]);
  expect(folds("All done. [Small repairs](rule:r1)")).toEqual([undefined]);
  expect(folds("All done.", true)).toEqual([undefined]);
});
