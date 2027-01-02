import { assert, it } from "@effect/vitest";
import { CommandId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ForkInboxCommand, forkInboxRequestId } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2Command,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { Provider, Story, Thread } from "../testkit/story/Story.ts";
import type { CommandBuilder } from "../testkit/story/ThreadCommands.ts";

const story = Story.make({
  name: "fork-inbox-payment",
  forkBots: true,
  continueThreadsAfterServerUpdate: false,
});
const bot = Thread.ref("books");
const ASK = CommandId.make("ask");
const key = forkInboxRequestId(ASK, 0);

const does = (
  label: string,
  build: (threadId: ThreadId, commandId: CommandId) => OrchestrationV2Command | ForkInboxCommand,
): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: bot,
  label,
  build: (ctx, tid) => Effect.succeed(build(tid, ctx.nextCommandId(label)) as never),
});
const record = (label: string, change: ForkInboxCommand["change"], id?: CommandId) =>
  does(label, (threadId, commandId) => ({
    type: "fork.inbox.record",
    commandId: id ?? commandId,
    threadId,
    session: `mcp-test:${threadId}`,
    change,
  }));
const payment = {
  payee: "Juniper Paper Co.",
  amount: "462.50",
  currency: "USD",
  for: "250 sheets of cotton rag",
  method: "PayPal",
  to: "orders@juniper.example",
  payeeDetails: "known" as const,
};
const asked = {
  header: "Paper invoice",
  question: "Pay the paper invoice?",
  context: "It matches the quote.",
  options: [
    { label: "Yes, pay it", description: "Goes out today." },
    { label: "Ask for more time", description: "Draft a note." },
  ],
  payment,
};
const ask = (label: string, change: object, id?: CommandId) =>
  Story.when(record(label, { type: "ask", questions: [{ ...asked, ...change }] }, id));
const answer = (label: string, questionId: string, said: string) =>
  does(label, (threadId, commandId) => ({
    type: "runtime-request.respond",
    commandId,
    threadId,
    requestId: key,
    createdBy: "user",
    creationSource: "web",
    answers: { [questionId]: said },
  }));
type Question = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
const item = (check: (item: Question) => void) =>
  Story.projection(bot, (p) => {
    const found = p.turnItems.find((i) => i.type === "user_input_request" && i.requestId === key);
    assert.ok(found?.type === "user_input_request");
    check(found);
  });
const labels = (found: Question) => found.questions[0]!.options.map(({ label }) => label);

it.effect("pays only the amount that is saved when the user presses it", () =>
  story(
    ...Story.runningTurn(bot, "Pay the invoice"),
    ask("other amount", {
      options: [{ label: "Pay $46.25 now", description: "Less." }],
    }),
    Story.rejected("OrchestratorDispatchError", /another amount/),
    ask("whole account", { payment: { ...payment, to: "Account 000123456789" } }),
    Story.rejected("OrchestratorDispatchError", /full card or account number/),
    ask("ask", {}, ASK),
    item((found) => {
      // The bot's own yes is the same answer, so there is one.
      assert.deepEqual(labels(found), ["Pay $462.50 now", "Ask for more time"]);
      assert.equal(found.questions[0]?.forkFacts?.category, "payment");
      // Older apps show only the text.
      assert.include(found.questions[0]?.forkContext, "Juniper Paper Co., $462.50");
    }),
    Story.when(
      record("dearer", {
        type: "update",
        requestId: key,
        revision: 1,
        replacement: {
          ...asked,
          payment: {
            ...payment,
            amount: "500",
            payeeDetails: "changed",
            payeeNote: "A new PayPal address came by email.",
          },
        },
      }),
    ),
    item((found) => {
      // Where the money goes changed, so paying is never the first thing to press.
      assert.deepEqual(labels(found), ["Ask for more time", "Pay $500 now"]);
      assert.include(found.questions[0]?.forkContext, "**Changed details:** A new PayPal address");
      assert.notInclude(found.questions[0]?.forkContext, "462.50");
    }),
    Story.when(answer("stale press", "decision-1", "Pay $462.50 now")),
    Story.rejected("OrchestratorDispatchError", /question/i),
    item((found) => assert.equal(found.status, "waiting")),
    Story.emit(Provider.turnCompleted(bot)),
  ),
);
