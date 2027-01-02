import { assert, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  NodeId,
  RuntimeRequestId,
  type ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { type ForkInboxCommand, forkInboxRequestId } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2Command,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { Provider, Story, Thread } from "../testkit/story/Story.ts";
import { type CommandBuilder, projectionOf } from "../testkit/story/ThreadCommands.ts";

const story = Story.make({
  name: "fork-inbox-shown",
  forkBots: true,
  continueThreadsAfterServerUpdate: false,
});

/** The thread that asked, and the one that shows its request. */
const owner = Thread.ref("shown-owner");
const here = Thread.ref("shown-here");
const ASK = CommandId.make("ask");
const key = forkInboxRequestId(ASK, 0);
const draftKey = RuntimeRequestId.make("comma-draft:one");
const question = {
  title: "Reply to Baptiste",
  header: "Baptiste",
  question: "Does this reply to Baptiste read right?",
  context: "He asked about March 20.",
  options: [
    { label: "Yes", description: "Use it" },
    { label: "No", description: "Write another" },
  ],
};

type Asked = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
type Change = ForkInboxCommand["change"];
const does = (
  thread: ThreadId,
  label: string,
  build: (threadId: ThreadId, commandId: CommandId) => OrchestrationV2Command | ForkInboxCommand,
): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: thread,
  label,
  build: (ctx, tid) => Effect.succeed(build(tid, ctx.nextCommandId(label)) as never),
});
const record = (thread: ThreadId, label: string, change: Change, id?: CommandId) =>
  does(thread, label, (threadId, commandId) => ({
    type: "fork.inbox.record",
    commandId: id ?? commandId,
    threadId,
    session: `mcp-test:${threadId}`,
    change,
  }));
/** Puts one thread's requests on the other's card. */
const shows = (
  label: string,
  requestIds: ReadonlyArray<string>,
  from: ThreadId = owner,
): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: here,
  peerId: from,
  label,
  build: (ctx, threadId, askedBy) =>
    Effect.succeed({
      type: "fork.inbox.act",
      commandId: ctx.nextCommandId(label),
      threadId,
      change: {
        type: "show",
        requests: requestIds.map((id) => ({
          threadId: askedBy,
          requestId: RuntimeRequestId.make(id),
        })),
      },
    } as never),
});
const unshows = does(here, "unshow", (threadId, commandId) => ({
  type: "fork.inbox.act",
  commandId,
  threadId,
  change: { type: "unshow", requestId: key },
}));
/** What a client sends from the showing thread: a command for `to`, which says where it was typed. */
const answers = (label: string, to: ThreadId, answer: string): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: to,
  peerId: here,
  label,
  build: (ctx, threadId, where) =>
    Effect.succeed({
      type: "runtime-request.respond",
      commandId: ctx.nextCommandId(label),
      threadId,
      requestId: key,
      answers: { "decision-1": answer },
      createdBy: "user",
      creationSource: "web",
      forkAnsweredIn: where,
    } as never),
});
const types = (label: string, to: ThreadId, text: string, requestId = key): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: to,
  peerId: here,
  label,
  build: (ctx, threadId, where) =>
    Effect.succeed({
      type: "message.dispatch",
      commandId: ctx.nextCommandId(label),
      threadId,
      messageId: MessageId.make(label),
      text,
      attachments: [],
      dispatchMode: { type: "start_immediately" },
      createdBy: "user",
      creationSource: "web",
      forkInboxTalk: { requestId, revision: 1, text, forkAnsweredIn: where },
    } as never),
});
const ask = record(owner, "ask", { type: "ask", questions: [question] }, ASK);
/** One thread with an open request, and another whose agent is at work, so that it could act. */
const opened = [
  ...Story.runningTurn(here, "Plan the week"),
  ...Story.runningTurn(owner, "Answer Baptiste"),
  Story.when(ask),
  Story.emit(Provider.turnCompleted(owner)),
];
const shown = (...requestIds: ReadonlyArray<string>) =>
  Story.projection(here, ({ thread }) =>
    assert.deepEqual(
      (thread.forkShown ?? []).map((ref) => String(ref.requestId)),
      requestIds,
    ),
  );
/** The thread that shows it has the run it had before, and nothing of the request or its answer. */
const untouched = Story.projection(here, (p) => {
  assert.lengthOf(p.runs, 1);
  assert.lengthOf(
    p.messages.filter(({ role }) => role === "user"),
    1,
  );
  assert.lengthOf(p.runtimeRequests, 0);
  assert.notInclude(JSON.stringify([p.messages, p.turnItems]), "Baptiste");
});
const asked = (check: (item: Asked, status: string | undefined) => void) =>
  Story.projection(owner, (p) => {
    const found = p.turnItems.find((i) => i.type === "user_input_request" && i.requestId === key);
    assert.ok(found?.type === "user_input_request");
    check(found, p.runtimeRequests.find(({ id }) => id === key)?.status);
  });

it.effect("sends an answer given in another thread to the one that asked, once", () =>
  story(
    ...opened,
    Story.when(shows("show", [key])),
    // Shown again, as by a second press, it is there once.
    Story.when(shows("show again", [key])),
    shown(key),
    untouched,
    // Showing it gives this thread no way to answer, change or withdraw it.
    Story.when(answers("answer here", here, "Yes")),
    Story.rejected("OrchestratorDispatchError", /was not found/),
    Story.when(
      record(here, "withdraw", {
        type: "update",
        requestId: key,
        revision: 1,
        withdrawReason: "x",
      }),
    ),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
    Story.when(
      record(here, "rewrite", {
        type: "update",
        requestId: key,
        revision: 1,
        replacement: question,
      }),
    ),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
    Story.when(
      record(here, "settle", { type: "update", requestId: key, revision: 1, settledAs: "Yes" }),
    ),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
    asked((found, status) => {
      assert.equal(status, "pending");
      assert.equal(found.status, "waiting");
    }),
    Story.when(answers("answer", owner, "Yes")),
    Story.turnStarts(owner, /Yes/),
    asked((found, status) => {
      assert.equal(status, "resolved");
      assert.equal(found.questionAnswer?.answers["decision-1"], "Yes");
      assert.match(String(found.forkAnsweredIn), /\S/);
      assert.notEqual(found.forkAnsweredIn, found.threadId);
    }),
    Story.when(answers("answer twice", owner, "No")),
    Story.rejected("OrchestratorDispatchError", /is resolved/),
    asked((found) => assert.equal(found.questionAnswer?.answers["decision-1"], "Yes")),
    untouched,
    Story.when(shows("show closed", [key])),
    Story.rejected("OrchestratorDispatchError", /not open any more/),
    Story.when(unshows),
    shown(),
    Story.emit(Provider.turnCompleted(here)),
  ),
);

it.effect("sends typed words to the thread that asked", () =>
  story(
    ...opened,
    Story.when(shows("show", [key])),
    Story.when(types("typed here", here, "offer him another show")),
    Story.rejected("OrchestratorCommandRejectedError", /belongs to another thread/),
    Story.when(types("typed", owner, "offer him another show")),
    Story.turnStarts(owner, /still open\]\noffer him another show/),
    asked((found, status) => {
      assert.equal(status, "pending");
      assert.equal(found.forkTalk?.messages[0]?.text, "offer him another show");
      assert.isDefined(found.forkAnsweredIn);
    }),
    untouched,
    Story.emit(Provider.turnCompleted(here)),
    Story.emit(Provider.turnCompleted(owner)),
  ),
);

it.effect("shows a draft of another thread, and no secret, sign-in or request of its own", () => {
  const SIGN_IN = CommandId.make("sign-in");
  const MINE = CommandId.make("mine");
  return story(
    ...Story.runningTurn(here, "Plan the week"),
    Story.when(record(here, "mine", { type: "ask", questions: [question] }, MINE)),
    Story.emit(Provider.turnCompleted(here)),
    ...Story.runningTurn(owner, "Answer Baptiste"),
    Story.when(
      record(
        owner,
        "sign in",
        {
          type: "ask",
          questions: [
            {
              ...question,
              options: [],
              task: true,
              manualAuth: true,
              preparedAction: { command: "gh auth login", cwd: "/tmp" },
            } as never,
          ],
        },
        SIGN_IN,
      ),
    ),
    Story.when({
      _tag: "CommandBuilder",
      threadId: owner,
      label: "draft",
      build: Effect.fn("ForkInboxShown.draft")(function* (ctx, threadId) {
        const run = (yield* projectionOf(ctx.orchestrator, threadId)).runs.at(-1)!;
        return {
          type: "comma_draft.record",
          commandId: ctx.nextCommandId("draft"),
          threadId,
          runId: run.id,
          nodeId: NodeId.make(run.rootNodeId!),
          turnItemId: TurnItemId.make(draftKey),
          conversationId: "baptiste",
          draftId: "one",
          draftUpdatedAt: 1,
          platform: "gmail",
          recipientName: "Baptiste",
          recipientAddress: "b@example.com",
          text: "Hi",
          attachments: [],
          url: "https://comma.example/c/baptiste",
          draftStatus: "open",
        } as never;
      }),
    }),
    Story.emit(Provider.turnCompleted(owner)),
    Story.when(shows("show sign-in", [forkInboxRequestId(SIGN_IN, 0)])),
    Story.rejected("OrchestratorDispatchError", /only be dealt with in the thread that asked/),
    Story.when(shows("show secret", ["turn-item:secret-request:one"])),
    Story.rejected("OrchestratorDispatchError", /only be dealt with in the thread that asked/),
    Story.when(shows("show own", [forkInboxRequestId(MINE, 0)], here)),
    Story.rejected("OrchestratorDispatchError", /own/),
    // One that cannot be shown stops the whole set, so the card is never half of what was asked.
    Story.when(shows("show both", [draftKey, "fork:inbox:gone:0"])),
    Story.rejected("OrchestratorDispatchError", /not open any more/),
    shown(),
    Story.when(shows("show draft", [draftKey])),
    shown(draftKey),
  );
});
