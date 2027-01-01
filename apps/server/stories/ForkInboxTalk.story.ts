import { assert, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  NodeId,
  RuntimeRequestId,
  type ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { forkTypedReplyRules } from "@t3tools/provider-core/server/forkInboxInstructions";
import type { ForkInboxShownDraft } from "@t3tools/contracts/forkInboxTalk";
import {
  type ForkInboxCommand,
  forkInboxItemRequestId,
  forkInboxRequestId,
} from "@t3tools/contracts/forkInbox";
import { forkPullRequestEnding } from "@t3tools/contracts/forkInboxPullRequest";
import type {
  OrchestrationV2Command,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { LandingHeadChecked } from "../src/orchestration-v2/ForkInboxLanding.ts";
import { recentInboxAnswers } from "../src/orchestration-v2/ForkInboxDecisions.ts";
import { Provider, Story, Thread } from "../testkit/story/Story.ts";
import { type CommandBuilder, projectionOf } from "../testkit/story/ThreadCommands.ts";

const story = Story.make({
  name: "fork-inbox-talk",
  forkBots: true,
  continueThreadsAfterServerUpdate: false,
});
const continuing = Story.make({
  name: "fork-inbox-talk-continues",
  forkBots: true,
  continueThreadsAfterServerUpdate: true,
});

const bot = Thread.ref("talk-bot");
const ASK = CommandId.make("ask");
const key = forkInboxRequestId(ASK, 0);
const asked = {
  title: "Reply to Baptiste",
  header: "Baptiste",
  question: "Does this reply to Baptiste read right?",
  context: "He asked about March 20.",
  options: [
    { label: "Yes", description: "Use it" },
    { label: "No", description: "Write another" },
  ],
};

const does = (
  label: string,
  build: (threadId: ThreadId, commandId: CommandId) => OrchestrationV2Command | ForkInboxCommand,
): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: bot,
  label,
  build: (ctx, tid) => Effect.succeed(build(tid, ctx.nextCommandId(label)) as never),
});
const becomesBot = does("bot", (threadId, commandId) => ({
  type: "thread.bot.set",
  commandId,
  threadId,
  botId: "artist-relations",
}));
const record = (label: string, change: ForkInboxCommand["change"], id?: CommandId) =>
  does(label, (threadId, commandId) => ({
    type: "fork.inbox.record",
    commandId: id ?? commandId,
    threadId,
    session: `mcp-test:${threadId}`,
    change,
  }));
const ask = record("ask", { type: "ask", questions: [asked] }, ASK);
const update = (
  label: string,
  change: Omit<Extract<ForkInboxCommand["change"], { type: "update" }>, "type" | "requestId">,
  requestId: RuntimeRequestId = key,
) => record(label, { type: "update", requestId, ...change });
/** What a client sends for typed words: one message, with the item it is about. */
const types = (
  id: string,
  text: string,
  about: {
    revision?: number;
    requestId?: RuntimeRequestId;
    itemId?: string;
    draftText?: string;
    draft?: ForkInboxShownDraft;
    undo?: true;
  } = {},
  queued = false,
): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: bot,
  label: `types ${id}`,
  build: Effect.fn("ForkInboxTalk.types")(function* (ctx, threadId) {
    const { runs } = yield* projectionOf(ctx.orchestrator, threadId);
    const run = runs.find(({ status }) => status === "running");
    return {
      type: "message.dispatch" as const,
      commandId: CommandId.make(`types:${id}`),
      threadId,
      messageId: MessageId.make(`typed:${id}`),
      text: `[Inbox reply · old label]\n${text}`,
      attachments: [],
      dispatchMode: queued
        ? { type: "queue_after_active" as const }
        : run
          ? { type: "steer_active" as const, targetRunId: run.id }
          : { type: "start_immediately" as const },
      createdBy: "user" as const,
      creationSource: "web" as const,
      forkInboxTalk: { requestId: key, revision: 1, text, ...about },
    };
  }),
});
/** What the agent reads: the words as stored, and after them the rules the user never sees. */
const told = (words: string) => `${words}\n\n[T3 Code: how to handle this]\n${forkTypedReplyRules}`;
const act = (label: string, type: "seen" | "return") =>
  does(label, (threadId, commandId) => ({
    type: "fork.inbox.act",
    commandId,
    threadId,
    change: { type, requestId: key },
  }));

type Question = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
const item = (
  check: (item: Question, status: string | undefined) => void,
  requestId: RuntimeRequestId = key,
) =>
  Story.projection(bot, (p) => {
    const found = p.turnItems.find(
      (i) => i.type === "user_input_request" && i.requestId === requestId,
    );
    assert.ok(found?.type === "user_input_request");
    check(found, p.runtimeRequests.find((r) => r.id === requestId)?.status);
  });
const talk = (check: (talk: NonNullable<Question["forkTalk"]>) => void) =>
  item((found) => {
    assert.ok(found.forkTalk);
    check(found.forkTalk);
  });
const said = (...words: ReadonlyArray<string>) =>
  talk(({ messages }) =>
    assert.deepEqual(
      messages.map((m) => `${m.from}: ${m.note ?? m.text}`),
      words,
    ),
  );
const back = (news: string | undefined) =>
  item((found, status) => {
    assert.equal(status, "pending");
    assert.equal(found.status, "waiting");
    assert.isUndefined(found.forkTalk?.waitingSince);
    assert.equal(found.forkTalk?.news, news);
  });
const withBot = item((found, status) => {
  assert.equal(status, "pending");
  assert.isDefined(found.forkTalk?.waitingSince);
  assert.isUndefined(found.forkTalk?.news);
});
/** A bot at rest with one open question. */
const opened = [
  ...Story.runningTurn(bot, "Clear my replies"),
  Story.when(becomesBot),
  Story.when(ask),
  Story.emit(Provider.turnCompleted(bot)),
];
/** The same question from a thread that is no bot. */
const openedInThread = [
  ...Story.runningTurn(bot, "Clear my replies"),
  Story.when(ask),
  Story.emit(Provider.turnCompleted(bot)),
];
const revised = {
  ...asked,
  title: "Offer Vitess October 30",
  question: "Does the October offer read right?",
  context: "It offers October 30.",
};

it.effect("keeps an item open for typed words, and takes the rewrite back under its own id", () =>
  story(
    ...opened,
    Story.when(types("offer", "offer him another show")),
    Story.turnStarts(
      bot,
      told(`[Inbox reply · Reply to Baptiste · v1 · ${key} · still open]\noffer him another show`),
    ),
    // Only the provider's copy has the rules, in every place a user or a check could read.
    Story.projection(bot, (p) => assert.notInclude(JSON.stringify(p), "how to handle this")),
    withBot,
    // The same command again, as a phone does that lost the answer to it.
    Story.when(types("offer", "offer him another show")),
    said("user: offer him another show"),
    Story.when(record("beside", { type: "ask", questions: [{ ...asked, question: "And now?" }] })),
    Story.rejected("OrchestratorDispatchError", /Revise that request/),
    Story.when(update("rewrite", { revision: 1, replacement: revised })),
    back("changed"),
    Story.when(act("open it", "seen")),
    back(undefined),
    Story.emit(Provider.assistantMessage(bot, "The email now names October 30.")),
    Story.emit(Provider.turnCompleted(bot)),
    // What it said came after the change was read, so it is not news a second time.
    back(undefined),
    said("user: offer him another show", "bot: The email now names October 30."),
    item((found) => {
      assert.equal(found.questions[0]?.forkRevision, 2);
      assert.equal(found.questions[0]?.question, revised.question);
      assert.equal(found.forkPriorQuestions?.[0]?.question, asked.question);
      assert.isUndefined(found.forkTalk?.awaiting);
    }),
  ),
);

it.effect("settles on the bot's reading, and Undo puts the item back as it was", () =>
  story(
    ...opened,
    Story.when(update("settle unasked", { revision: 1, settledAs: "You said yes" })),
    Story.rejected("OrchestratorDispatchError", /no longer running/),
    Story.when(types("call", "hold off, I'll call him")),
    Story.turnStarts(bot),
    Story.when(
      update("settle", {
        revision: 1,
        settledAs: "You'll call Baptiste yourself",
        reply: "I'll leave the draft.",
      }),
    ),
    Story.when(update("settle again", { revision: 1, settledAs: "You said yes" })),
    Story.rejected("OrchestratorDispatchError", /already closed, so nothing was changed/),
    item((found, status) => {
      assert.equal(status, "resolved");
      assert.equal(found.status, "completed");
      assert.equal(found.forkSettledAs, "You'll call Baptiste yourself");
      assert.equal(found.forkResolvedBy, "agent");
    }),
    Story.projection(bot, (p) =>
      assert.deepEqual(
        recentInboxAnswers(p.thread.id, p.turnItems).map(({ answer }) => answer),
        ["You'll call Baptiste yourself"],
      ),
    ),
    Story.emit(Provider.turnCompleted(bot)),
    said("user: hold off, I'll call him", "bot: I'll leave the draft."),
    Story.when(types("undo", "", { undo: true })),
    Story.turnStarts(bot, /still open\]\nI didn't mean that as settling it\. Stop acting on it/),
    back(undefined),
    item((found) => {
      assert.isUndefined(found.forkSettledAs);
      assert.isUndefined(found.questionAnswer);
      assert.isNull(found.completedAt);
      assert.equal(found.questions[0]?.id, "decision-1");
    }),
    // Another device had the same button on screen.
    Story.when(types("undo twice", "", { undo: true })),
    Story.rejected("OrchestratorDispatchError", /open again/),
    // Its button still answers it.
    Story.when(Thread.respond(bot, key, { answers: { "decision-1": "Yes" } })),
    Story.call(Provider.steerTurn, { threadId: bot }),
    Story.succeed(Provider.steerTurn),
    item((found, status) => {
      assert.equal(status, "resolved");
      assert.equal(found.questionAnswer?.answers["decision-1"], "Yes");
    }),
  ),
);

it.effect(
  "sends an update to its bot with a question, and brings it back however that ends",
  () => {
    const news = RuntimeRequestId.make("update:payout");
    const report = (label: string, text: string) =>
      does(label, (threadId, commandId) => ({
        type: "thread.bot.report",
        commandId,
        threadId,
        asks: 0,
        due: false,
        status: "",
        updates: [{ text, story: "payout" }],
      }));
    const payout = (
      words: readonly string[],
      stands: { readonly waits?: true; readonly news?: string },
      text = "December's money arrived",
    ) =>
      Story.projection(bot, ({ thread: { botReport } }) => {
        const [found] = botReport?.updates ?? [];
        assert.equal(found?.text, text);
        assert.equal(found?.talk?.waitingSince !== undefined, stands.waits ?? false);
        assert.equal(found?.talk?.news, stands.news);
        assert.deepEqual(
          found?.talk?.messages.map((m) => `${m.from}: ${m.note ?? m.text}`),
          words,
        );
      });
    const isRead = Story.projection(bot, ({ thread: { botReport } }) => {
      assert.isUndefined(botReport?.updates);
      assert.equal(botReport?.pastUpdates?.at(-1)?.text, "It is in the account");
    });
    const asks = "user: do we owe any of it?";
    return story(
      ...opened,
      Story.when(report("payout", "December's money arrived")),
      Story.when(types("owe", "do we owe any of it?", { requestId: news })),
      Story.turnStarts(
        bot,
        told(
          `[Inbox reply · December's money arrived · v1 · ${news} · update]\ndo we owe any of it?`,
        ),
      ),
      payout([asks], { waits: true }),
      // Its story moves on while the bot is still reading.
      Story.when(report("more", "It is in the account")),
      payout([asks], { waits: true }, "It is in the account"),
      Story.when(update("answer", { revision: 1, reply: "No, all paid." }, news)),
      payout([asks, "bot: No, all paid."], { news: "replied" }, "It is in the account"),
      Story.emit(Provider.turnCompleted(bot)),
      // A run that dies brings it back too, and says so.
      Story.when(types("sure", "sure?", { requestId: news })),
      Story.turnStarts(bot),
      Story.when(Thread.interrupt(bot)),
      Story.call(Provider.interruptTurn, { threadId: bot }),
      Story.succeed(Provider.interruptTurn),
      Story.emit(Provider.turnInterrupted(bot)),
      payout(
        [asks, "bot: No, all paid.", "user: sure?", "t3: stopped"],
        { news: "unfinished" },
        "It is in the account",
      ),
      item((found) => assert.isUndefined(found.forkTalk)),
      // Thanked, its bot clears it without a word. The end of that run does not bring it back.
      Story.when(types("thanks", "thanks!", { requestId: news })),
      Story.turnStarts(bot),
      Story.when(update("clear", { revision: 1, settledAs: "You said thanks" }, news)),
      isRead,
      Story.emit(Provider.assistantMessage(bot, "Cleared it.")),
      Story.emit(Provider.turnCompleted(bot)),
      isRead,
    );
  },
);

it.effect("never settles, and never drops words, when a bot has nothing to read or no item", () =>
  story(
    ...Story.runningTurn(bot, "Clear my replies"),
    Story.when(becomesBot),
    Story.when(ask),
    Story.when(update("guess", { revision: 1, settledAs: "You said yes" })),
    Story.rejected("OrchestratorDispatchError", /has not written about this request/),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(
      types("lost", "still want this", { requestId: RuntimeRequestId.make("fork:inbox:gone:0") }),
    ),
    Story.turnStarts(bot, "[Inbox reply · old label]\nstill want this"),
    Story.emit(Provider.turnCompleted(bot)),
    item((found) => assert.isUndefined(found.forkTalk)),
  ),
);

it.effect("lets one of two devices win, and tells the bot which version words were about", () =>
  story(
    ...opened,
    Story.when(types("mac", "shorter please")),
    Story.turnStarts(bot),
    Story.when(update("rewrite", { revision: 1, replacement: revised, reply: "Shorter now." })),
    // The phone still showed the first version, both for words and for its button.
    Story.when(types("phone", "and warmer")),
    Story.call(Provider.steerTurn, {
      threadId: bot,
      text: told(
        `[Inbox reply · Offer Vitess October 30 · v2 · ${key} · written about v1 · still open]\nand warmer`,
      ),
    }),
    Story.succeed(Provider.steerTurn),
    Story.emit(Provider.steerUpdated(bot, { status: "completed" })),
    said("user: shorter please", "bot: Shorter now.", "user: and warmer"),
    withBot,
    Story.when(Thread.respond(bot, key, { answers: { "decision-1": "Yes" } })),
    Story.rejected("OrchestratorDispatchError", /answer/i),
    // The Mac presses the current button while the bot rewrites it again.
    Story.when(Thread.respond(bot, key, { answers: { "decision-2": "Yes" } })),
    Story.call(Provider.steerTurn, { threadId: bot }),
    Story.succeed(Provider.steerTurn),
    Story.emit(Provider.steerUpdated(bot, { status: "completed" })),
    Story.when(update("late rewrite", { revision: 2, replacement: revised })),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
    // Words sent to it now reach the bot and leave it closed.
    Story.when(types("after", "thanks", { revision: 2 })),
    Story.call(Provider.steerTurn, {
      threadId: bot,
      text: /already closed\]\nthanks$/,
    }),
    Story.succeed(Provider.steerTurn),
    Story.emit(Provider.steerUpdated(bot, { status: "completed" })),
    Story.emit(Provider.assistantMessage(bot, "Sent it.")),
    Story.emit(Provider.turnCompleted(bot)),
    item((found, status) => {
      assert.equal(status, "resolved");
      assert.equal(found.questions[0]?.forkRevision, 2);
      assert.equal(found.forkTalk?.messages.at(-1)?.text, "Sent it.");
      assert.isUndefined(found.forkTalk?.waitingSince);
    }),
  ),
);

it.effect.each([
  { who: "a bot", steps: opened },
  { who: "an ordinary thread", steps: openedInThread },
])("brings the item back with the words of $who when it did none of the three", ({ steps }) =>
  story(
    ...steps,
    Story.when(types("why", "why March?")),
    Story.turnStarts(bot),
    Story.emit(Provider.assistantMessage(bot, "He is in New York on the 19th.")),
    withBot,
    Story.when(act("too early", "return")),
    withBot,
    Story.emit(Provider.turnCompleted(bot)),
    back("replied"),
    said("user: why March?", "bot: He is in New York on the 19th."),
    item((found) => assert.equal(found.questions[0]?.forkRevision, 1)),
  ),
);

it.effect("brings the item back and says so when the user stops the bot", () =>
  story(
    ...opened,
    Story.when(types("why", "why March?")),
    Story.turnStarts(bot),
    Story.when(Thread.interrupt(bot)),
    ...Story.turnInterrupts(bot),
    back("unfinished"),
    said("user: why March?", "t3: stopped"),
  ),
);

it.effect("brings back words that wait in a queue the user stopped, and answers them later", () =>
  story(
    ...opened,
    Story.when(Thread.send(bot, "Sort my mail")),
    Story.turnStarts(bot),
    Story.when(types("why", "why March?", {}, true)),
    withBot,
    Story.when(Thread.stop(bot)),
    ...Story.turnInterrupts(bot),
    back("unfinished"),
    said("user: why March?", "t3: stopped"),
    Story.when(Thread.resumeQueue(bot)),
    Story.turnStarts(bot, /why March\?\n\n\[T3 Code: how to handle this\]/),
    Story.emit(Provider.assistantMessage(bot, "He is in New York on the 19th.")),
    Story.emit(Provider.turnCompleted(bot)),
    back("replied"),
    talk(({ messages }) => assert.equal(messages.at(-1)?.text, "He is in New York on the 19th.")),
  ),
);

it.effect.each([
  ["provider_error", "failed"],
  ["usage_limit", "limited"],
] as const)("brings the item back and says so when the run fails (%s)", ([failure, note]) =>
  story(
    ...opened,
    Story.when(types("why", "why March?")),
    Story.turnStarts(bot),
    Story.emit(Provider.turnFailed(bot, { message: "No", class: failure })),
    back("unfinished"),
    said("user: why March?", `t3: ${note}`),
  ),
);

it.effect("gives the item back to a bot whose failed run is tried again", () => {
  const retry: CommandBuilder = {
    _tag: "CommandBuilder",
    threadId: bot,
    label: "retry",
    build: Effect.fn("ForkInboxTalk.retry")(function* (ctx, threadId) {
      const failed = (yield* projectionOf(ctx.orchestrator, threadId)).runs.at(-1)!;
      return {
        type: "message.dispatch" as const,
        commandId: ctx.nextCommandId("retry"),
        threadId,
        messageId: MessageId.make(`fork-bot-retry:${failed.id}:1`),
        text: "Try again",
        attachments: [],
        dispatchMode: { type: "start_immediately" as const },
        createdBy: "agent" as const,
        creationSource: "server" as const,
      };
    }),
  };
  return story(
    ...opened,
    Story.when(types("why", "why March?")),
    Story.turnStarts(bot),
    Story.emit(Provider.turnFailed(bot, { message: "Overloaded" })),
    back("unfinished"),
    Story.when(retry),
    Story.turnStarts(bot),
    withBot,
    said("user: why March?"),
    Story.emit(Provider.assistantMessage(bot, "He is in New York on the 19th.")),
    Story.emit(Provider.turnCompleted(bot)),
    back("replied"),
    said("user: why March?", "bot: He is in New York on the 19th."),
  );
});

it.effect("does not leave an item with a bot that a restart cut off", () =>
  story(
    ...opened,
    Story.when(types("why", "why March?")),
    Story.turnStarts(bot),
    withBot,
    Story.reconcile("shutdown"),
    Story.reconcile("startup"),
    back("unfinished"),
    said("user: why March?", "t3: stopped"),
  ),
);

it.effect("follows the work a restart picks up again, to the bot's answer", () =>
  continuing(
    ...opened,
    Story.when(types("why", "why March?")),
    Story.turnStarts(bot),
    Story.reconcile("startup"),
    Story.turnStarts(bot),
    withBot,
    said("user: why March?"),
    Story.emit(Provider.assistantMessage(bot, "He is in New York on the 19th.")),
    Story.emit(Provider.turnCompleted(bot)),
    back("replied"),
    said("user: why March?", "bot: He is in New York on the 19th."),
  ),
);

it.effect("asks a reported item for the words typed on it, also after its wording changed", () => {
  const mix = {
    kind: "decide" as const,
    id: "mix",
    summary: "Pick the mix",
    question: "Which mix?",
    context: "One is shorter.",
  };
  const report = (question: string) =>
    does("report", (threadId, commandId) => ({
      type: "thread.bot.report",
      commandId,
      threadId,
      asks: 1,
      due: false,
      status: "Mixing",
      items: [{ ...mix, question }],
    }));
  return story(
    ...Story.runningTurn(bot, "Mix the album"),
    Story.when(becomesBot),
    Story.when(report("Which mix?")),
    Story.when(report("Which of the two mixes?")),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(
      types("mix", "is there a third?", {
        requestId: forkInboxItemRequestId(bot, mix),
        itemId: "mix",
      }),
    ),
    Story.turnStarts(bot, /still open\]\nis there a third\?\n\n\[T3 Code: how to handle this\]/),
    Story.projection(bot, (p) => {
      assert.deepEqual(p.thread.botReport?.items, []);
      const open = p.turnItems.filter((i) => i.type === "user_input_request");
      assert.lengthOf(open, 1);
      assert.ok(open[0]?.type === "user_input_request");
      assert.equal(open[0].questions[0]?.question, "Which of the two mixes?");
      assert.equal(open[0].forkTalk?.messages[0]?.text, "is there a third?");
      assert.isDefined(open[0].forkTalk?.waitingSince);
    }),
  );
});

it.effect("carries the exchange from a draft to the one that replaces it", () => {
  const draftKey = (name: string) => RuntimeRequestId.make(`comma-draft:${name}`);
  const saw = { draftId: "one", draftUpdatedAt: 1, text: "Hi" };
  const draft = (
    name: string,
    draftStatus: "open" | "superseded",
    text: string,
  ): CommandBuilder => ({
    _tag: "CommandBuilder",
    threadId: bot,
    label: `${name} ${draftStatus}`,
    build: Effect.fn("ForkInboxTalk.draft")(function* (ctx, threadId) {
      const p = yield* projectionOf(ctx.orchestrator, threadId);
      const existing = p.turnItems.find((i) => i.id === `comma-draft:${name}`);
      return {
        type: "comma_draft.record" as const,
        commandId: ctx.nextCommandId(name),
        threadId,
        runId: existing?.runId ?? p.runs.at(-1)!.id,
        nodeId: existing?.nodeId ?? NodeId.make(p.runs.at(-1)!.rootNodeId!),
        turnItemId: TurnItemId.make(`comma-draft:${name}`),
        conversationId: "baptiste",
        draftId: name,
        draftUpdatedAt: 1,
        platform: "gmail" as const,
        recipientName: "Baptiste",
        recipientAddress: "b@example.com",
        text,
        attachments: [],
        url: "https://comma.example/c/baptiste",
        draftStatus,
      } as never;
    }),
  });
  const card = (
    name: string,
    check: (item: Extract<OrchestrationV2TurnItem, { type: "comma_draft" }>) => void,
  ) =>
    Story.projection(bot, (p) => {
      const found = p.turnItems.find((i) => i.id === `comma-draft:${name}`);
      assert.ok(found?.type === "comma_draft");
      check(found);
    });
  const replaced = (from: string, to: string, text: string) => [
    Story.when(draft(from, "superseded", "Hi")),
    Story.when(draft(to, "open", text)),
  ];
  return story(
    ...Story.runningTurn(bot, "Answer Baptiste"),
    Story.when(becomesBot),
    Story.when(draft("one", "open", "Hi")),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(types("offer", "offer another show", { requestId: draftKey("one"), draft: saw })),
    Story.turnStarts(
      bot,
      told(
        `[Inbox reply · Email Baptiste · v1 · comma-draft:one · still open]\noffer another show`,
      ),
    ),
    // It has to know which show first, so the draft is a question until that is answered.
    Story.when(
      update(
        "which",
        { revision: 1, replacement: asked, reply: "Two are announced." },
        draftKey("one"),
      ),
    ),
    card("one", (found) => {
      // What was on screen stays with the words, since a go-ahead is about that text only.
      assert.deepEqual(found.forkTalk?.messages[0]?.draft, saw);
      assert.equal(found.forkQuestion?.question, asked.question);
      assert.equal(found.forkTalk?.news, "changed");
    }),
    Story.when(types("pick", "Yes", { requestId: draftKey("one") })),
    Story.call(Provider.steerTurn, { threadId: bot }),
    Story.succeed(Provider.steerTurn),
    Story.emit(Provider.steerUpdated(bot, { status: "completed" })),
    ...replaced("one", "two", "Hi, October 30?"),
    card("two", (found) => {
      assert.isUndefined(found.forkQuestion);
      assert.equal(found.forkTalk?.id, "comma-draft:one");
      assert.equal(found.forkTalk?.news, "changed");
      assert.isUndefined(found.forkTalk?.waitingSince);
      assert.deepEqual(
        found.forkTalk?.drafts?.map(({ text }) => text),
        ["Hi"],
      );
    }),
    Story.emit(Provider.assistantMessage(bot, "It names October 30.")),
    Story.emit(Provider.turnCompleted(bot)),
    card("two", (found) =>
      assert.deepEqual(
        found.forkTalk?.messages.map(({ text }) => text),
        ["offer another show", "Two are announced.", "Yes", "It names October 30."],
      ),
    ),
    // A phone that still shows the first card reaches the second, with an edit it had not saved.
    Story.when(
      types("call", "hold off, I'll call", {
        requestId: draftKey("one"),
        draftText: "Hey B",
        draft: { ...saw, text: "Hey B" },
      }),
    ),
    Story.turnStarts(
      bot,
      /v2 · comma-draft:two · written about v1 · still open\]\nhold off, I'll call\n\n\[T3 Code: the user edited the draft\..+\]\nHey B\n\n\[T3 Code: how to handle this\]/,
    ),
    Story.when(update("settle", { revision: 2, settledAs: "You'll call him" }, draftKey("two"))),
    card("two", (found) => {
      assert.isUndefined(found.forkTalk?.messages.at(-1)?.draft);
      assert.equal(found.forkSettledAs, "You'll call him");
      // Settled is not discarded. The draft stays in Comma, unsent.
      assert.equal(found.draftStatus, "open");
    }),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(types("undo", "", { requestId: draftKey("two"), undo: true })),
    Story.turnStarts(bot, /Stop acting on it/),
    card("two", (found) => assert.isUndefined(found.forkSettledAs)),
  );
});

const HEAD = "0d4b0f79e2ce58761c0da328051489be04fa6254";
const review = {
  title: "Merge the approval reminder",
  header: "ENG-1",
  question: "Merge the approval reminder?",
  context: "It nudges approvers once a day.",
  options: [],
  pullRequest: { repository: "acme/app", number: 412, ships: [] },
};
const reviewed = [
  ...Story.runningTurn(bot, "Ship the reminder"),
  Story.when(becomesBot),
  Story.when(record("ask", { type: "ask", questions: [review] }, ASK)),
  Story.emit(Provider.turnCompleted(bot)),
];
/** An ordinary answer, after the transport asked the host about its pull request. */
const answers = (label: string, answer: string, by: "user" | "agent" = "user") =>
  does(label, (threadId, commandId) => ({
    type: "runtime-request.respond",
    commandId,
    threadId,
    requestId: key,
    answers: { "decision-1": answer },
    createdBy: by,
    creationSource: "web",
  }));
const lands = (label: string, endedAs: "merged" | "closed", changedFiles?: string[]) =>
  does(label, (threadId, commandId) => ({
    type: "fork.inbox.act",
    commandId,
    threadId,
    change: {
      type: "landed",
      requestId: key,
      endedAs,
      ...(changedFiles ? { landedSha: HEAD, changedFiles } : {}),
    },
  }));
const checked = Effect.provideService(LandingHeadChecked, {
  headSha: HEAD,
  prints: { "mail.ts": "0a1b" },
});
const approved = (rest: object = { prints: { "mail.ts": "0a1b" } }) =>
  item((found, status) => {
    assert.equal(status, "resolved");
    assert.equal(found.status, "completed");
    assert.equal(found.forkResolvedBy, "user");
    // The user sees what they picked. The rest is for its agent.
    assert.deepEqual(found.questionAnswer?.answers, { "decision-1": "Ship it" });
    assert.deepEqual(found.forkLanding, {
      number: 412,
      headSha: HEAD,
      ...rest,
    });
  });

it.effect("ships one version, once, and hands the landing to its agent", () =>
  story(
    ...reviewed,
    item((found) =>
      assert.deepEqual(
        found.questions[0]?.options.map(({ label }) => label),
        ["Ship it", "Not yet"],
      ),
    ),
    // Picked while the bot is still at work on what was typed.
    Story.when(types("typed", "does it email twice?")),
    Story.turnStarts(bot),
    Story.when(answers("agent", "Ship it", "agent")),
    Story.rejected("OrchestratorDispatchError", /Only the user/),
    withBot,
    Story.when(answers("mac", "Ship it")),
    Story.call(Provider.steerTurn, {
      threadId: bot,
      text: new RegExp(
        `^\\[Approved · ENG-1 · v1 · ${key}\\]\\nMerge the approval reminder\\?\\nApproved #412 at ${HEAD}\\.\\nT3 merged nothing\\.[\\s\\S]+\\nTheir choice:\\nShip it$`,
      ),
    }),
    Story.succeed(Provider.steerTurn),
    Story.emit(Provider.steerUpdated(bot, { status: "completed" })),
    approved(),
    Story.when(answers("phone", "Ship it")),
    Story.rejected("OrchestratorDispatchError", /is resolved/),
    // The bot's answer to the typed words comes too late to open it again.
    Story.when(update("late rewrite", { revision: 1, replacement: review, reply: "No." })),
    Story.rejected("OrchestratorDispatchError", /say in since what changed/),
    Story.emit(Provider.assistantMessage(bot, "Landing it now.")),
    Story.emit(Provider.turnCompleted(bot)),
    approved(),
    // Its landing asks nothing and tells the bot nothing.
    Story.when(lands("landed", "merged", ["mail.ts"])),
    approved({ endedAs: "merged", landedSha: HEAD, changedFiles: ["mail.ts"] }),
    Story.when(lands("landed again", "closed")),
    approved({ endedAs: "merged", landedSha: HEAD, changedFiles: ["mail.ts"] }),
    Story.when(
      does("take back", (threadId, commandId) => ({
        type: "fork.inbox.act",
        commandId,
        threadId,
        change: { type: "reopen", requestId: key },
      })),
    ),
    Story.rejected("OrchestratorDispatchError", /no longer be taken back/),
  ).pipe(checked),
);

it.effect("never takes words for an approval, or one whose head nobody checked", () =>
  story(
    ...reviewed,
    Story.when(answers("unchecked", "Ship it")),
    Story.rejected("OrchestratorDispatchError", /Could not check/),
    Story.when(types("typed", "approved, land it")),
    Story.turnStarts(bot, /still open\]\napproved, land it/),
    Story.emit(Provider.assistantMessage(bot, "Pick Ship it when you are ready.")),
    Story.emit(Provider.turnCompleted(bot)),
    item((found) => assert.isUndefined(found.forkLanding)),
    // An app from before typed replies answers with them.
    Story.when(
      Thread.respond(bot, key, { answers: { "decision-1": `Approved 412@${HEAD} to land` } }),
    ),
    Story.turnStarts(bot, /^\[Inbox answer, not an approval · ENG-1/),
    item((found) => assert.isUndefined(found.forkLanding)),
  ),
);

it.effect("ships only by an option its agent said ships", () => {
  const close = { label: "Close it", description: "Another change does this already." };
  const now = { label: "Ship it anyway", description: "Live tonight." };
  const asks = (ships: string[]) => ({
    ...review,
    options: [close, now],
    pullRequest: { ...review.pullRequest, ships },
  });
  const offered = (...labels: string[]) =>
    item((found) =>
      assert.deepEqual(
        found.questions[0]?.options.map(({ label }) => label),
        labels,
      ),
    );
  return story(
    ...reviewed,
    Story.when(types("typed", "does the digest send this too?")),
    Story.turnStarts(bot),
    Story.when(update("unknown", { revision: 1, replacement: asks(["Merge it"]) })),
    Story.rejected("OrchestratorDispatchError", /does not offer/),
    Story.when(update("either", { revision: 1, replacement: asks([now.label]) })),
    offered("Close it", "Ship it anyway", "Not yet"),
    // Its bot leaves the pull request out and asks something else, so no answer may merge it.
    Story.when(
      update("other question", {
        revision: 2,
        replacement: {
          header: "ENG-1",
          question: "When should the email go out?",
          context: "Approvers get it once a day.",
          options: [
            { label: "Mornings", description: "At 9." },
            { label: "Evenings", description: "At 5." },
          ],
        },
      }),
    ),
    offered("Mornings", "Evenings"),
    item((found) => assert.isUndefined(found.questions[0]?.forkFacts?.pullRequest)),
    Story.when(update("back to it", { revision: 3, replacement: asks([now.label]) })),
    Story.when(Thread.respond(bot, key, { answers: { "decision-4": "Close it" } })),
    Story.call(Provider.steerTurn, {
      threadId: bot,
      text: /^\[Inbox answer, not an approval · ENG-1[\s\S]*\nClose it$/,
    }),
    Story.succeed(Provider.steerTurn),
    Story.emit(Provider.steerUpdated(bot, { status: "completed" })),
    item((found) => assert.isUndefined(found.forkLanding)),
    Story.emit(Provider.assistantMessage(bot, "Closed.")),
    Story.emit(Provider.turnCompleted(bot)),
  ).pipe(checked);
});

it.effect("keeps the review through a rewrite, and settles once when the merge comes first", () =>
  story(
    ...reviewed,
    Story.when(types("typed", "say who gets it")),
    Story.turnStarts(bot),
    Story.when(
      update("rewrite", {
        revision: 1,
        replacement: {
          ...review,
          context: "Approvers get it once a day.",
          pullRequest: undefined,
        },
        reply: "It says so now.",
      }),
    ),
    item((found) =>
      assert.deepEqual(found.questions[0]?.forkFacts?.pullRequest, {
        ...review.pullRequest,
        ships: ["Ship it"],
      }),
    ),
    Story.when(types("more", "and when")),
    Story.call(Provider.steerTurn, { threadId: bot }),
    Story.succeed(Provider.steerTurn),
    Story.emit(Provider.steerUpdated(bot, { status: "completed" })),
    // Somebody merged it on GitHub while the bot was at work.
    Story.when(
      does("merged", (threadId, commandId) => ({
        type: "runtime-request.respond",
        commandId,
        threadId,
        requestId: key,
        answers: {
          "decision-2": forkPullRequestEnding({ state: "merged", number: 412, headSha: HEAD }),
        },
        createdBy: "system",
        creationSource: "server",
      })),
    ),
    Story.call(Provider.steerTurn, { threadId: bot, text: /Merged #412 at 0d4b0f7\./ }),
    Story.succeed(Provider.steerTurn),
    Story.emit(Provider.steerUpdated(bot, { status: "completed" })),
    Story.when(answers("late", "Ship it")),
    Story.rejected("OrchestratorDispatchError", /is resolved/),
    Story.when(update("late rewrite", { revision: 2, replacement: review })),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
    Story.emit(Provider.assistantMessage(bot, "It is in.")),
    Story.emit(Provider.turnCompleted(bot)),
    item((found, status) => {
      assert.equal(status, "resolved");
      assert.isUndefined(found.forkLanding);
      assert.equal(found.forkResolvedBy, "system");
    }),
    Story.when(lands("not approved", "merged")),
    item((found) => assert.isUndefined(found.forkLanding)),
  ).pipe(checked),
);

it.effect(
  "brings an approved pull request back once, as the same decision with what changed",
  () => {
    const since = "Main now sends this email too, so approvers would get two.";
    const back = {
      ...review,
      context: "Someone else merged a reminder this morning.",
      pullRequest: { ...review.pullRequest, since },
    };
    const again = RuntimeRequestId.make("fork:inbox:back:0");
    return story(
      ...reviewed,
      Story.when(update("too early", { revision: 1, replacement: back })),
      Story.rejected("OrchestratorDispatchError", /no longer running|bringing back/),
      Story.when(answers("mac", "Ship it")),
      Story.turnStarts(bot, /^\[Approved · ENG-1/),
      Story.when(update("no reason", { revision: 1, replacement: review })),
      Story.rejected("OrchestratorDispatchError", /say in since what changed/),
      Story.when(
        record(
          "back",
          { type: "update", requestId: key, revision: 1, replacement: back },
          CommandId.make("back"),
        ),
      ),
      item((found) => assert.equal(found.forkReopenedAs, again)),
      item((found, status) => {
        assert.equal(status, "pending");
        assert.equal(found.questions[0]?.forkRevision, 1);
        assert.equal(
          found.questions[0]?.forkContext,
          `**Since your approval:** ${since}\n\n${back.context}`,
        );
        assert.isUndefined(found.forkLanding);
      }, again),
      // It can still be rewritten while it waits, with what changed kept up to date.
      Story.when(
        update(
          "back, said better",
          {
            revision: 1,
            replacement: {
              ...back,
              pullRequest: { ...back.pullRequest, since: "Approvers would get two emails." },
            },
          },
          again,
        ),
      ),
      item((found) => {
        const [asked] = found.questions;
        assert.equal(asked?.forkRevision, 2);
        assert.equal(asked?.forkFacts?.pullRequest?.since, "Approvers would get two emails.");
      }, again),
      Story.when(update("back twice", { revision: 1, replacement: back })),
      Story.rejected("OrchestratorDispatchError", /changed or closed/),
      Story.emit(Provider.turnCompleted(bot)),
    ).pipe(checked);
  },
);
