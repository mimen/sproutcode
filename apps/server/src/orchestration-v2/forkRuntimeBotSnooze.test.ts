import { forkInboxItemRequestId } from "@t3tools/contracts/forkInbox";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import { assert, it } from "@effect/vitest";
import { CommandId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { makeMcpTestBaseLayer } from "../../testkit/McpToolkitSupport.ts";
import * as ProjectionReplay from "../../testkit/ProjectionReplay.ts";
import * as Orchestrator from "./Orchestrator.ts";

const modelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-5.4",
} satisfies ModelSelection;

const layerTest = ProjectionReplay.layer.pipe(
  Layer.provideMerge(makeMcpTestBaseLayer({ name: "fork-runtime-bot-snooze" })),
);

it.layer(layerTest)("snoozing a bot's logged ask", (it) => {
  it.effect("keeps the snooze through a rebuild and a re-send, and ends it with the item", () =>
    Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const maintenance = yield* ProjectionReplay.ProjectionReplay;
      const threadId = ThreadId.make("bot-snooze-thread");
      yield* orchestrator.dispatch({
        type: "thread.create",
        createdBy: "user",
        creationSource: "web",
        commandId: CommandId.make("bot-snooze-create"),
        threadId,
        projectId: ProjectId.make("bot-snooze-project"),
        title: "Label manager",
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      });
      yield* orchestrator.dispatch({
        type: "thread.bot.set",
        commandId: CommandId.make("bot-snooze-set"),
        threadId,
        botId: "label-manager",
      });
      const ask = (id: string, question: string) => ({
        id,
        kind: "decide" as const,
        summary: id,
        question,
        context: "A demo came in.",
        options: [
          { label: "Sign", description: "Sign it" },
          { label: "Pass", description: "Pass on it" },
        ],
      });
      const report = (step: string, items: ReadonlyArray<ReturnType<typeof ask>>) =>
        orchestrator.dispatch({
          type: "thread.bot.report",
          commandId: CommandId.make(`bot-snooze-report-${step}`),
          threadId,
          asks: 0,
          status: "Demos to hear",
          due: false,
          items,
        });
      const snooze = (step: string, itemId: string, snoozedUntil: string | null) =>
        orchestrator.dispatch({
          type: "thread.bot.item.snooze",
          commandId: CommandId.make(`bot-snooze-item-${step}`),
          threadId,
          itemId,
          snoozedUntil,
        });
      const state = Effect.gen(function* () {
        const shell = (yield* orchestrator.getThreadShell(threadId))?.botReport;
        const stored = (yield* orchestrator.getThreadProjection(threadId)).thread.botReport;
        return {
          asks: shell?.asks,
          wakes: shell?.snoozes?.map((entry) => entry.until) ?? [],
          queued: (stored?.items ?? []).map((entry) => [entry.id, entry.snoozedUntil ?? null]),
        };
      });

      const wake = DateTime.formatIso(DateTime.add(yield* DateTime.now, { hours: 3 }));
      yield* report("first", [ask("DEMO-1", "Sign Night Drive?"), ask("DEMO-2", "Sign Low Tide?")]);
      const reportedAt = (yield* orchestrator.getThreadShell(threadId))?.botReport?.reportedAt;
      yield* snooze("set", "DEMO-1", wake);
      const snoozed = {
        asks: 2,
        wakes: [wake],
        queued: [
          ["DEMO-1", wake],
          ["DEMO-2", null],
        ],
      };
      assert.deepEqual(yield* state, snoozed);
      // Snoozing is the user's act, not a report: the bot's report time stays put.
      assert.equal(
        (yield* orchestrator.getThreadShell(threadId))?.botReport?.reportedAt,
        reportedAt,
      );

      // A restart reads the same state back from the event log.
      assert.isTrue((yield* maintenance.rebuild).valid);
      assert.deepEqual(yield* state, snoozed);

      // The bot's next run sends its whole queue again, with DEMO-1 asked another way.
      yield* report("resend", [ask("DEMO-1", "Sign Night Drive v2?"), ask("DEMO-2", "Sign it?")]);
      assert.deepEqual(yield* state, snoozed);

      yield* snooze("wake", "DEMO-1", null);
      assert.deepEqual((yield* state).wakes, []);

      yield* snooze("again", "DEMO-1", wake);
      yield* report("dropped", [ask("DEMO-2", "Sign Low Tide?")]);
      assert.deepEqual(yield* state, { asks: 1, wakes: [], queued: [["DEMO-2", null]] });

      // Put off without an end, nothing else would show the user what the bot changed about it.
      const news = orchestrator
        .getThreadProjection(threadId)
        .pipe(Effect.map(({ thread }) => thread.botReport?.items?.[0]));
      yield* snooze("forever", "DEMO-2", INDEFINITE_SNOOZE_UNTIL);
      yield* report("same", [ask("DEMO-2", "Sign Low Tide?")]);
      assert.isUndefined((yield* news)?.snoozeNews);
      yield* report("changed", [ask("DEMO-2", "Sign Low Tide for less?")]);
      yield* report("changed-again", [ask("DEMO-2", "Sign Low Tide for less?")]);
      assert.isTrue((yield* news)?.snoozeNews);
      yield* orchestrator.dispatch({
        type: "fork.inbox.act",
        commandId: CommandId.make("bot-snooze-seen"),
        threadId,
        change: { type: "seen", requestId: forkInboxItemRequestId(threadId, (yield* news)!) },
      });
      assert.deepInclude(yield* news, { snoozedUntil: INDEFINITE_SNOOZE_UNTIL });
      assert.isUndefined((yield* news)?.snoozeNews);

      // Status-only updates preserve existing open items (including snoozes).
      yield* snooze("demo-2", "DEMO-2", wake);
      yield* orchestrator.dispatch({
        type: "thread.bot.report",
        commandId: CommandId.make("bot-snooze-report-status-only"),
        threadId,
        asks: 0,
        status: "Reactive wake handled",
        due: false,
        preserveItems: true,
      });
      assert.deepEqual(yield* state, { asks: 1, wakes: [wake], queued: [["DEMO-2", wake]] });
      assert.equal(
        (yield* orchestrator.getThreadShell(threadId))?.botReport?.status,
        "Reactive wake handled",
      );

      // Wiping open items with items: [] is blocked without clearItems: true.
      const blockedClear = yield* orchestrator
        .dispatch({
          type: "thread.bot.report",
          commandId: CommandId.make("bot-snooze-report-blocked-clear"),
          threadId,
          asks: 0,
          status: "Accidental clear",
          due: false,
          items: [],
        })
        .pipe(Effect.flip);
      assert.match(
        String(blockedClear.cause),
        /Refusing to clear 1 open report item\(s\) \(DEMO-2\)/,
      );
      assert.deepEqual(yield* state, { asks: 1, wakes: [wake], queued: [["DEMO-2", wake]] });

      // Passing clearItems: true clears open items; subsequent empty reports need no flag.
      yield* orchestrator.dispatch({
        type: "thread.bot.report",
        commandId: CommandId.make("bot-snooze-report-explicit-clear"),
        threadId,
        asks: 0,
        status: "Cleared",
        due: false,
        items: [],
        clearItems: true,
      });
      assert.deepEqual(yield* state, { asks: 0, wakes: [], queued: [] });
      yield* report("empty-again", []);
      assert.deepEqual(yield* state, { asks: 0, wakes: [], queued: [] });

      // Deprioritized state persists through projection rebuild and clears on restore or bot detach.
      yield* orchestrator.dispatch({
        type: "thread.bot.deprioritized.set",
        commandId: CommandId.make("bot-deprioritize-on"),
        threadId,
        deprioritized: true,
      });
      assert.equal((yield* orchestrator.getThreadShell(threadId))?.botDeprioritized, true);
      assert.isTrue((yield* maintenance.rebuild).valid);
      assert.equal((yield* orchestrator.getThreadShell(threadId))?.botDeprioritized, true);

      yield* orchestrator.dispatch({
        type: "thread.bot.deprioritized.set",
        commandId: CommandId.make("bot-deprioritize-off"),
        threadId,
        deprioritized: false,
      });
      assert.equal((yield* orchestrator.getThreadShell(threadId))?.botDeprioritized, undefined);

      yield* orchestrator.dispatch({
        type: "thread.bot.deprioritized.set",
        commandId: CommandId.make("bot-deprioritize-again"),
        threadId,
        deprioritized: true,
      });
      yield* orchestrator.dispatch({
        type: "thread.bot.set",
        commandId: CommandId.make("bot-clear-detaches-deprioritized"),
        threadId,
        botId: null,
      });
      assert.equal((yield* orchestrator.getThreadShell(threadId))?.botDeprioritized, undefined);
    }),
  );
});
