import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotReport } from "@t3tools/contracts/forkBots";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { scopeThreadRef, scopedThreadKey } from "../environment/index.ts";
import * as logic from "./forkBotsSection.ts";
import {
  type BotThread,
  botOwed,
  botReplied,
  forkBotSessionTargets,
  splitBotThreads,
} from "./forkBotsSection.ts";

const environmentId = EnvironmentId.make("env");
const completedAt = "2026-11-23T10:05:00.000Z";

// Every case but the snooze ones reads the counts at one moment.
const NOW = Date.parse("2026-11-23T12:00:00.000Z");
type Counted = Parameters<typeof logic.botAsks>[0];
const botAsks = (thread: Counted) => logic.botAsks(thread, NOW);
const botRowState = (thread: BotThread) => logic.botRowState(thread, NOW);
function bot(title: string, overrides: Partial<BotThread> = {}): BotThread {
  return {
    environmentId,
    id: ThreadId.make(title),
    title,
    botId: title.toLowerCase(),
    settledOverride: null,
    hasActionableProposedPlan: false,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    interactionMode: "default",
    runtime: null,
    lastVisitedAt: completedAt,
    latestRun: {
      runId: "run" as never,
      status: "completed",
      assistantMessageId: null,
      requestedAt: "2026-11-23T10:00:00.000Z",
      startedAt: "2026-11-23T10:00:00.000Z",
      completedAt,
    },
    ...overrides,
  } as BotThread;
}

const report = (asks: number, due = false): ForkBotReport => ({
  asks,
  status: "status",
  due,
  reportedAt: completedAt,
});
const failedRun = { ...bot("x").latestRun!, status: "failed" as const };
const runtimeRunning = {
  status: "running" as const,
  activeRunId: null,
  providerInstanceId: ProviderInstanceId.make("codex"),
  providerName: null,
  lastError: null,
  updatedAt: completedAt,
};
const failed = bot("Failed", { latestRun: failedRun });
const asks = bot("Asks", { botReport: report(2) });
const quiet = bot("Quiet");
const settled = bot("Settled", { settledOverride: "settled", botReport: report(5) });
const working = bot("Working", { runtime: runtimeRunning });
const keyOf = (thread: BotThread) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
const all = [working, settled, failed, asks, quiet];

describe("snoozed asks", () => {
  const wake = "2026-11-23T15:00:00.000Z";
  const before = Date.parse("2026-11-23T14:59:00.000Z");
  const after = Date.parse(wake);
  // Two asks, one snoozed and due soon; the other is not due.
  const snoozedOne = bot("Snoozed one", {
    botReport: { ...report(2), snoozes: [{ until: wake, due: true }] },
  });
  const snoozedAll = bot("Snoozed all", {
    botReport: { ...report(1), snoozes: [{ until: wake, due: false }] },
  });

  it("leave the report count until their time, then count again", () => {
    expect(logic.botAsks(snoozedOne, before)).toBe(1);
    expect(logic.botAsks(snoozedOne, after)).toBe(2);
  });

  it("leave a bot with nothing else open quiet", () => {
    expect(logic.botRowState(snoozedAll, before)).toBe("quiet");
    expect(logic.botRowState(snoozedAll, after)).toBe("asks");
  });
});

describe("botRowState", () => {
  it("shows one signal: asking, then failed, then running, then asks, else quiet", () => {
    const asking = bot("Asking", {
      hasPendingUserInput: true,
      latestRun: failedRun,
      runtime: runtimeRunning,
      botReport: report(3),
    });
    expect(botRowState(asking)).toBe("asking");
    expect(botRowState(bot("F", { latestRun: failedRun, botReport: report(3) }))).toBe("failed");
    expect(botRowState(bot("W", { runtime: runtimeRunning, botReport: report(3) }))).toBe(
      "working",
    );
    expect(botRowState(asks)).toBe("asks");
    expect(botRowState(quiet)).toBe("quiet");
  });

  it("no longer lights up for a completed or unread run", () => {
    expect(botRowState(bot("Unread", { lastVisitedAt: "2026-11-23T09:00:00.000Z" }))).toBe("quiet");
  });

  it("lights nothing for a run another bot started", () => {
    expect(botRowState(bot("F", { latestRun: failedRun, latestRunAgentSent: true }))).toBe("quiet");
    expect(botRowState(bot("W", { runtime: runtimeRunning, latestRunAgentSent: true }))).toBe(
      "quiet",
    );
    // Its own asks still show, and a question it puts to the user still comes first.
    expect(
      botRowState(
        bot("A", { latestRunAgentSent: true, latestRun: failedRun, botReport: report(1) }),
      ),
    ).toBe("asks");
    expect(botRowState(bot("Q", { latestRunAgentSent: true, hasPendingUserInput: true }))).toBe(
      "asking",
    );
  });

  it("is quiet once settled, whatever it last reported", () => {
    expect(botRowState(settled)).toBe("quiet");
    expect(botRowState(bot("S", { settledOverride: "settled", latestRun: failedRun }))).toBe(
      "quiet",
    );
  });
});

describe("owed", () => {
  const owing = bot("Inbox Watch", { botReport: { ...report(0, true), owed: 5 } });

  it("keeps legacy reports visible without adding them to the live Inbox count", () => {
    expect(botRowState(owing)).toBe("asks");
    expect(botOwed({ ...owing, settledOverride: "settled" }, NOW)).toBe(0);
  });
});

describe("Inbox badges", () => {
  it("counts visible requests independently of active status and isolates environments", () => {
    const waiting = bot("CFO", { hasPendingUserInput: true, botReport: report(1) });
    const other = { ...waiting, environmentId: EnvironmentId.make("other") };
    const entry = { environmentId, threadId: waiting.id };
    const inboxCounts = logic.countInboxByThread(
      [
        entry,
        entry,
        entry,
        { ...entry, due: NOW + 1 },
        { ...entry, due: NOW - 1 },
        { ...entry, environmentId: other.environmentId },
      ],
      NOW,
    );
    expect(inboxCounts.get(keyOf(waiting))).toEqual({ count: 5, overdue: true });
    expect(inboxCounts.get(keyOf(other))).toEqual({ count: 1, overdue: false });
  });
});

describe("botAsks", () => {
  it("reads the asks the bot reported, never a count in its title", () => {
    expect(botAsks(bot("Needs you", { botReport: report(4) }))).toBe(4);
    expect(botAsks(bot("Needs you · 81", { botReport: report(0) }))).toBe(0);
    expect(botAsks(bot("Needs you · 81"))).toBe(0);
  });

  it("counts nothing on a settled helper thread", () => {
    expect(botAsks(settled)).toBe(0);
  });
});

describe("a bot waiting on the user", () => {
  const asking = bot("Zz Asking", {
    hasPendingUserInput: true,
    latestRun: { ...bot("x").latestRun!, status: "waiting", completedAt: null },
  });
  const approval = bot("Zz Approval", { hasPendingApprovals: true });

  it("is asking, not quiet, whether it waits on input or an approval", () => {
    expect(botRowState(asking)).toBe("asking");
    expect(botRowState(approval)).toBe("asking");
  });
});

describe("forkBotTeam", () => {
  it("checks in with everyone below a parent, and with the whole group from its lead", () => {
    const bots = [
      { id: "auf events", group: "AUF" },
      { id: "umbrella weekend", group: "AUF", parent: "auf events" },
      { id: "uw budget", group: "AUF", parent: "umbrella weekend" },
      { id: "ads", group: "AUF" },
    ];
    expect([...logic.forkBotTeam(bots, "auf events")]).toEqual([
      "auf events",
      "umbrella weekend",
      "uw budget",
    ]);
    const led = bots.map((entry) => (entry.id === "ads" ? { ...entry, lead: true } : entry));
    expect(logic.forkBotTeam(led, "ads").size).toBe(4);
  });
});

describe("splitBotThreads", () => {
  it("takes settled and pinned bots out of every other section", () => {
    const pinned = { ...bot("Pinned"), pinnedAt: completedAt };
    const plainSettled = { ...bot("Plain", { settledOverride: "settled" }), botId: null };
    const { bots, others } = splitBotThreads([settled, pinned, plainSettled]);
    expect(bots).toEqual([settled, pinned]);
    expect(others).toEqual([plainSettled]);
  });
});

describe("forkBotSessionTargets", () => {
  it("picks one thread per bot, its live thread over a settled helper, and skips plain threads", () => {
    const helper = bot("Helper", { botId: "cfo", settledOverride: "settled" });
    const live = bot("CFO", { botId: "cfo" });
    const doctor = bot("Doctor", { botId: "bot-doctor" });
    const plain = bot("Plain", { botId: null });
    const remote = { ...live, environmentId: EnvironmentId.make("remote") };
    expect(forkBotSessionTargets([helper, doctor, remote, live, plain])).toEqual([
      live,
      doctor,
      remote,
    ]);
  });
});

describe("replied", () => {
  const reply = (completedAt: string) => ({
    botReply: { runId: "run:user", messageId: "message:answer", completedAt },
  });
  const visited = "2026-11-23T10:05:00.000Z";
  const answered = bot("Ops Watch", {
    lastVisitedAt: visited,
    ...reply("2026-11-23T11:00:00.000Z"),
  });

  it("lights when the bot answered a run the user started after their last visit", () => {
    expect(botReplied(answered)).toBe(true);
    expect(botRowState(answered)).toBe("replied");
  });

  it("clears on a visit after the reply, and stays quiet once settled", () => {
    expect(botReplied({ ...answered, lastVisitedAt: "2026-11-23T12:00:00.000Z" })).toBe(false);
    expect(botReplied({ ...answered, settledOverride: "settled" })).toBe(false);
  });

  it("stays lit when a later run another bot started lands", () => {
    const later = {
      ...answered,
      latestRunAgentSent: true,
      latestRun: { ...answered.latestRun!, completedAt: "2026-11-23T13:00:00.000Z" },
    };
    expect(botRowState(later)).toBe("replied");
  });

  it("ranks just below asking, above failed and asks", () => {
    expect(botRowState({ ...answered, hasPendingUserInput: true })).toBe("asking");
    expect(botRowState({ ...answered, latestRun: failedRun, botReport: report(3) })).toBe(
      "replied",
    );
  });
});

describe("a bot the user chats with", () => {
  const chatting = bot("Chatting", {
    botChatAt: completedAt,
    hasPendingUserInput: true,
    runtime: runtimeRunning,
  });

  it("keeps an open chat eligible for the lists other threads sit in", () => {
    expect(splitBotThreads([chatting, quiet]).others).toEqual([chatting]);
  });

  it("shows only contextual recommendations, respects handoff scope and expiry, and prioritizes kept picks", () => {
    const bots = [chatting, ...all];
    const general = {
      botId: asks.botId!,
      reason: "Review the open asks",
      expiresAt: "2026-11-24T12:00:00Z",
    };
    const blank = {
      botId: quiet.botId!,
      reason: "   ",
      expiresAt: "2026-11-24T12:00:00Z",
    };
    const handoff = {
      botId: working.botId!,
      fromBotId: chatting.botId!,
      reason: "Review the draft",
      expiresAt: "2026-11-24T12:00:00Z",
    };
    const suggestions = (
      env: EnvironmentId,
      routeThreadKey: string | null,
      options?: { nowMs?: number; kept?: readonly string[]; dismissed?: readonly string[] },
    ) =>
      logic.botSuggestions(
        bots,
        [{ environmentId: env, recommendations: [general, blank, handoff] }],
        {
          nowMs: options?.nowMs ?? NOW,
          routeThreadKey,
          ...(options?.kept ? { kept: options.kept } : {}),
          ...(options?.dismissed ? { dismissed: options.dismissed } : {}),
        },
      );
    expect(suggestions(environmentId, keyOf(chatting)).map((s) => s.thread.title)).toEqual([
      "Working",
      "Asks",
    ]);
    expect(
      suggestions(environmentId, keyOf(chatting), { kept: [keyOf(asks), keyOf(quiet)] }).map(
        (s) => s.thread.title,
      ),
    ).toEqual(["Asks", "Working"]);
    expect(suggestions(environmentId, null).map((s) => s.thread.title)).toEqual(["Asks"]);
    expect(suggestions(EnvironmentId.make("other"), keyOf(chatting))).toEqual([]);
    expect(
      suggestions(environmentId, keyOf(chatting), { nowMs: Date.parse(handoff.expiresAt) }),
    ).toEqual([]);
    expect(logic.botSuggestions(bots, [], { nowMs: NOW })).toEqual([]);
  });
});
