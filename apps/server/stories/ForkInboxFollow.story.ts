import { assert, it } from "@effect/vitest";
import { CommandId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ForkInboxCommand, forkInboxRequestId } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2Command,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { Provider, Story, Thread } from "../testkit/story/Story.ts";
import { type CommandBuilder, projectionOf } from "../testkit/story/ThreadCommands.ts";

const story = Story.make({
  name: "fork-inbox-follow",
  forkBots: true,
  continueThreadsAfterServerUpdate: false,
});

/** The thread that asks about a pull request, and one that ran into the same question. */
const asker = Thread.ref("follow-asker");
const follower = Thread.ref("follow-waits");
const ASK = CommandId.make("ask");
const key = forkInboxRequestId(ASK, 0);
const ABOUT = "github.com/acme/app#12";
const question = {
  header: "Referral list",
  question: "Ship the referral list?",
  context: "Every check passes.",
  options: [{ label: "Ship it", description: "I merge it" }],
  pullRequest: { repository: "acme/app", number: 12, ships: [] },
};

type Asked = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
const does = (
  thread: ThreadId,
  label: string,
  build: (threadId: ThreadId, commandId: CommandId, peerId: ThreadId) => unknown,
): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: thread,
  peerId: follower,
  label,
  build: (ctx, threadId, peerId) =>
    Effect.succeed(
      build(threadId, ctx.nextCommandId(label), peerId) as OrchestrationV2Command as never,
    ),
});
const records = (label: string, change: ForkInboxCommand["change"], id?: CommandId) =>
  does(asker, label, (threadId, commandId) => ({
    type: "fork.inbox.record",
    commandId: id ?? commandId,
    threadId,
    session: `mcp-test:${threadId}`,
    change,
  }));
const acts = (label: string, build: (peerId: ThreadId) => unknown) =>
  does(asker, label, (threadId, commandId, peerId) => ({
    type: "fork.inbox.act",
    commandId,
    threadId,
    change: build(peerId),
  }));
const follows = (about = ABOUT) =>
  acts(`follow ${about}`, (threadId) => ({
    type: "follow",
    requestId: key,
    follower: { threadId, name: "Website bot", about },
  }));
const responds = (label: string, given: object, requestId: string = key) =>
  does(asker, label, (threadId, commandId) => ({
    type: "runtime-request.respond",
    commandId,
    threadId,
    requestId,
    createdBy: "user",
    creationSource: "web",
    ...given,
  }));
/** As T3 does to a thread nobody touched for days. */
const idleSettles: CommandBuilder = {
  _tag: "CommandBuilder",
  threadId: follower,
  label: "auto-settle",
  build: Effect.fn("ForkInboxFollow.idleSettles")(function* (ctx, threadId) {
    return {
      type: "thread.auto-settle",
      commandId: CommandId.make(`server:auto-settle:${threadId}:one`),
      threadId,
      snapshotAt: (yield* projectionOf(ctx.orchestrator, threadId)).thread.updatedAt,
    } as never;
  }),
};
const answer = (words: string) => responds("answer", { answers: { "decision-1": words } });
const ask = records("ask", { type: "ask", questions: [question] } as never, ASK);
/** Both at rest. The agent that asked is done, as agents are while they wait. */
const waiting = [
  ...Story.runningTurn(follower, "Publish the site"),
  Story.emit(Provider.turnCompleted(follower)),
  ...Story.runningTurn(asker, "Review the pull request"),
  Story.when(ask),
  Story.emit(Provider.turnCompleted(asker)),
  Story.when(follows()),
];
const followers = (expected: ReadonlyArray<string>, at = 0) =>
  Story.projection(asker, ({ turnItems }) => {
    const items = turnItems.filter((item): item is Asked => item.type === "user_input_request");
    assert.deepEqual(
      (items[at]?.forkFollowers ?? []).map(({ name, told }) => `${name}${told ? " told" : ""}`),
      expected,
    );
  });
/** How many messages the thread that waits got, its first one left out. */
const heard = (count: number) =>
  Story.projection(follower, ({ messages }) =>
    assert.lengthOf(
      messages.filter(({ role }) => role === "user"),
      1 + count,
    ),
  );
const hears = (words: RegExp) => [
  Story.turnStarts(follower, words),
  Story.emit(Provider.turnCompleted(follower)),
];

it.effect(
  "tells a thread that waits how the question ended, once, and that it approves nothing",
  () =>
    story(
      ...waiting,
      // Following twice is following once.
      Story.when(follows()),
      followers(["Website bot"]),
      Story.when(answer("Request changes")),
      Story.turnStarts(asker, /Request changes/),
      Story.emit(Provider.turnCompleted(asker)),
      Story.advance("10 seconds"),
      heard(0),
      Story.advance("6 seconds"),
      ...hears(
        /answered "Request changes"\.\nThis answer went to that thread and approves nothing for you/,
      ),
      followers(["Website bot told"]),
      Story.advance("10 minutes"),
      heard(1),
    ),
);

it.effect("says nothing of an answer taken back at once, and then tells the new one", () =>
  story(
    ...waiting,
    Story.when(answer("Request changes")),
    Story.turnStarts(asker, /Request changes/),
    Story.emit(Provider.turnCompleted(asker)),
    Story.when(acts("undo", () => ({ type: "reopen", requestId: key }))),
    Story.advance("1 minute"),
    heard(0),
    followers(["Website bot"], 1),
  ),
);

it.effect("says when an answer it heard of is taken back, and goes on waiting", () =>
  story(
    ...waiting,
    Story.when(responds("dismiss", { decision: "decline", forkRevision: 1 })),
    Story.advance("16 seconds"),
    ...hears(/dismissed the question without an answer\. That is neither a yes nor a no/),
    Story.when(acts("undo", () => ({ type: "reopen", requestId: key }))),
    ...hears(/is open again\]\nThe earlier answer no longer counts/),
    followers(["Website bot"], 1),
    heard(2),
  ),
);

it.effect("lets the thread that waits ask once the asker drops the question", () =>
  story(
    ...waiting,
    Story.when(Thread.send(asker, "Look again")),
    Story.turnStarts(asker, /Look again/),
    // Reworded, it is still the one to wait for.
    Story.when(
      records("reword", {
        type: "update",
        requestId: key,
        revision: 1,
        replacement: { ...question, question: "Ship it today?" },
      } as never),
    ),
    Story.advance("1 minute"),
    heard(0),
    followers(["Website bot"]),
    Story.when(
      records("withdraw", {
        type: "update",
        requestId: key,
        revision: 2,
        withdrawReason: "It needs more work.",
      }),
    ),
    Story.advance("16 seconds"),
    ...hears(
      /took its question back: "It needs more work\." Nobody asks the user .* ask it yourself/,
    ),
    Story.emit(Provider.turnCompleted(asker)),
  ),
);

it.effect("lets it ask when the question turns to another pull request", () =>
  story(
    ...waiting,
    Story.when(Thread.send(asker, "Look again")),
    Story.turnStarts(asker, /Look again/),
    Story.when(
      records("other", {
        type: "update",
        requestId: key,
        revision: 1,
        replacement: { ...question, pullRequest: { ...question.pullRequest, number: 13 } },
      } as never),
    ),
    ...hears(/now asks the user about something else/),
    followers([]),
    Story.emit(Provider.turnCompleted(asker)),
  ),
);

for (const [what, command] of [
  ["deleted", Thread.delete(asker)],
  ["archived", Thread.archive(asker)],
  ["settled", Thread.settle(asker)],
] as const)
  it.effect(`lets it ask when the thread that asked is ${what}`, () =>
    story(
      ...waiting,
      Story.when(command),
      Story.advance("16 seconds"),
      ...hears(/ask it yourself with t3_ask_user/),
      Story.advance("10 minutes"),
      heard(1),
    ),
  );

it.effect("never wakes a thread the user settled", () =>
  story(
    ...waiting,
    Story.when(Thread.settle(follower)),
    followers([]),
    Story.when(answer("Request changes")),
    Story.turnStarts(asker, /Request changes/),
    Story.emit(Provider.turnCompleted(asker)),
    Story.advance("1 minute"),
    heard(0),
  ),
);

it.effect("still tells a thread that T3 settled by itself", () =>
  story(
    ...waiting,
    Story.when(idleSettles),
    followers(["Website bot"]),
    Story.when(answer("Request changes")),
    Story.turnStarts(asker, /Request changes/),
    Story.emit(Provider.turnCompleted(asker)),
    Story.advance("16 seconds"),
    ...hears(/approves nothing for you/),
  ),
);

it.effect("tells it after a restart that came between the answer and the message", () =>
  story(
    ...waiting,
    Story.when(answer("Request changes")),
    Story.turnStarts(asker, /Request changes/),
    Story.emit(Provider.turnCompleted(asker)),
    Story.restartWhileLocked(),
    Story.advance("16 seconds"),
    ...hears(/approves nothing for you/),
  ),
);

it.effect("is refused on a closed request, and on one about another pull request", () =>
  story(
    ...Story.runningTurn(follower, "Publish the site"),
    Story.emit(Provider.turnCompleted(follower)),
    ...Story.runningTurn(asker, "Review the pull request"),
    Story.when(ask),
    Story.emit(Provider.turnCompleted(asker)),
    Story.when(follows("github.com/acme/app#13")),
    Story.rejected("OrchestratorDispatchError", /not open any more/),
    Story.when(answer("Request changes")),
    Story.turnStarts(asker, /Request changes/),
    Story.emit(Provider.turnCompleted(asker)),
    Story.when(follows()),
    Story.rejected("OrchestratorDispatchError", /not open any more/),
    followers([]),
  ),
);
