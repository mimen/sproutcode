import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { runningGroupSize, runningGroups } from "./forkRunning.ts";
import type { EnvironmentThreadShell } from "./shell.ts";

type Thread = Parameters<typeof runningGroups>[0][number];
type Status = NonNullable<EnvironmentThreadShell["runtime"]>["status"];

const thread = (
  id: string,
  status: Status | null,
  over: { bot?: true; owner?: string; parent?: string; env?: string; startedAt?: string } = {},
): Thread =>
  ({
    environmentId: EnvironmentId.make(over.env ?? "env"),
    id: ThreadId.make(id),
    botId: over.bot ? id : null,
    ownerBotThreadId: over.owner ? ThreadId.make(over.owner) : null,
    lineage: {
      parentThreadId: over.parent ? ThreadId.make(over.parent) : null,
      relationshipToParent: over.parent ? "subagent" : null,
      rootThreadId: ThreadId.make(id),
    },
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    interactionMode: "default",
    latestRun: null,
    runtime: status && { status, activeRunId: null, activityStartedAt: over.startedAt ?? null },
  }) as unknown as Thread;

const summary = (threads: readonly Thread[]) =>
  runningGroups(threads).map((group) => [
    group.root.id,
    runningGroupSize(group),
    group.agents.map(({ id }) => id),
  ]);

describe("runningGroups", () => {
  it("counts a helper's helper under the bot that owns the thread at the top", () => {
    expect(
      summary([
        thread("platform", null, { bot: true }),
        thread("burn", null, { owner: "platform" }),
        thread("judge", null, { parent: "burn" }),
        thread("check", "running", { parent: "judge" }),
      ]),
    ).toEqual([["platform", 1, ["check"]]]);
  });

  it("puts the bot with the most behind it first, and the longest run first in it", () => {
    expect(
      summary([
        thread("cfo", "running", { bot: true }),
        thread("platform", "running", { bot: true }),
        thread("new", "running", { owner: "platform", startedAt: "2026-12-24T05:40:00.000Z" }),
        thread("old", "running", { owner: "platform", startedAt: "2026-12-24T01:00:00.000Z" }),
      ]),
    ).toEqual([
      ["platform", 3, ["old", "new"]],
      ["cfo", 1, []],
    ]);
  });

  it("stands a thread no bot owns, or whose owner is on another machine, on its own", () => {
    expect(
      summary([
        thread("mine", "running"),
        thread("bot", null, { bot: true, env: "other" }),
        thread("orphan", "running", { owner: "bot" }),
      ]),
    ).toEqual([
      ["mine", 1, []],
      ["orphan", 1, []],
    ]);
  });

  it("leaves out an agent that only waits for the helpers it started", () => {
    expect(
      summary([
        thread("bot", "idle", { bot: true }),
        thread("helper", "running", { parent: "bot" }),
      ]),
    ).toEqual([["bot", 1, ["helper"]]]);
  });

  it("survives threads that own each other", () => {
    expect(
      summary([thread("a", "running", { owner: "b" }), thread("b", null, { owner: "a" })]),
    ).toHaveLength(1);
  });
});
