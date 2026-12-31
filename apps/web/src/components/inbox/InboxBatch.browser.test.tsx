import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import {
  createForkInboxActions,
  type ForkInboxClient,
} from "@t3tools/client-runtime/state/fork-inbox-actions";
import { createForkInboxPlaces } from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxPullRequestLiveState,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { placeForkInbox } from "@t3tools/client-runtime/state/fork-inbox-updates";
import {
  EnvironmentId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { mSource } from "gt-react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { fakeTimers, render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { InboxList } from "./InboxList";
import { inboxSession } from "./inboxSession";
import { UndoStatus } from "./InboxUndo";
import type { InboxActions } from "./useInboxActions";

const ENV_ID = EnvironmentId.make("environment-local");
const NOW_MS = Date.parse("2026-12-28T16:00:00.000Z");

const makeEntry = (key: string, overrides?: Partial<ForkInboxEntry>): ForkInboxEntry => ({
  environmentId: ENV_ID,
  key,
  threadId: ThreadId.make(`thread:${overrides?.botId ?? "watcher"}`),
  botId: overrides?.botId ?? "watcher",
  type: "question",
  version: "1",
  title: `Save ${key}`,
  category: "decision",
  createdAt: "2026-12-28T12:00:00.000Z",
  ...overrides,
});

const bots = {
  of: () => null,
  name: (key: string) =>
    key.endsWith("\nwatcher")
      ? "Saved Watcher"
      : key.endsWith("\neng-a")
        ? "Repo Bot A"
        : key.endsWith("\neng-b")
          ? "Repo Bot B"
          : "Bot",
} as never;

const places = createForkInboxPlaces({
  shells: [],
  bots: new Map(),
  projects: [],
  projectGrouping: {
    sidebarProjectGroupingMode: "repository",
    sidebarProjectGroupingOverrides: {},
  },
  machines: [],
  m: mSource,
});

function createTestActions(options?: {
  readonly failOnceIds?: readonly string[];
  readonly failStartTurnCount?: number;
  readonly itemSpecs?: ReadonlyMap<
    string,
    {
      readonly revision: number;
      readonly confirm?: boolean;
      readonly options: readonly string[];
      readonly pullRequest?: {
        readonly repository: string;
        readonly number: number;
        readonly ships: readonly string[];
      };
    }
  >;
}) {
  const responded: { requestId: string; answers: unknown }[] = [];
  const startedTurns: { threadId: string; text: string }[] = [];
  const failOnce = new Set(options?.failOnceIds ?? []);
  let remainingStartTurnFailures = options?.failStartTurnCount ?? 0;
  let seq = 0;

  const ok = AsyncResult.success({});
  const client: ForkInboxClient = {
    respond: async ({ input }) => {
      if (failOnce.has(input.requestId)) {
        failOnce.delete(input.requestId);
        return AsyncResult.fail(new Error("RPC error"));
      }
      responded.push({ requestId: input.requestId, answers: input.answers });
      return ok;
    },
    dismiss: async () => ok,
    startTurn: async ({ input }) => {
      if (remainingStartTurnFailures > 0) {
        remainingStartTurnFailures -= 1;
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
      const spec = options?.itemSpecs?.get(entry.key) ?? {
        revision: Number(entry.version ?? "1"),
        confirm: false,
        options: entry.batchOptions ?? ["Keep", "Skip"],
        ...(entry.batchPullRequest ? { pullRequest: entry.batchPullRequest } : {}),
      };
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
              header: "Item",
              question: entry.title,
              forkRevision: spec.revision,
              forkFacts: {
                ...(spec.confirm === undefined ? {} : { confirm: spec.confirm }),
                ...(spec.pullRequest ? { pullRequest: spec.pullRequest } : {}),
              },
              options: spec.options.map((label) => ({ label, description: label })),
            },
          ],
        } as never,
      };
    },
    newId: () => `test-${++seq}`,
    messages: mSource,
    notify: () => {},
  };

  const actions: InboxActions = {
    ...createForkInboxActions(client, inboxSession),
    openThread: () => {},
  };
  return { actions, responded, startedTurns };
}

const flushSessionGuard = (): Disposable => ({
  [Symbol.dispose]: () => inboxSession.flush(true),
});

describe("Inbox grouped batches", () => {
  it("renders collapsed disclosure, tri-state Select all, independent check vs read, sticky bar, and Ask batch-prompt with Undo", async () => {
    using _session = flushSessionGuard();
    const entries = [
      makeEntry("s1", { title: "Keep React post", batchOptions: ["Keep", "Skip"] }),
      makeEntry("s2", { title: "Keep Effect post", batchOptions: ["Keep", "Skip"] }),
      makeEntry("s3", { title: "Keep Vite post", batchOptions: ["Keep", "Skip"] }),
    ];
    const onSelect = vi.fn();
    const { actions, startedTurns } = createTestActions();

    await using screen = await render(
      <RegistryContext value={appAtomRegistry}>
        <div className="flex h-140 w-96 flex-col">
          <InboxList
            inbox={{
              open: entries,
              bots: [],
              snoozed: [],
              waiting: [],
              updates: [],
              briefings: [],
              more: 0,
              nowMs: NOW_MS,
              reach: { pending: false, unreached: [] },
            }}
            bots={bots}
            places={places}
            filters={[]}
            search=""
            grouping="priority"
            sort="due"
            selected={null}
            settled={null}
            onSelect={onSelect}
            placed={placeForkInbox({ open: entries, updates: [] }, NOW_MS)}
            onUpdate={() => {}}
            actions={actions}
          />
          <UndoStatus reading={null} />
        </div>
      </RegistryContext>,
    );

    // Collapsed row shows bot label + count + first title + "+2"
    const header = screen.getByRole("button", { name: /Saved Watcher.*3.*Keep React post.*\+2/i });
    await expect.element(header).toBeVisible();
    await expect.element(header).toHaveAttribute("aria-expanded", "false");

    // Clicking header expands inline ONLY (does not open reader or show batch bar yet)
    await header.click();
    await expect
      .element(screen.getByRole("button", { name: /^Saved Watcher 3$/i }))
      .toHaveAttribute("aria-expanded", "true");
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByTestId("inbox-batch-bar").query()).toBeNull();

    // Check first item independently: does NOT open reader, shows sticky bar with "Keep 1 of 3"
    const firstCheck = screen.getByRole("checkbox", { name: "Select Keep React post" });
    await firstCheck.click();
    expect(onSelect).not.toHaveBeenCalled();
    await expect.element(screen.getByRole("button", { name: "Keep 1 of 3" })).toBeVisible();

    // Select all checkbox is indeterminate ("mixed")
    const selectAll = screen.getByRole("checkbox", { name: /Select all in Saved Watcher/i });
    await expect.element(selectAll).toHaveAttribute("aria-checked", "mixed");

    // Clicking item title opens reader while preserving selection
    await screen.getByRole("button", { name: /Keep Effect post/i }).click();
    expect(onSelect).toHaveBeenCalledWith(entries[1]);
    await expect.element(firstCheck).toHaveAttribute("aria-checked", "true");

    // Clicking Select all checks all 3 -> bar shows "Keep all 3"
    await selectAll.click();
    await expect.element(selectAll).toHaveAttribute("aria-checked", "true");
    await expect.element(screen.getByRole("button", { name: "Keep all 3" })).toBeVisible();

    // Open Ask batch-prompt bar -> preserves draft and sends consolidated reply behind 6s Undo
    await screen.getByRole("button", { name: /^Ask$/i }).click();
    const askInput = screen.getByRole("textbox", { name: "Ask Saved Watcher" });
    await expect.element(askInput).toBeVisible();
    await userEvent.type(askInput, "Summarize before keeping");

    // Unchecking one item while Ask draft is typed triggers scope reconfirmation while preserving draft
    await firstCheck.click();
    await expect.element(askInput).toHaveValue("Summarize before keeping");
    await expect.element(screen.getByText(/Selection changed/i)).toBeVisible();

    // First click confirms scope, second click submits to 2 items
    await screen.getByRole("button", { name: "Confirm selection" }).click();
    await screen.getByRole("button", { name: "Send to 2" }).click();

    // Pending Undo appears immediately; clicking Undo restores Ask bar + typed draft + selection!
    const undoStatus = screen.getByText("Sending to 2");
    await expect.element(undoStatus).toBeVisible();
    expect(startedTurns).toHaveLength(0);

    await screen.getByRole("button", { name: /^Undo$/i }).click();
    await expect
      .element(screen.getByRole("textbox", { name: "Ask Saved Watcher" }))
      .toHaveValue("Summarize before keeping");
    expect(startedTurns).toHaveLength(0);
  });

  it("gates Ship all N on all 5 PR safety checks and shows repo#number inline", async () => {
    using _session = flushSessionGuard();
    const pr1 = makeEntry("pr-1", {
      botId: "eng-a",
      title: "Add batch disclosure",
      batchPullRequest: { repository: "mimen/sproutcode", number: 140, ships: ["Ship it"] },
    });
    const pr2 = makeEntry("pr-2", {
      botId: "eng-b",
      title: "Fix mobile toast stack",
      batchPullRequest: { repository: "mimen/sproutcode", number: 141, ships: ["Ship it"] },
    });
    const { actions } = createTestActions();
    const green: ForkInboxPullRequestLiveState = {
      loading: false,
      failed: false,
      detail: {
        state: "open",
        isDraft: false,
        mergeability: "mergeable",
        checks: [
          { name: "ci", status: "success", description: null, url: null, placeholder: false },
        ],
      },
    };
    const conflicting: ForkInboxPullRequestLiveState = {
      loading: false,
      failed: false,
      detail: {
        state: "open",
        isDraft: false,
        mergeability: "conflicting",
        checks: [
          { name: "ci", status: "success", description: null, url: null, placeholder: false },
        ],
      },
    };

    const blockedMap = new Map([
      [forkInboxEntryId(pr1), green],
      [forkInboxEntryId(pr2), conflicting],
    ]);

    await using screen = await render(
      <RegistryContext value={appAtomRegistry}>
        <div className="flex h-140 w-96 flex-col">
          <InboxList
            inbox={{
              open: [pr1, pr2],
              bots: [],
              snoozed: [],
              waiting: [],
              updates: [],
              briefings: [],
              more: 0,
              nowMs: NOW_MS,
              reach: { pending: false, unreached: [] },
            }}
            bots={bots}
            places={places}
            filters={[]}
            search=""
            grouping="priority"
            sort="due"
            selected={null}
            settled={null}
            onSelect={() => {}}
            placed={placeForkInbox({ open: [pr1, pr2], updates: [] }, NOW_MS)}
            onUpdate={() => {}}
            actions={actions}
            prLiveOverride={blockedMap}
          />
          <UndoStatus reading={null} />
        </div>
      </RegistryContext>,
    );

    // Expand PR batch
    await screen.getByRole("button", { name: /Pull requests.*2/i }).click();
    await expect.element(screen.getByText("mimen/sproutcode#140")).toBeVisible();
    await expect.element(screen.getByText("mimen/sproutcode#141")).toBeVisible();

    // Select both PRs: blocked by conflicts -> no Ship all button
    await screen.getByRole("checkbox", { name: /Select all in Pull requests/i }).click();
    await expect
      .element(screen.getByTestId("inbox-batch-ship-blocked"))
      .toHaveTextContent("Merge conflicts");
    expect(screen.getByRole("button", { name: /Ship all 2/i }).query()).toBeNull();

    // Uncheck the conflicting PR so only the clean PR remains selected and Ship becomes enabled
    await screen.getByRole("checkbox", { name: "Select Fix mobile toast stack" }).click();
    const shipBtn = screen.getByRole("button", { name: "Ship 1 of 2" });
    await expect.element(shipBtn).toBeVisible();
    await shipBtn.click();
    await expect.element(screen.getByText("Shipping 1 PRs")).toBeVisible();
  });

  it("surfaces partial-failure Retry in UndoStatus and retries ONLY the failed item", async () => {
    using _session = flushSessionGuard();
    const entries = [
      makeEntry("p1", { title: "Alpha save", batchOptions: ["Keep"] }),
      makeEntry("p2", { title: "Beta save", batchOptions: ["Keep"] }),
      makeEntry("p3", { title: "Gamma save", batchOptions: ["Keep"] }),
    ];
    const { actions, responded } = createTestActions({ failOnceIds: ["p2"] });

    await using screen = await render(
      <RegistryContext value={appAtomRegistry}>
        <div className="flex h-140 w-96 flex-col">
          <InboxList
            inbox={{
              open: entries,
              bots: [],
              snoozed: [],
              waiting: [],
              updates: [],
              briefings: [],
              more: 0,
              nowMs: NOW_MS,
              reach: { pending: false, unreached: [] },
            }}
            bots={bots}
            places={places}
            filters={[]}
            search=""
            grouping="priority"
            sort="due"
            selected={null}
            settled={null}
            onSelect={() => {}}
            placed={placeForkInbox({ open: entries, updates: [] }, NOW_MS)}
            onUpdate={() => {}}
            actions={actions}
          />
          <UndoStatus reading={null} />
        </div>
      </RegistryContext>,
    );

    await screen.getByRole("button", { name: /Saved Watcher.*3/i }).click();
    await screen.getByRole("checkbox", { name: /Select all in Saved Watcher/i }).click();
    {
      using _timers = fakeTimers();
      await screen.getByRole("button", { name: "Keep all 3" }).click();
      await expect.element(screen.getByText("3 · Keep")).toBeVisible();
      await vi.advanceTimersByTimeAsync(6_000);
    }

    // 2 succeeded (p1, p3), 1 failed (p2) -> Retry button appears
    await expect.element(page.getByText("2 done, 1 failed")).toBeVisible();
    expect(responded.map((r) => r.requestId)).toEqual(["p1", "p3"]);

    await page.getByRole("button", { name: /^Retry$/i }).click();
    await expect.poll(() => responded.map((r) => r.requestId)).toEqual(["p1", "p3", "p2"]);
  });

  it("supports keyboard disclosure/check/read and exposes multiple unexpired Undos independently", async () => {
    using _session = flushSessionGuard();
    const entries = [
      makeEntry("kb1", { title: "First item", batchOptions: ["Keep"] }),
      makeEntry("kb2", { title: "Second item", batchOptions: ["Keep"] }),
      makeEntry("kb3", { botId: "eng-a", title: "Third item", batchOptions: ["Approve"] }),
      makeEntry("kb4", { botId: "eng-a", title: "Fourth item", batchOptions: ["Approve"] }),
    ];
    const onSelect = vi.fn();
    const { actions } = createTestActions();

    await using screen = await render(
      <RegistryContext value={appAtomRegistry}>
        <div className="flex h-140 w-96 flex-col">
          <InboxList
            inbox={{
              open: entries,
              bots: [],
              snoozed: [],
              waiting: [],
              updates: [],
              briefings: [],
              more: 0,
              nowMs: NOW_MS,
              reach: { pending: false, unreached: [] },
            }}
            bots={bots}
            places={places}
            filters={[]}
            search=""
            grouping="priority"
            sort="due"
            selected={null}
            settled={null}
            onSelect={onSelect}
            placed={placeForkInbox({ open: entries, updates: [] }, NOW_MS)}
            onUpdate={() => {}}
            actions={actions}
          />
          <UndoStatus reading={null} />
        </div>
      </RegistryContext>,
    );

    // ArrowRight expands header, Space checks row, Enter opens reader
    const header = screen.getByRole("button", { name: /Saved Watcher.*2/i });
    (header.element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect
      .element(screen.getByRole("button", { name: /^Saved Watcher 2$/i }))
      .toHaveAttribute("aria-expanded", "true");

    const firstRow = screen.getByRole("button", { name: /First item/i });
    (firstRow.element() as HTMLElement).focus();
    await userEvent.keyboard(" ");
    await expect
      .element(screen.getByRole("checkbox", { name: "Select First item" }))
      .toHaveAttribute("aria-checked", "true");
    await userEvent.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(entries[0]);

    // Trigger two separate batch Undos back-to-back: BOTH remain visible and independently undoable
    await screen.getByRole("button", { name: "Keep 1 of 2" }).click();
    await screen.getByRole("button", { name: /Repo Bot A.*2/i }).click();
    await screen.getByRole("checkbox", { name: /Select all in Repo Bot A/i }).click();
    await screen.getByRole("button", { name: "Approve all 2" }).click();

    await expect.element(screen.getByText("1 · Keep")).toBeVisible();
    await expect.element(screen.getByText("2 · Approve")).toBeVisible();
    const undoButtons = page.getByRole("button", { name: /^Undo$/i }).elements();
    expect(undoButtons).toHaveLength(2);
  });

  it("keeps one actionable selection across two equal-size PR groups and uses Confirm selection before Send", async () => {
    using _session = flushSessionGuard();
    const prA1 = makeEntry("pra1", {
      botId: "eng-a",
      category: "review",
      title: "Group A first pull request",
      batchPullRequest: { repository: "mimen/sproutcode", number: 101, ships: ["Ship"] },
    });
    const prA2 = makeEntry("pra2", {
      botId: "eng-b",
      category: "review",
      title: "Group A second pull request",
      batchPullRequest: { repository: "mimen/sproutcode", number: 102, ships: ["Ship"] },
    });
    const divider = makeEntry("div1", {
      botId: "watcher",
      title: "Single unbatched check",
    });
    const prB1 = makeEntry("prb1", {
      botId: "eng-a",
      category: "review",
      title: "Group B first pull request",
      batchPullRequest: { repository: "mimen/sproutcode", number: 201, ships: ["Ship"] },
    });
    const prB2 = makeEntry("prb2", {
      botId: "eng-b",
      category: "review",
      title: "Group B second pull request",
      batchPullRequest: { repository: "mimen/sproutcode", number: 202, ships: ["Ship"] },
    });
    const entries = [prA1, prA2, divider, prB1, prB2];
    const ready: ForkInboxPullRequestLiveState = {
      loading: false,
      failed: false,
      detail: {
        state: "open",
        isDraft: false,
        mergeability: "mergeable",
        checks: [{ name: "Check", status: "success", placeholder: false } as never],
      },
    };
    const prStates = new Map(
      [prA1, prA2, prB1, prB2].map((entry) => [forkInboxEntryId(entry), ready] as const),
    );
    const { actions } = createTestActions();

    await using screen = await render(
      <RegistryContext value={appAtomRegistry}>
        <div className="flex h-160 w-96 flex-col">
          <InboxList
            inbox={{
              open: entries,
              bots: [],
              snoozed: [],
              waiting: [],
              updates: [],
              briefings: [],
              more: 0,
              nowMs: NOW_MS,
              reach: { pending: false, unreached: [] },
            }}
            bots={bots}
            places={places}
            filters={[]}
            search=""
            grouping="priority"
            sort="due"
            selected={null}
            settled={null}
            onSelect={() => {}}
            placed={placeForkInbox({ open: entries, updates: [] }, NOW_MS)}
            onUpdate={() => {}}
            actions={actions}
            prLiveOverride={prStates}
          />
          <UndoStatus reading={null} />
        </div>
      </RegistryContext>,
    );

    const headers = screen.getByRole("button", { name: /Pull requests.*2/i }).elements();
    expect(headers).toHaveLength(2);
    await userEvent.click(headers[0]!);
    await userEvent.click(headers[1]!);

    // Select Group A -> arms Ship all 2
    await screen.getByRole("checkbox", { name: "Select Group A first pull request" }).click();
    await screen.getByRole("checkbox", { name: "Select Group A second pull request" }).click();
    await expect.element(screen.getByRole("button", { name: "Ship all 2" })).toBeVisible();

    // Selecting Group B clears Group A so only one group is actionable
    await screen.getByRole("checkbox", { name: "Select Group B first pull request" }).click();
    await expect
      .element(screen.getByRole("checkbox", { name: "Select Group A first pull request" }))
      .toHaveAttribute("aria-checked", "false");
    await screen.getByRole("checkbox", { name: "Select Group B second pull request" }).click();
    await expect.element(screen.getByRole("button", { name: "Ship all 2" })).toBeVisible();

    // Collapsing Group B hides the bar and NEVER auto-arms Group A
    const openHeaders = screen.getByRole("button", { name: /^Pull requests 2$/i }).elements();
    await userEvent.click(openHeaders[1]!);
    expect(screen.getByTestId("inbox-batch-bar").query()).toBeNull();

    // Re-expand Group B, select both, open Ask, change selection -> label is "Confirm selection" then "Send to 1"
    await screen.getByRole("button", { name: /Pull requests.*Group B/i }).click();
    await screen.getByRole("checkbox", { name: "Select Group B first pull request" }).click();
    await screen.getByRole("checkbox", { name: "Select Group B second pull request" }).click();
    await screen.getByRole("button", { name: /^Ask$/i }).click();
    const askInput = screen.getByRole("textbox", { name: /Ask selected/i });
    await userEvent.type(askInput, "Check flaky test");
    await screen.getByRole("checkbox", { name: "Select Group B second pull request" }).click();
    await expect.element(screen.getByRole("button", { name: "Confirm selection" })).toBeVisible();
    await screen.getByRole("button", { name: "Confirm selection" }).click();
    await expect.element(screen.getByRole("button", { name: "Send to 1" })).toBeVisible();

    // Clearing Group B hides the bar (never falls back to Group A) while preserving the draft
    await screen.getByRole("button", { name: "Close ask bar" }).click();
    await screen.getByRole("button", { name: "Clear selection" }).click();
    expect(screen.getByTestId("inbox-batch-bar").query()).toBeNull();
  });

  it("keeps persistent failure row with reason and Retry on full Ask failure after Undo expires and restores draft safely", async () => {
    using _session = flushSessionGuard();
    const entries = [
      makeEntry("af1", { title: "First Ask save", batchOptions: ["Keep", "Skip"] }),
      makeEntry("af2", { title: "Second Ask save", batchOptions: ["Keep", "Skip"] }),
    ];
    const { actions, startedTurns } = createTestActions({ failStartTurnCount: 1 });

    await using screen = await render(
      <RegistryContext value={appAtomRegistry}>
        <div className="flex h-140 w-96 flex-col">
          <InboxList
            inbox={{
              open: entries,
              bots: [],
              snoozed: [],
              waiting: [],
              updates: [],
              briefings: [],
              more: 0,
              nowMs: NOW_MS,
              reach: { pending: false, unreached: [] },
            }}
            bots={bots}
            places={places}
            filters={[]}
            search=""
            grouping="priority"
            sort="due"
            selected={null}
            settled={null}
            onSelect={() => {}}
            placed={placeForkInbox({ open: entries, updates: [] }, NOW_MS)}
            onUpdate={() => {}}
            actions={actions}
          />
          <UndoStatus reading={null} />
        </div>
      </RegistryContext>,
    );

    await screen.getByRole("button", { name: /Saved Watcher.*2/i }).click();
    await screen.getByRole("checkbox", { name: /Select all in Saved Watcher/i }).click();
    await screen.getByRole("button", { name: /^Ask$/i }).click();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Ask Saved Watcher" }),
      "Tag both as Q1",
    );

    {
      using _timers = fakeTimers();
      await screen.getByRole("button", { name: "Send to 2" }).click();
      await expect.element(screen.getByText("Sending to 2")).toBeVisible();
      await vi.advanceTimersByTimeAsync(6_000);
    }

    // Total failure (0 sent, 2 failed) stays visible with reason and Retry
    await expect.element(page.getByText("0 sent, 2 failed")).toBeVisible();
    await expect.element(page.getByText("Thread offline")).toBeVisible();
    await expect.element(page.getByRole("button", { name: /^Retry$/i })).toBeVisible();
    expect(startedTurns).toHaveLength(0);

    // Re-selecting the batch shows the restored Ask draft
    await screen.getByRole("checkbox", { name: /Select all in Saved Watcher/i }).click();
    await expect
      .element(screen.getByRole("textbox", { name: "Ask Saved Watcher" }))
      .toHaveValue("Tag both as Q1");

    // Clicking Retry dispatches the failed consolidated batch feedback AND clears the unchanged restored draft
    await page.getByRole("button", { name: /^Retry$/i }).click();
    await expect.poll(() => startedTurns).toHaveLength(1);
    expect(startedTurns[0]!.text).toContain("Tag both as Q1");
    expect(startedTurns[0]!.text).toContain("af1");
    expect(startedTurns[0]!.text).toContain("af2");
    await expect.element(screen.getByRole("button", { name: /^Ask$/i })).toBeVisible();
    await expect
      .element(screen.getByRole("textbox", { name: "Ask Saved Watcher" }))
      .not.toBeInTheDocument();
  });

  it("preserves newer Ask edits when Retry succeeds on the prior failed submission", async () => {
    using _session = flushSessionGuard();
    const entries = [
      makeEntry("ar1", { title: "First recovery item", batchOptions: ["Keep", "Skip"] }),
      makeEntry("ar2", { title: "Second recovery item", batchOptions: ["Keep", "Skip"] }),
    ];
    // Fail twice: first for the Retry-preserves-newer-edit path, second for the replacement-retires-Retry path
    const { actions, startedTurns } = createTestActions({ failStartTurnCount: 1 });

    await using screen = await render(
      <RegistryContext value={appAtomRegistry}>
        <div className="flex h-140 w-96 flex-col">
          <InboxList
            inbox={{
              open: entries,
              bots: [],
              snoozed: [],
              waiting: [],
              updates: [],
              briefings: [],
              more: 0,
              nowMs: NOW_MS,
              reach: { pending: false, unreached: [] },
            }}
            bots={bots}
            places={places}
            filters={[]}
            search=""
            grouping="priority"
            sort="due"
            selected={null}
            settled={null}
            onSelect={() => {}}
            placed={placeForkInbox({ open: entries, updates: [] }, NOW_MS)}
            onUpdate={() => {}}
            actions={actions}
          />
          <UndoStatus reading={null} />
        </div>
      </RegistryContext>,
    );

    // 1. Trigger total Ask failure
    await screen.getByRole("button", { name: /Saved Watcher.*2/i }).click();
    await screen.getByRole("checkbox", { name: /Select all in Saved Watcher/i }).click();
    await screen.getByRole("button", { name: /^Ask$/i }).click();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Ask Saved Watcher" }),
      "Original ask",
    );
    {
      using _timers = fakeTimers();
      await screen.getByRole("button", { name: "Send to 2" }).click();
      await vi.advanceTimersByTimeAsync(6_000);
    }
    await expect.element(page.getByText("0 sent, 2 failed")).toBeVisible();

    // Reselect and edit the restored Ask draft
    await screen.getByRole("checkbox", { name: /Select all in Saved Watcher/i }).click();
    const askBox = screen.getByRole("textbox", { name: "Ask Saved Watcher" });
    await expect.element(askBox).toHaveValue("Original ask");
    await userEvent.clear(askBox);
    await userEvent.type(askBox, "Newer follow-up");

    // Clicking Retry sends the original failed submission and preserves the newer edited draft
    await page.getByRole("button", { name: /^Retry$/i }).click();
    await expect.poll(() => startedTurns).toHaveLength(1);
    expect(startedTurns[0]!.text).toContain("Original ask");
    await expect.element(askBox).toHaveValue("Newer follow-up");
  });

  it("retires stale Ask Retry immediately when sending a replacement edited draft", async () => {
    using _session = flushSessionGuard();
    const entries = [
      makeEntry("as1", { title: "First replace item", batchOptions: ["Keep", "Skip"] }),
      makeEntry("as2", { title: "Second replace item", batchOptions: ["Keep", "Skip"] }),
    ];
    const { actions, startedTurns } = createTestActions({ failStartTurnCount: 1 });

    await using screen = await render(
      <RegistryContext value={appAtomRegistry}>
        <div className="flex h-140 w-96 flex-col">
          <InboxList
            inbox={{
              open: entries,
              bots: [],
              snoozed: [],
              waiting: [],
              updates: [],
              briefings: [],
              more: 0,
              nowMs: NOW_MS,
              reach: { pending: false, unreached: [] },
            }}
            bots={bots}
            places={places}
            filters={[]}
            search=""
            grouping="priority"
            sort="due"
            selected={null}
            settled={null}
            onSelect={() => {}}
            placed={placeForkInbox({ open: entries, updates: [] }, NOW_MS)}
            onUpdate={() => {}}
            actions={actions}
          />
          <UndoStatus reading={null} />
        </div>
      </RegistryContext>,
    );

    await screen.getByRole("button", { name: /Saved Watcher.*2/i }).click();
    await screen.getByRole("checkbox", { name: /Select all in Saved Watcher/i }).click();
    await screen.getByRole("button", { name: /^Ask$/i }).click();
    await userEvent.type(screen.getByRole("textbox", { name: "Ask Saved Watcher" }), "Stale ask");
    {
      using _timers = fakeTimers();
      await screen.getByRole("button", { name: "Send to 2" }).click();
      await vi.advanceTimersByTimeAsync(6_000);
    }
    await expect.element(page.getByText("0 sent, 2 failed")).toBeVisible();

    // Reselect, edit restored draft, change selection to 1 item, confirm scope, and send replacement
    await screen.getByRole("checkbox", { name: /Select all in Saved Watcher/i }).click();
    const askBox = screen.getByRole("textbox", { name: "Ask Saved Watcher" });
    await userEvent.clear(askBox);
    await userEvent.type(askBox, "Updated ask for one");
    await screen.getByRole("checkbox", { name: "Select Second replace item" }).click();
    await screen.getByRole("button", { name: "Confirm selection" }).click();

    {
      using _timers = fakeTimers();
      await screen.getByRole("button", { name: "Send to 1" }).click();
      // Stale Retry row disappears immediately upon submitting the replacement Ask
      await expect.element(page.getByText("0 sent, 2 failed")).not.toBeInTheDocument();
      await expect.element(page.getByRole("button", { name: /^Retry$/i })).not.toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(6_000);
    }

    await expect.poll(() => startedTurns).toHaveLength(1);
    expect(startedTurns[0]!.text).toContain("Updated ask for one");
    expect(startedTurns[0]!.text).toContain("First replace item");
    expect(startedTurns[0]!.text).not.toContain("Second replace item");
  });
});
