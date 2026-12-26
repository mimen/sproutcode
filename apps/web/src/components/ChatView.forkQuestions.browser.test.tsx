import "./forkSidebarRows.testkit";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  dispatchedCommands,
  installFakeEnvironment,
  rejectPendingCommand,
  threadWithHistory,
  updateFakeThread,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

it.each([
  ["/q", "Work through my questions (/q)"],
  ["/squeeze", "Find what’s still worth pursuing (/squeeze)"],
])("the %s shortcut waits for an empty draft and sends once", async (command, name) => {
  const thread = threadWithHistory("questions-button", 1);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();

  const button = page.getByRole("button", { name });
  await expect.element(button, { timeout: 5_000 }).toBeVisible();
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("half-typed");
  await expect.element(button).toBeDisabled();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");

  await userEvent.click(button);
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "message.dispatch"),
    ).toMatchObject([{ text: command }]),
  );
});

it("the questions button sends /q on an interrupted thread instead of resuming it", async () => {
  const history = threadWithHistory("questions-interrupted", 1);
  const interruptedRun = { ...history.runs[0]!, status: "interrupted" as const };
  const thread = { ...history, runs: [interruptedRun] };
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByRole("button", { name: "Resume thread" })).toBeVisible();

  const questions = page.getByRole("button", { name: "Work through my questions (/q)" });
  await expect.element(questions, { timeout: 5_000 }).toBeVisible();
  await userEvent.click(questions);

  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "message.dispatch"),
    ).toMatchObject([{ text: "/q" }]),
  );
  expect(
    dispatchedCommands().some(
      (command) =>
        command.type === "message.dispatch" && command.manualContinuationOfRunId !== undefined,
    ),
  ).toBe(false);
});

function threadAsking(name: string, version: number, answer?: string) {
  const thread = threadWithHistory(name, 1);
  const { messageId: _, ...base } = thread.items[0] as Extract<
    (typeof thread.items)[number],
    { type: "user_message" }
  >;
  const requestId = RuntimeRequestId.make(`fork:inbox:${name}:0`);
  const question = {
    id: `decision-${version}`,
    header: "Fee",
    question: `Fee, version ${version}?`,
    options: [{ label: "Fifteen", description: "Low" }],
    forkRevision: version,
    forkContext: "The fee is open.",
  };
  return {
    ...thread,
    items: [
      ...thread.items,
      {
        ...base,
        type: "user_input_request" as const,
        id: TurnItemId.make(`item:${requestId}`),
        ordinal: 2,
        requestId,
        questions: [question],
        responseMode: "message" as const,
        status: answer === undefined ? ("waiting" as const) : ("completed" as const),
        ...(answer === undefined
          ? { completedAt: null }
          : {
              questionAnswer: {
                requestId,
                answers: { [question.id]: answer },
                attachmentsByQuestionId: {},
                questionTextById: { [question.id]: question.question },
              },
            }),
      },
    ],
    runtimeRequests: [
      {
        id: requestId,
        nodeId: NodeId.make(`node:${requestId}`),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input" as const,
        status: answer === undefined ? ("pending" as const) : ("resolved" as const),
        responseCapability: { type: "message" as const },
        createdAt: base.updatedAt,
        resolvedAt: answer === undefined ? null : base.updatedAt,
      },
    ],
  };
}

it("a reply outlives a revision and a lost race without going anywhere by itself", async () => {
  const name = "question-reply";
  using _environment = installFakeEnvironment([threadAsking(name, 1)], {
    acceptCommands: true,
    holdCommand: (command) => command.type === "runtime-request.respond",
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${name}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const answers = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "runtime-request.respond" || command.type === "message.dispatch"
        ? [command]
        : [],
    );
  const editor = page.getByTestId("composer-editor");
  await expect.element(page.getByText(`Answer 0 for ${name}.`)).toBeVisible();
  // The question is a card in the conversation, and the composer says it answers that one.
  await expect.element(page.getByText("Reply to Fee"), { timeout: 5_000 }).toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard("No cabin");

  updateFakeThread(threadAsking(name, 2));
  await expect
    .element(page.getByText("This question changed while you were writing"))
    .toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard("{Enter}");
  expect(answers()).toEqual([]);

  await userEvent.click(page.getByRole("button", { name: "Reply to the new version" }));
  await expect.element(editor).toHaveTextContent("No cabin");
  await userEvent.click(editor);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(answers()).toMatchObject([{ answers: { "decision-2": "No cabin" } }]),
  );

  updateFakeThread(threadAsking(name, 2, "Fifteen"));
  await rejectPendingCommand("Runtime request is resolved.");
  await expect.element(page.getByText(/Already answered somewhere else/)).toBeVisible();
  await expect.element(editor).toHaveTextContent("No cabin");
  await userEvent.click(page.getByRole("button", { name: "Move to message" }));
  await expect.element(page.getByText("Reply to Fee")).not.toBeInTheDocument();
  await expect.element(editor).toHaveTextContent("No cabin");
  expect(answers()).toHaveLength(1);
});

it("opens a botLands thread PR card in the right panel and blocks direct merge before and after approval", async () => {
  const name = "pr-bot-lands";
  const headSha = "c3658bbe7660e9d643b5b9fa471ba1f63a806bbd";
  const requestId = RuntimeRequestId.make(`fork:inbox:${name}:0`);
  const question = {
    id: "decision-1",
    header: "PR #91",
    question: "Approve PR #91 to land?",
    options: [],
    forkRevision: 1,
    forkContext: "Carries bot state, Inbox items, and enabled schedules across linked machines.",
    forkFacts: {
      pullRequest: { repository: "mimen/sproutcode", number: 91, botLands: true },
    },
  };
  const threadFor = (approved: boolean) => {
    const thread = threadWithHistory(name, 1);
    const { messageId: _, ...base } = thread.items[0] as Extract<
      (typeof thread.items)[number],
      { type: "user_message" }
    >;
    return {
      ...thread,
      items: [
        ...thread.items,
        {
          ...base,
          type: "user_input_request" as const,
          id: TurnItemId.make(`item:${requestId}`),
          ordinal: 2,
          requestId,
          questions: [question],
          responseMode: "message" as const,
          status: approved ? ("completed" as const) : ("waiting" as const),
          ...(approved
            ? {
                forkLanding: { number: 91, headSha },
                questionAnswer: {
                  requestId,
                  answers: { [question.id]: `Approved 91@${headSha} to land.` },
                  attachmentsByQuestionId: {},
                  questionTextById: { [question.id]: question.question },
                },
              }
            : { completedAt: null }),
        },
      ],
      runtimeRequests: [
        {
          id: requestId,
          nodeId: NodeId.make(`node:${requestId}`),
          providerTurnId: null,
          nativeRequestRef: null,
          kind: "user_input" as const,
          status: approved ? ("resolved" as const) : ("pending" as const),
          responseCapability: { type: "message" as const },
          createdAt: base.updatedAt,
          resolvedAt: approved ? base.updatedAt : null,
        },
      ],
    };
  };

  const prDetail = {
    provider: SourceControlProviderKind.make("github"),
    projectId: PROJECT_ID,
    projectTitle: "SproutCode",
    workspaceRoot: "/workspace/render",
    repository: "mimen/sproutcode",
    number: 91,
    title: "feat(handoff): allow moving bot threads across linked machines",
    body: "Removes the bot-thread move refusal and carries bot state across linked machines.",
    url: "https://github.com/mimen/sproutcode/pull/91",
    author: { login: "mimen", name: null, avatarUrl: null },
    viewer: "mimen",
    state: "open" as const,
    isDraft: false,
    headSha,
    mergeability: "mergeable" as const,
    additions: 1273,
    deletions: 82,
    changedFiles: 18,
    headBranch: "fork/bot-thread-handoff",
    baseBranch: "main",
    createdAt: "2026-12-26T18:00:00Z",
    updatedAt: "2026-12-26T18:00:00Z",
    mergedAt: null,
    closedAt: null,
    reviewers: [],
    labels: [],
    checks: [{ name: "Fork check", status: "success" as const, description: null, url: null }],
    mergeCapabilities: { merge: false, squash: true, rebase: false },
    capabilities: {
      diff: true,
      comment: false,
      search: true,
      actions: ["merge" as const],
      mergeMethods: ["squash" as const],
      review: { inlineComment: false, reply: false, resolve: false, verdicts: [] },
      reviewers: { request: false, listCandidates: false },
      edit: { changeRequest: false, comment: false },
    },
    viewerPermissions: {
      actions: ["merge" as const],
      comment: false,
      resolve: false,
      verdicts: [],
      requestReviewers: false,
    },
  };

  using _environment = installFakeEnvironment([threadFor(false)], {
    acceptCommands: true,
    repositoryIdentity: {
      canonicalKey: "github.com/mimen/sproutcode",
      owner: "mimen",
      name: "sproutcode",
      provider: SourceControlProviderKind.make("github"),
      locator: {
        source: "git-remote",
        remoteName: "origin",
        remoteUrl: "https://github.com/mimen/sproutcode.git",
      },
    },
  });
  using _prDetail = answerRpc(WS_METHODS.pullRequestsDetail, () => Effect.succeed(prDetail));
  using _prActivity = answerRpc(WS_METHODS.pullRequestsActivity, () =>
    Effect.succeed({
      author: prDetail.author,
      reviewers: [],
      comments: [],
      commentCount: 0,
      commentsTruncated: false,
      reviewThreads: [],
      commits: [],
    }),
  );
  using _prStack = answerRpc(WS_METHODS.pullRequestsStack, () => Effect.succeed(null));
  using _prChecks = answerRpc(WS_METHODS.pullRequestsChecks, () => Effect.succeed(null));
  using _prLinked = answerRpc(WS_METHODS.pullRequestsLinkedThreads, () =>
    Effect.succeed({ threads: [] }),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${name}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  const openButton = page.getByRole("button", { name: "Open PR #91" });
  await expect.element(openButton, { timeout: 5_000 }).toBeVisible();
  await expect.element(page.getByText(headSha.slice(0, 7))).toBeVisible();
  expect(
    document.querySelector(`[data-fork-question="${requestId}"] a[target="_blank"]`),
  ).toBeNull();

  await userEvent.click(openButton);
  await expect
    .element(page.getByRole("heading", { name: prDetail.title }), { timeout: 5_000 })
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Squash and merge" }))
    .not.toBeInTheDocument();

  // Both the card and the right-panel PR viewer offer Approve to land; click the right-panel one.
  const panelApprove = page.getByRole("button", { name: "Approve to land" }).nth(1);
  await expect.element(panelApprove, { timeout: 5_000 }).toBeVisible();
  await userEvent.click(panelApprove);
  await userEvent.click(page.getByRole("button", { name: "Confirm approval?" }));
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "runtime-request.respond"),
    ).toMatchObject([
      {
        requestId,
        forkLand: { repository: "mimen/sproutcode", number: 91, headSha, revision: 1 },
      },
    ]),
  );

  // While the bot waits to land the approved commit, direct merge remains hidden in the viewer.
  updateFakeThread(threadFor(true));
  await expect
    .element(page.getByRole("button", { name: "Approve to land" }))
    .not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Squash and merge" }))
    .not.toBeInTheDocument();
});
