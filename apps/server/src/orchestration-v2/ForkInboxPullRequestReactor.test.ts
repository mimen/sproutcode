import { assert, it } from "@effect/vitest";
import { CommandId, ProjectId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxAct } from "@t3tools/contracts/forkInbox";
import { forkLandingOutcome } from "@t3tools/contracts/forkInboxPullRequest";
import type { OrchestrationProjectShell } from "@t3tools/contracts/orchestrationProject";
import type {
  OrchestrationV2ServerCommand,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import {
  PullRequestOperationError,
  type PullRequestDetail,
  type PullRequestSummary,
} from "@t3tools/contracts/pullRequest";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { changedPrints, patchPrints } from "./ForkInboxPrint.ts";
import { pullRequestServiceTestLayer } from "../../testkit/PullRequestFixtures.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { inboxReplyLabel } from "./ForkInbox.ts";
import { LandingHeadChecked } from "./ForkInboxLanding.ts";
import { checksLanding } from "./ForkInboxLandingCheck.ts";
import * as ForkInboxPullRequestReactor from "./ForkInboxPullRequestReactor.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const ASKED = "2026-12-03T10:00:00.000Z";
const AFTER = "2026-12-03T11:00:00.000Z";
const bot = ThreadId.make("engineer");
const app: OrchestrationProjectShell = {
  id: ProjectId.make("app"),
  title: "app",
  workspaceRoot: "/home/user/app",
  repositoryIdentity: {
    canonicalKey: "github.com/acme/app",
    locator: {
      source: "git-remote",
      remoteName: "origin",
      remoteUrl: "https://github.com/acme/app.git",
    },
    provider: SourceControlProviderKind.make("github"),
    owner: "acme",
    name: "app",
  },
  defaultModelSelection: null,
  scripts: [],
  createdAt: ASKED,
  updatedAt: ASKED,
};
const merged = (number: number, mergedAt: string): PullRequestSummary => ({
  provider: SourceControlProviderKind.make("github"),
  projectId: app.id,
  repository: "acme/app",
  number,
  title: "Remind approvers",
  url: `https://github.com/acme/app/pull/${number}`,
  state: "merged",
  headBranch: "feat/reminder",
  baseBranch: "main",
  updatedAt: mergedAt,
  mergedAt,
  headSha: "0d4b0f79e2ce58761c0da328051489be04fa6254",
});

const summaries = new Map<number, PullRequestSummary>([
  [1, merged(1, AFTER)],
  [2, { ...merged(2, AFTER), state: "open", mergedAt: null }],
  [4, merged(4, AFTER)],
]);
const HEAD = "0d4b0f79e2ce58761c0da328051489be04fa6254";
const PATCH = `diff --git a/pay.ts b/pay.ts
index 1a2b..3c4d 100644
--- a/pay.ts
+++ b/pay.ts
@@ -1,3 +1,3 @@
 const a = 1;
---- sql comment
+  charge(1);
diff --git a/new.ts b/new.ts
new file mode 100644
--- /dev/null
+++ b/new.ts
@@ -0,0 +1 @@
+export {};`;

const answers: Array<Extract<OrchestrationV2ServerCommand, { type: "runtime-request.respond" }>> =
  [];
const landed: Array<ForkInboxAct["change"]> = [];
const layerOrchestrator = Layer.effect(
  Orchestrator.OrchestratorV2,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    return {
      streamDomainEvents: Stream.never,
      dispatch: (command: OrchestrationV2ServerCommand) =>
        Effect.gen(function* () {
          if (command.type === "fork.inbox.act") landed.push(command.change);
          if (command.type !== "runtime-request.respond") return { sequence: 1 };
          answers.push(command);
          yield* sql`UPDATE orchestration_v2_projection_runtime_requests SET status = 'resolved'
            WHERE runtime_request_id = ${command.requestId}`;
          return { sequence: 1 };
        }).pipe(Effect.orDie),
    } as unknown as Orchestrator.OrchestratorV2["Service"];
  }),
);

const readFake = (number: number): Effect.Effect<PullRequestSummary, PullRequestOperationError> => {
  const found = summaries.get(number);
  return found
    ? Effect.succeed(found)
    : Effect.fail(new PullRequestOperationError({ operation: "summary", detail: "Not found." }));
};

const layerHost = Layer.mergeAll(
  Layer.succeed(ProjectService.ProjectService, {
    listShells: () => Effect.succeed([app]),
  } as unknown as ProjectService.ProjectService["Service"]),
  pullRequestServiceTestLayer({
    withSharedProjectReads: (effect) => effect,
    // GitHub's summary has no head, only its detail does; polls must bypass stale cache (G1).
    summary: ({ number }, options) =>
      options?.bypassCache === true
        ? readFake(number).pipe(Effect.map(({ headSha: _head, ...summary }) => summary))
        : Effect.fail(
            new PullRequestOperationError({ operation: "summary", detail: "Stale cache read." }),
          ),
    detail: ({ number }) => readFake(number).pipe(Effect.map((pr) => pr as PullRequestDetail)),
    diff: () => Effect.succeed({ patch: PATCH, truncated: false, nextCursor: null }),
    invalidate: () => Effect.void,
  }),
);
const layer = ForkInboxPullRequestReactor.layer.pipe(
  Layer.provide(layerOrchestrator),
  Layer.provide(layerHost),
  Layer.provideMerge(SqlitePersistence.layerMemory),
);

it.effect("a pull request that ended closes the request about it once, and no other", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const { settleEnded } = yield* ForkInboxPullRequestReactor.ForkInboxPullRequestReactor;
    yield* sql`
      INSERT INTO orchestration_v2_projection_threads (
        thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
        created_at, updated_at, archived_at, deleted_at, payload_json
      ) VALUES (${bot}, 'app', 'Engineer', 'codex', 'full-access', 'default', ${ASKED}, ${ASKED},
        NULL, NULL, ${JSON.stringify({
          botId: "engineer",
          botReport: { asks: 0, status: "", due: false, reportedAt: ASKED },
        })})`;
    const ask = (id: string, question: Partial<OrchestrationV2UserInputQuestion>) =>
      Effect.all([
        sql`INSERT INTO orchestration_v2_projection_runtime_requests (
            runtime_request_id, thread_id, node_id, kind, status, created_at, payload_json
          ) VALUES (${id}, ${bot}, ${`node:${id}`}, 'user_input', 'pending', ${ASKED}, '{}')`,
        sql`INSERT INTO orchestration_v2_projection_turn_items (
            turn_item_id, thread_id, node_id, ordinal, type, status, updated_at, payload_json
          ) VALUES (${`item:${id}`}, ${bot}, ${`node:${id}`}, 1, 'user_input_request', 'waiting',
            ${ASKED}, ${JSON.stringify({
              type: "user_input_request",
              requestId: id,
              questions: [
                {
                  id: "decision-2",
                  header: "PR",
                  question: "Merge the PR?",
                  options: [],
                  forkRevision: 2,
                  ...question,
                },
              ],
            })})`,
      ]);
    const named = (number: number) => ({
      forkFacts: { pullRequest: { repository: "acme/app", number } },
    });
    yield* ask("fork:inbox:named:0", named(1));
    yield* ask("fork:inbox:open:0", named(2));
    yield* ask("fork:inbox:unreadable:0", named(99));
    // A link is only a link. The question about it is still the user's to answer.
    yield* ask("fork:inbox:linked:0", {
      forkContext: "Revert https://github.com/acme/app/pull/4?",
    });
    // Approved, so closed. One merged as it was, one rebased, one with other code, one waits.
    const approve = (id: string, number: number, landing: object) =>
      Effect.gen(function* () {
        yield* ask(id, named(number));
        yield* sql`UPDATE orchestration_v2_projection_runtime_requests SET status = 'resolved'
          WHERE runtime_request_id = ${id}`;
        yield* sql`UPDATE orchestration_v2_projection_turn_items
          SET status = 'completed', payload_json = json_set(payload_json,
            '$.completedAt', ${ASKED}, '$.forkLanding', json(${JSON.stringify({ number, ...landing })}))
          WHERE turn_item_id = ${`item:${id}`}`;
      });
    const prints = patchPrints(PATCH);
    yield* approve("fork:inbox:same:0", 1, { headSha: HEAD });
    yield* approve("fork:inbox:rebased:0", 1, { headSha: "a".repeat(40), prints });
    yield* approve("fork:inbox:changed:0", 1, {
      headSha: "b".repeat(40),
      prints: { ...prints, "pay.ts": "other", "gone.ts": "x" },
    });
    yield* approve("fork:inbox:unprinted:0", 1, { headSha: "c".repeat(40) });
    yield* approve("fork:inbox:waits:0", 2, { headSha: HEAD });
    yield* TestClock.setTime(Date.parse(AFTER));

    yield* settleEnded;
    yield* settleEnded;

    const ended = (requestId: string, question: string, number: number) => ({
      requestId,
      said: {
        [question]: `Merged #${number}. It is done, so do not merge it or ask about it again. Carry on with what waited on it.`,
      },
      by: "system" as const,
    });
    assert.sameDeepMembers(
      answers.map(({ requestId, answers: said, createdBy: by }) => ({
        requestId: String(requestId),
        said,
        by,
      })),
      [ended("fork:inbox:named:0", "decision-2", 1)],
    );
    const landing = (id: string, changedFiles?: string[]) => ({
      type: "landed" as const,
      requestId: RuntimeRequestId.make(`fork:inbox:${id}:0`),
      endedAs: "merged" as const,
      landedSha: HEAD,
      ...(changedFiles ? { changedFiles } : {}),
    });
    assert.sameDeepMembers(landed, [
      landing("same", []),
      landing("rebased", []),
      landing("changed", ["gone.ts", "pay.ts"]),
      landing("unprinted"),
    ]);
  }).pipe(Effect.provide(layer)),
);

it.effect("an approval carries the version the host has at that moment", () => {
  let receipt = false;
  const answer = (number: number, picked = "Ship it", host?: string) =>
    LandingHeadChecked.pipe(
      checksLanding({
        type: "runtime-request.respond",
        commandId: CommandId.make("answer"),
        threadId: bot,
        requestId: RuntimeRequestId.make("fork:inbox:named:0"),
        answers: { "decision-1": picked },
      }),
      Effect.provideService(ThreadManagementService.ThreadManagementService, {
        hasReceipt: () => Effect.succeed(receipt),
        getTurnItem: () =>
          Effect.succeed({
            item: {
              type: "user_input_request",
              questions: [
                {
                  id: "decision-1",
                  options: [{ label: "Ship it" }, { label: "Ship with changes" }],
                  forkFacts: {
                    pullRequest: {
                      repository: "acme/app",
                      number,
                      ships: ["Ship it"],
                      ...(host ? { host } : {}),
                    },
                  },
                },
              ],
            },
          }),
      } as unknown as ThreadManagementService.ThreadManagementService["Service"]),
      Effect.catchTags({ OrchestratorDispatchError: ({ cause }) => Effect.succeed(cause) }),
    );
  return Effect.gen(function* () {
    assert.deepEqual(yield* answer(2), { headSha: HEAD, prints: patchPrints(PATCH) });
    // With changes it is the same version, and it approves nothing before they say which.
    assert.deepEqual(yield* answer(2, "Ship with changes\n\nA shorter title"), {
      headSha: HEAD,
      prints: patchPrints(PATCH),
    });
    assert.isNull(yield* answer(2, "Ship with changes"));
    assert.isNull(yield* answer(2, "Request changes\n\nA shorter title"));
    assert.isNull(yield* answer(2, "ship it, but on Monday"));
    assert.match(String(yield* answer(1)), /already merged/);
    assert.match(String(yield* answer(99)), /Could not check/);
    // No project here reads it, so its agent is told no version.
    assert.deepEqual(yield* answer(7, "Ship it", "gitlab.com"), {});
    // The reply was lost on the way, and it landed before the client asked again.
    receipt = true;
    assert.deepEqual(yield* answer(1), {});
  }).pipe(Effect.provide(layerHost));
});

it("never files a change after the approval under the same word as none", () => {
  const landing = { number: 1, headSha: HEAD };
  const merged = { ...landing, endedAs: "merged" };
  assert.deepEqual(
    [
      landing,
      { ...landing, broughtBack: true },
      { ...merged, changedFiles: [] },
      { ...merged, changedFiles: ["pay.ts"] },
      merged,
      { ...landing, endedAs: "closed" },
    ].map(forkLandingOutcome),
    ["approved", "brought_back", "merged", "landed_changed", "merged", "closed"],
  );
});

it("prints what a patch adds and removes, whatever a rebase moved", () => {
  const rebased = PATCH.replace("index 1a2b..3c4d", "index 9f9f..8e8e")
    .replace("@@ -1,3 +1,3 @@", "@@ -41,3 +57,3 @@ function pay()")
    .replace(" const a = 1;", " const a = 2;");
  assert.deepEqual(patchPrints(rebased), patchPrints(PATCH));
  assert.deepEqual(
    changedPrints(patchPrints(PATCH), patchPrints(PATCH.replace("+  charge(1);", "+  charge(2);"))),
    ["pay.ts"],
  );
  // A line that reads like a header is still a line of the file.
  assert.notDeepEqual(patchPrints(PATCH), patchPrints(PATCH.replace("--- sql", "--- other")));
});

it("labels server-closed pull requests as Pull request status apart from the user's own answers", () => {
  const question: OrchestrationV2UserInputQuestion = {
    id: "decision-1",
    header: "Early interest page",
    question: "Land #2364?",
    options: [],
    forkRevision: 2,
    forkFacts: {
      pullRequest: {
        repository: "acme/app",
        number: 2364,
      },
    },
  };
  assert.match(
    inboxReplyLabel(question, "fork:inbox:pr:0", false, true),
    /^\[Pull request status · Early interest page · v2 · fork:inbox:pr:0\]/,
  );
  assert.match(
    inboxReplyLabel(question, "fork:inbox:pr:0", false, false),
    /^\[Inbox answer, not an approval · Early interest page · v2 · fork:inbox:pr:0\]/,
  );
  assert.match(
    inboxReplyLabel(question, "fork:inbox:pr:0", true, false),
    /^\[Approved · Early interest page · v2 · fork:inbox:pr:0\]/,
  );
});
