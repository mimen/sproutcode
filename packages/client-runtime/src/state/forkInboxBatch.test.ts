import {
  EnvironmentId,
  MessageId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { forkInboxBatchReply, isForkBotChatMessage } from "@t3tools/contracts/forkBots";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { mSource } from "gt-i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  createForkInboxActions,
  type ForkInboxClient,
  type ForkInboxJob,
} from "./forkInboxActions.ts";
import {
  batchSelectAllState,
  canBatchDismissEntries,
  clearRecoveredBatchAskDraft,
  commonBatchDecisionOptions,
  describeBatchAskScope,
  editBatchAskDraft,
  EMPTY_BATCH_ASK_DRAFT,
  EMPTY_BATCH_SELECTION,
  evaluateBatchPullRequestShip,
  type ForkInboxBatchAskDraft,
  forkInboxBatchEligibility,
  forkInboxBatchLines,
  type ForkInboxPullRequestLiveState,
  reconcileBatchSelection,
  requestBatchAskTargets,
  requestBatchMemberRefs,
  restoreBatchAskDraft,
  selectedBatchEntries,
  toggleBatchItemSelection,
  toggleBatchSelectAll,
} from "./forkInboxBatch.ts";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
  groupForkInbox,
} from "./forkInboxList.ts";
import { createForkInboxSession } from "./forkInboxSession.ts";
import { forkInboxStream } from "./forkInboxStream.ts";
import { placeForkInbox } from "./forkInboxUpdates.ts";

const ENV = EnvironmentId.make("m5");
const NOW = Date.parse("2026-12-28T16:00:00.000Z");

const makeEntry = (key: string, overrides: Partial<ForkInboxEntry> = {}): ForkInboxEntry => ({
  environmentId: ENV,
  threadId: ThreadId.make(`thread-${overrides.botId ?? "watcher"}`),
  botId: overrides.botId ?? "watcher",
  key,
  type: "question",
  version: "1",
  title: `Item ${key}`,
  category: "decision",
  createdAt: "2026-12-28T12:00:00.000Z",
  ...overrides,
});

const makeUpdate = (
  id: string,
  overrides: Partial<ForkInboxUpdateEntry> = {},
): ForkInboxUpdateEntry => ({
  environmentId: ENV,
  threadId: ThreadId.make(`thread-${overrides.botId ?? "watcher"}`),
  botId: overrides.botId ?? "watcher",
  id,
  text: `Update ${id}`,
  at: "2026-12-28T15:00:00.000Z",
  ...overrides,
});

describe("forkInboxBatch clustering and pipeline", () => {
  it("clusters contiguous reversible same-bot decisions and cross-bot PR ship cards before bot folding", () => {
    const entries = [
      // Due item stays visible individually, never collapsed
      makeEntry("due-1", {
        botId: "watcher",
        due: "2026-12-28",
        batchOptions: ["Keep", "Skip"],
      }),
      // Waiting item stays visible individually
      makeEntry("wait-1", {
        botId: "watcher",
        waiting: { who: "Alex" },
        batchOptions: ["Keep", "Skip"],
      }),
      // Expiring item stays visible individually (different bot so watcher has only 1 other unbatched item)
      makeEntry("exp-1", {
        botId: "auth",
        runsOutAt: "2026-12-29T00:00:00.000Z",
        batchOptions: ["Keep", "Skip"],
      }),
      // Contiguous run of 3 same-bot reversible decisions sharing "Keep"
      makeEntry("save-1", { botId: "watcher", batchOptions: ["Keep", "Archive"] }),
      makeEntry("save-2", { botId: "watcher", batchOptions: ["Keep", "Snooze"] }),
      makeEntry("save-3", { botId: "watcher", batchOptions: ["Keep", "Skip"] }),
      // Non-eligible draft from watcher breaks run and stays individual (batched save-1..3 did NOT count toward SHOWN_PER_BOT!)
      makeEntry("draft-1", { botId: "watcher", type: "draft", category: "message" }),
      // Cross-bot clean PR ship cards cluster together
      makeEntry("pr-1", {
        botId: "eng-a",
        batchPullRequest: { repository: "mimen/sproutcode", number: 101, ships: ["Ship it"] },
      }),
      makeEntry("pr-2", {
        botId: "eng-b",
        batchPullRequest: { repository: "mimen/sproutcode", number: 102, ships: ["Ship it"] },
      }),
      // 3 non-eligible decisions from the same bot still use ordinary bot folding (2 shown + 1 folded)
      makeEntry("manual-1", { botId: "ops" }),
      makeEntry("manual-2", { botId: "ops" }),
      makeEntry("manual-3", { botId: "ops" }),
    ];

    const groups = groupForkInbox(entries, "priority", NOW);
    const lines = forkInboxBatchLines(groups, {
      nowMs: NOW,
      unfolded: new Set(),
      expandedBatches: new Set(),
      fold: true,
    });

    expect(
      lines.map((line) =>
        line.type === "group"
          ? `group:${line.key}:${line.count}`
          : line.type === "batch-header"
            ? `batch:${line.batch.kind}:${line.count}:${line.batch.sources.length}`
            : line.type === "fold"
              ? `fold:${line.count}`
              : line.type === "entry" || line.type === "batch-entry"
                ? line.entry.key
                : line.type,
      ),
    ).toEqual([
      "group:today:1",
      "due-1",
      "group:whenever:11",
      "wait-1",
      "exp-1",
      "batch:decision:3:1",
      "draft-1",
      "batch:pr:2:2",
      "manual-1",
      "manual-2",
      "fold:1",
    ]);

    const decisionBatch = lines.find(
      (line): line is Extract<typeof line, { type: "batch-header" }> =>
        line.type === "batch-header" && line.batch.kind === "decision",
    )!.batch;
    expect(decisionBatch.commonOptions).toEqual(["Keep"]);

    // Expanding shows inline batch-entry rows + batch-bar only when selectedBatchIds contains it
    const expanded = forkInboxBatchLines(groups, {
      nowMs: NOW,
      unfolded: new Set(),
      expandedBatches: new Set([decisionBatch.id]),
      selectedBatchIds: new Set([decisionBatch.id]),
      fold: true,
    });
    expect(expanded.filter((line) => line.type === "batch-entry").map((l) => l.entry.key)).toEqual([
      "save-1",
      "save-2",
      "save-3",
    ]);
    expect(
      expanded.some((line) => line.type === "batch-bar" && line.batch.id === decisionBatch.id),
    ).toBe(true);
  });

  it("clusters Queue Good to know updates separately across bots", () => {
    const updates = [
      makeUpdate("u1", { botId: "watcher" }),
      makeUpdate("u2", { botId: "finance" }),
      makeUpdate("u3", { botId: "ops" }),
    ];
    const placed = placeForkInbox({ open: [], updates }, NOW);
    const stream = forkInboxStream([], placed, {
      byDue: true,
      expandedBatches: new Set(),
    });
    expect(stream.map((l) => l.type)).toEqual(["group", "update-batch-header"]);
    const header = stream[1] as Extract<(typeof stream)[number], { type: "update-batch-header" }>;
    expect(header.count).toBe(3);
    expect(header.batch.sources).toHaveLength(3);
  });

  it("rejects eligibility for drafts, secrets, waits, due, waiting, and runsOutAt", () => {
    expect(
      forkInboxBatchEligibility(makeEntry("d", { type: "draft", batchOptions: ["Keep"] })),
    ).toBeNull();
    expect(
      forkInboxBatchEligibility(makeEntry("s", { type: "secret", batchOptions: ["Keep"] })),
    ).toBeNull();
    expect(
      forkInboxBatchEligibility(makeEntry("w", { type: "wait", batchOptions: ["Keep"] })),
    ).toBeNull();
    expect(
      forkInboxBatchEligibility(makeEntry("u", { due: "2026-12-30", batchOptions: ["Keep"] })),
    ).toBeNull();
    expect(
      forkInboxBatchEligibility(
        makeEntry("wt", { waiting: { who: "Sam" }, batchOptions: ["Keep"] }),
      ),
    ).toBeNull();
    expect(
      forkInboxBatchEligibility(
        makeEntry("r", { runsOutAt: "2026-12-30T00:00:00.000Z", batchOptions: ["Keep"] }),
      ),
    ).toBeNull();
  });
});

describe("frozen selection and tri-state Select all", () => {
  it("freezes versions, keeps new arrivals unchecked, and drops changed cards", () => {
    const e1 = makeEntry("a", { version: "1", batchOptions: ["Keep"] });
    const e2 = makeEntry("b", { version: "1", batchOptions: ["Keep"] });
    const batchId = "batch:whenever:decision:m5\nwatcher:0";
    const members = requestBatchMemberRefs([e1, e2]);

    let sel = EMPTY_BATCH_SELECTION;
    expect(batchSelectAllState(sel, batchId, members)).toEqual({ state: "none", selectedCount: 0 });

    sel = toggleBatchItemSelection(sel, batchId, forkInboxEntryId(e1), forkInboxVersionId(e1));
    expect(batchSelectAllState(sel, batchId, members)).toEqual({ state: "some", selectedCount: 1 });

    sel = toggleBatchSelectAll(sel, batchId, members);
    expect(batchSelectAllState(sel, batchId, members)).toEqual({ state: "all", selectedCount: 2 });

    // Card e2 changes version -> drops out; new card e3 arrives -> stays unchecked!
    const e2Changed = { ...e2, version: "2" };
    const e3New = makeEntry("c", { version: "1", batchOptions: ["Keep"] });
    const nextMembers = requestBatchMemberRefs([e1, e2Changed, e3New]);
    sel = reconcileBatchSelection(sel, new Map([[batchId, nextMembers]]));
    expect(batchSelectAllState(sel, batchId, nextMembers)).toEqual({
      state: "some",
      selectedCount: 1,
    });
    expect(
      selectedBatchEntries(sel, {
        id: batchId,
        kind: "decision",
        groupKey: "whenever",
        entries: [e1, e2Changed, e3New],
        sources: [`${ENV}\nwatcher`],
        commonOptions: ["Keep"],
        shipLabel: null,
      }).map((e) => e.key),
    ).toEqual(["a"]);

    // Toggle Select all from "some" selects all; toggling again from "all" unchecks all.
    sel = toggleBatchSelectAll(sel, batchId, nextMembers);
    expect(batchSelectAllState(sel, batchId, nextMembers)).toEqual({
      state: "all",
      selectedCount: 3,
    });
    sel = toggleBatchSelectAll(sel, batchId, nextMembers);
    expect(batchSelectAllState(sel, batchId, nextMembers)).toEqual({
      state: "none",
      selectedCount: 0,
    });
  });

  it("computes common reversible options and reversible Dismiss eligibility", () => {
    const a = makeEntry("a", { batchOptions: ["Keep", "Archive"] });
    const b = makeEntry("b", { batchOptions: ["Keep", "Skip"] });
    expect(commonBatchDecisionOptions([a, b])).toEqual(["Keep"]);
    expect(canBatchDismissEntries([a, b])).toBe(true);
    expect(canBatchDismissEntries([a, makeEntry("c", { type: "draft" })])).toBe(false);
  });
});

describe("guarded Ship all N gates", () => {
  const greenPr: ForkInboxPullRequestLiveState = {
    loading: false,
    failed: false,
    detail: {
      state: "open",
      isDraft: false,
      mergeability: "mergeable",
      checks: [{ name: "ci", status: "success", description: null, url: null, placeholder: false }],
    },
  };

  const pr1 = makeEntry("pr-1", {
    batchPullRequest: { repository: "mimen/sproutcode", number: 1, ships: ["Ship it"] },
  });
  const pr2 = makeEntry("pr-2", {
    batchPullRequest: { repository: "mimen/sproutcode", number: 2, ships: ["Ship it"] },
  });

  it("allows Ship all N only when all 5 gates pass", () => {
    const map = new Map([
      [forkInboxEntryId(pr1), greenPr],
      [forkInboxEntryId(pr2), greenPr],
    ]);
    expect(evaluateBatchPullRequestShip([pr1, pr2], map)).toEqual({
      allowed: true,
      shipLabel: "Ship it",
    });
  });

  it("blocks when draft, conflicts, running/failed/missing checks, or ambiguous ship labels", () => {
    const checkBlocked = (state: ForkInboxPullRequestLiveState, expectedCode: string) => {
      const map = new Map([
        [forkInboxEntryId(pr1), greenPr],
        [forkInboxEntryId(pr2), state],
      ]);
      expect(evaluateBatchPullRequestShip([pr1, pr2], map)).toMatchObject({
        allowed: false,
        code: expectedCode,
      });
    };

    checkBlocked({ loading: true, failed: false, detail: null }, "loading");
    checkBlocked({ ...greenPr, detail: { ...greenPr.detail!, isDraft: true } }, "draft");
    checkBlocked(
      { ...greenPr, detail: { ...greenPr.detail!, mergeability: "conflicting" } },
      "conflicts",
    );
    checkBlocked(
      {
        ...greenPr,
        detail: {
          ...greenPr.detail!,
          checks: [
            { name: "ci", status: "failure", description: null, url: null, placeholder: false },
          ],
        },
      },
      "checks-failed",
    );
    checkBlocked(
      {
        ...greenPr,
        detail: {
          ...greenPr.detail!,
          checks: [
            { name: "ci", status: "pending", description: null, url: null, placeholder: false },
          ],
        },
      },
      "checks-running",
    );
    checkBlocked({ ...greenPr, detail: { ...greenPr.detail!, checks: [] } }, "checks-missing");

    const prAmbiguous = makeEntry("pr-3", {
      batchPullRequest: {
        repository: "mimen/sproutcode",
        number: 3,
        ships: ["Ship it", "Ship tonight"],
      },
    });
    const prAmbiguous2 = makeEntry("pr-4", {
      batchPullRequest: {
        repository: "mimen/sproutcode",
        number: 4,
        ships: ["Ship it", "Ship tonight"],
      },
    });
    const ambMap = new Map([
      [forkInboxEntryId(prAmbiguous), greenPr],
      [forkInboxEntryId(prAmbiguous2), greenPr],
    ]);
    expect(evaluateBatchPullRequestShip([prAmbiguous, prAmbiguous2], ambMap)).toMatchObject({
      allowed: false,
      code: "ambiguous-label",
    });
  });
});

describe("batch Undo, Ask dispatch, and partial-failure Retry", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function makeHarness() {
    const registry = AtomRegistry.make();
    const session = createForkInboxSession<ForkInboxJob>({ registry, windowMs: 6_000 });
    const responded: { requestId: string; answers: unknown }[] = [];
    const startedTurns: { threadId: string; text: string }[] = [];
    const failOnce = new Set<string>();
    let failStartTurns = 0;
    const items = new Map<string, { revision: number; confirm?: boolean; options: string[] }>();

    const ok = AsyncResult.success({});
    const client: ForkInboxClient = {
      respond: async ({ input }) => {
        if (failOnce.has(input.requestId)) {
          failOnce.delete(input.requestId);
          return AsyncResult.fail(new Error("Transient RPC failure"));
        }
        responded.push({ requestId: input.requestId, answers: input.answers });
        return ok;
      },
      dismiss: async () => ok,
      startTurn: async ({ input }) => {
        if (failStartTurns > 0) {
          failStartTurns -= 1;
          return AsyncResult.fail(new Error("Thread offline"));
        }
        startedTurns.push({ threadId: input.threadId, text: input.message.text });
        return ok;
      },
      actOnInbox: async () => ok,
      snoozeQuestion: async () => ok,
      snoozeItem: async () => ok,
      actOnDraft: async () => AsyncResult.success({ outcome: "ok" } as never),
      answerSecret: async () => ok,
      interruptTurn: async () => ok,
      cancelQueuedRun: async () => ok,
      scheduleTask: async () => ok,
      readThread: () =>
        ({
          runtimeMode: "full-access",
          interactionMode: "default",
        }) as never,
      refresh: async () => true,
      readItem: async (entry) => {
        const spec = items.get(entry.key);
        if (!spec) return { item: null };
        return {
          item: {
            id: TurnItemId.make(`item:${entry.key}`),
            threadId: entry.threadId,
            runId: null,
            nodeId: null,
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal: 1,
            status: "waiting",
            title: null,
            startedAt: "2026-12-28T12:00:00.000Z" as never,
            completedAt: null,
            updatedAt: "2026-12-28T12:00:00.000Z" as never,
            type: "user_input_request",
            requestId: RuntimeRequestId.make(entry.key),
            responseMode: "message",
            questions: [
              {
                id: "q1",
                header: "Save",
                question: entry.title,
                forkRevision: spec.revision,
                forkFacts: spec.confirm === undefined ? {} : { confirm: spec.confirm },
                options: spec.options.map((label) => ({ label, description: label })),
              },
            ],
          } as never,
        };
      },
      newId: (() => {
        let i = 0;
        return () => `id-${++i}`;
      })(),
      messages: mSource,
      notify: () => {},
    };

    const actions = createForkInboxActions(client, session);
    return {
      registry,
      session,
      actions,
      responded,
      startedTurns,
      failOnce,
      setFailStartTurns: (count: number) => {
        failStartTurns = count;
      },
      items,
    };
  }

  it("retries ONLY failed items on partial failure without replaying successes", async () => {
    const h = makeHarness();
    const entries = ["k1", "k2", "k3", "k4"].map((key) =>
      makeEntry(key, { version: "1", batchOptions: ["Keep"] }),
    );
    for (const e of entries) h.items.set(e.key, { revision: 1, confirm: false, options: ["Keep"] });
    h.failOnce.add("k3");

    h.actions.batchAnswer({
      entries,
      optionLabel: "Keep",
      summary: "4 saves kept",
      formatPartial: (ok, fail) => `${ok} kept, ${fail} failed`,
    });

    // Still inside 6s undo window: nothing sent yet
    expect(h.responded).toHaveLength(0);
    expect(h.registry.get(h.session.stateAtom).pending).toHaveLength(1);

    // Navigation flush (ending=false) preserves batch Undo window
    h.session.flush(false);
    expect(h.responded).toHaveLength(0);
    expect(h.registry.get(h.session.stateAtom).pending).toHaveLength(1);

    // After 6s window, dispatches all 4 -> 3 succeed, k3 fails
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.responded.map((r) => r.requestId)).toEqual(["k1", "k2", "k4"]);
    const state = h.registry.get(h.session.stateAtom);
    expect(state.partialFailures).toHaveLength(1);
    expect(state.partialFailures[0]).toMatchObject({
      summary: "3 kept, 1 failed",
      succeeded: 3,
      failed: 1,
    });

    // Retry replays ONLY k3, never k1/k2/k4!
    await h.session.retryPartial(state.partialFailures[0]!.id);
    expect(h.responded.map((r) => r.requestId)).toEqual(["k1", "k2", "k4", "k3"]);
    expect(h.registry.get(h.session.stateAtom).partialFailures).toHaveLength(0);
  });

  it("exposes multiple unexpired Undos independently and calls onUndo to restore draft/selection", async () => {
    const h = makeHarness();
    const e1 = makeEntry("k1", { version: "1", batchOptions: ["Keep"] });
    const e2 = makeEntry("k2", { version: "1", batchOptions: ["Keep"] });
    h.items.set("k1", { revision: 1, confirm: false, options: ["Keep"] });
    h.items.set("k2", { revision: 1, confirm: false, options: ["Keep"] });

    let restoredFirst = false;
    h.actions.batchAnswer({
      entries: [e1],
      optionLabel: "Keep",
      summary: "1 kept",
      formatPartial: (ok, fail) => `${ok} kept, ${fail} failed`,
      onUndo: () => {
        restoredFirst = true;
      },
    });
    h.actions.batchAnswer({
      entries: [e2],
      optionLabel: "Keep",
      summary: "1 more kept",
      formatPartial: (ok, fail) => `${ok} kept, ${fail} failed`,
    });

    const pending = h.registry.get(h.session.stateAtom).pending;
    expect(pending).toHaveLength(2);

    // Undo the EARLIER submission by ID without touching the newer one!
    expect(h.session.undoById(pending[0]!.id)).toBe(true);
    expect(restoredFirst).toBe(true);
    expect(h.registry.get(h.session.stateAtom).pending).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.responded.map((r) => r.requestId)).toEqual(["k2"]);
  });

  it("sends consolidated [Inbox batch reply · N items] for single thread and per-thread [Inbox reply] across threads without closing cards", async () => {
    const h = makeHarness();
    const s1 = makeEntry("r1", {
      threadId: ThreadId.make("t-watcher"),
      botId: "watcher",
      itemId: "ITEM-1",
      title: "Save React post",
      version: "2",
    });
    const s2 = makeEntry("r2", {
      threadId: ThreadId.make("t-watcher"),
      botId: "watcher",
      title: "Save Effect post",
      version: "1",
    });
    const s3 = makeEntry("r3", {
      threadId: ThreadId.make("t-ops"),
      botId: "ops",
      title: "Bump node version",
      version: "1",
    });
    h.items.set("r1", { revision: 2, confirm: false, options: ["Keep"] });
    h.items.set("r2", { revision: 1, confirm: false, options: ["Keep"] });
    h.items.set("r3", { revision: 1, confirm: false, options: ["Keep"] });

    // Single thread consolidation
    const sameTargets = requestBatchAskTargets([s1, s2]);
    expect(describeBatchAskScope(sameTargets)).toMatchObject({
      count: 2,
      threadCount: 1,
      isSingleThread: true,
    });
    h.actions.batchAsk({
      targets: sameTargets,
      text: "Summarize both first",
      summary: "Sending to 2",
      formatPartial: (ok, fail) => `${ok} sent, ${fail} failed`,
    });
    // Ask NEVER closes cards
    expect(h.registry.get(h.session.stateAtom).closed.size).toBe(0);
    await vi.advanceTimersByTimeAsync(6_000);

    expect(h.startedTurns).toHaveLength(1);
    expect(h.startedTurns[0]!.text).toBe(
      forkInboxBatchReply(
        [
          { requestId: "r1", revision: "2", reportItemId: "ITEM-1", title: "Save React post" },
          { requestId: "r2", revision: "1", title: "Save Effect post" },
        ],
        "Summarize both first",
      ),
    );
    expect(
      isForkBotChatMessage({
        id: MessageId.make("m1"),
        text: h.startedTurns[0]!.text,
        createdBy: "user",
        scheduledTaskId: undefined,
        senderThreadId: undefined,
        linkedSender: undefined,
      }),
    ).toBe(false);

    // Multi-thread dispatch
    const multiTargets = requestBatchAskTargets([s1, s3]);
    expect(describeBatchAskScope(multiTargets)).toMatchObject({
      count: 2,
      threadCount: 2,
      isSingleThread: false,
    });
    h.actions.batchAsk({
      targets: multiTargets,
      text: "Hold until Monday",
      summary: "Sending to 2",
      formatPartial: (ok, fail) => `${ok} sent, ${fail} failed`,
    });
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.startedTurns).toHaveLength(3);
    expect(h.startedTurns[1]!.threadId).toBe("t-watcher");
    expect(h.startedTurns[1]!.text).toContain("[Inbox reply · Save React post]");
    expect(h.startedTurns[2]!.threadId).toBe("t-ops");
    expect(h.startedTurns[2]!.text).toContain("[Inbox reply · Bump node version]");
  });

  it("cancels unsent unpersisted batch submissions safely on unload (ending=true)", async () => {
    const h = makeHarness();
    const e1 = makeEntry("k1", { version: "1", batchOptions: ["Keep"] });
    h.items.set("k1", { revision: 1, confirm: false, options: ["Keep"] });
    h.actions.batchAnswer({
      entries: [e1],
      optionLabel: "Keep",
      summary: "1 kept",
      formatPartial: (ok, fail) => `${ok} kept, ${fail} failed`,
    });
    expect(h.registry.get(h.session.stateAtom).pending).toHaveLength(1);
    h.session.flush(true);
    expect(h.registry.get(h.session.stateAtom).pending).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.responded).toHaveLength(0);
  });

  it("ties Ask recovery to the failed submission: clears unchanged draft on Retry, preserves edits, and retires Retry on replacement", async () => {
    const h = makeHarness();
    const s1 = makeEntry("rec-1", {
      threadId: ThreadId.make("t-watcher"),
      botId: "watcher",
      title: "First save",
      version: "1",
    });
    const s2 = makeEntry("rec-2", {
      threadId: ThreadId.make("t-watcher"),
      botId: "watcher",
      title: "Second save",
      version: "1",
    });
    h.items.set("rec-1", { revision: 1, confirm: false, options: ["Keep"] });
    h.items.set("rec-2", { revision: 1, confirm: false, options: ["Keep"] });

    // Path 1: Retry succeeds with unchanged restored draft -> clears restored draft
    let draft: ForkInboxBatchAskDraft = EMPTY_BATCH_ASK_DRAFT;
    const targets = requestBatchAskTargets([s1, s2]);
    h.setFailStartTurns(1);
    h.actions.batchAsk({
      targets,
      text: "Original prompt",
      replaceKey: "ask:batch-1",
      summary: "Sending to 2",
      formatPartial: (ok, fail) => `${ok} sent, ${fail} failed`,
      onFailed: () => {
        draft = restoreBatchAskDraft(
          draft,
          { text: "Original prompt", scopeSignature: "sig-1" },
          "r1",
        );
      },
      onRecovered: () => {
        draft = clearRecoveredBatchAskDraft(draft, "r1", "Original prompt");
      },
    });
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.registry.get(h.session.stateAtom).partialFailures).toHaveLength(1);
    expect(draft).toMatchObject({ open: true, text: "Original prompt", recoveryId: "r1" });

    const failureId = h.registry.get(h.session.stateAtom).partialFailures[0]!.id;
    expect(await h.session.retryPartial(failureId)).toBe(true);
    expect(draft).toEqual(EMPTY_BATCH_ASK_DRAFT);
    expect(h.startedTurns).toHaveLength(1);

    // Path 2: User edits restored draft, then clicks Retry -> Retry succeeds and preserves newer edits
    h.setFailStartTurns(1);
    h.actions.batchAsk({
      targets,
      text: "Second prompt",
      replaceKey: "ask:batch-1",
      summary: "Sending to 2",
      formatPartial: (ok, fail) => `${ok} sent, ${fail} failed`,
      onFailed: () => {
        draft = restoreBatchAskDraft(
          draft,
          { text: "Second prompt", scopeSignature: "sig-1" },
          "r2",
        );
      },
      onRecovered: () => {
        draft = clearRecoveredBatchAskDraft(draft, "r2", "Second prompt");
      },
    });
    await vi.advanceTimersByTimeAsync(6_000);
    expect(draft.recoveryId).toBe("r2");
    draft = editBatchAskDraft(draft, "Newer edited prompt", "sig-1");
    expect(draft.recoveryId).toBeUndefined();

    const failureId2 = h.registry.get(h.session.stateAtom).partialFailures[0]!.id;
    expect(await h.session.retryPartial(failureId2)).toBe(true);
    expect(draft).toMatchObject({ open: true, text: "Newer edited prompt" });

    // Path 3: User edits restored draft and submits replacement -> retires stale Retry immediately
    draft = EMPTY_BATCH_ASK_DRAFT;
    h.setFailStartTurns(1);
    h.actions.batchAsk({
      targets,
      text: "Third prompt",
      replaceKey: "ask:batch-1",
      summary: "Sending to 2",
      formatPartial: (ok, fail) => `${ok} sent, ${fail} failed`,
      onFailed: () => {
        draft = restoreBatchAskDraft(
          draft,
          { text: "Third prompt", scopeSignature: "sig-1" },
          "r3",
        );
      },
      onRecovered: () => {
        draft = clearRecoveredBatchAskDraft(draft, "r3", "Third prompt");
      },
    });
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.registry.get(h.session.stateAtom).partialFailures).toHaveLength(1);
    draft = editBatchAskDraft(draft, "Replacement prompt", "sig-1");

    h.actions.batchAsk({
      targets: requestBatchAskTargets([s1]),
      text: draft.text,
      replaceKey: "ask:batch-1",
      summary: "Sending to 1",
      formatPartial: (ok, fail) => `${ok} sent, ${fail} failed`,
    });
    // Stale Retry retired immediately on replacement submit
    expect(h.registry.get(h.session.stateAtom).partialFailures).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.startedTurns.at(-1)!.text).toContain("Replacement prompt");
  });

  it("keeps answered and waiting updates directly visible while batching contiguous plain updates", () => {
    const answered: ForkInboxUpdateEntry = {
      environmentId: ENV,
      threadId: ThreadId.make("t-bot"),
      botId: "bot",
      id: "u-ans",
      text: "The money arrived",
      at: "2026-12-28T11:50:00.000Z",
      talk: { id: "update:u-ans", news: "replied" },
    };
    const plain1: ForkInboxUpdateEntry = {
      environmentId: ENV,
      threadId: ThreadId.make("t-bot"),
      botId: "bot",
      id: "u-1",
      text: "The rig is up",
      at: "2026-12-28T11:45:00.000Z",
    };
    const plain2: ForkInboxUpdateEntry = {
      environmentId: ENV,
      threadId: ThreadId.make("t-bot"),
      botId: "bot",
      id: "u-2",
      text: "The recap is cut",
      at: "2026-12-28T11:40:00.000Z",
    };
    const placed = placeForkInbox({ open: [], updates: [answered, plain1, plain2] }, NOW);
    const stream = forkInboxStream([], placed, {
      byDue: true,
      expandedBatches: new Set(),
    });
    expect(stream.map((line) => line.type)).toEqual(["group", "update", "update-batch-header"]);
    expect(stream[1]!.type === "update" ? stream[1]!.update.id : null).toBe("u-ans");
    expect(stream[2]!.type === "update-batch-header" ? stream[2]!.count : null).toBe(2);
  });
});
