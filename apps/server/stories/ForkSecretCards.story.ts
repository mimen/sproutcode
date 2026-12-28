import { assert, it } from "@effect/vitest";
import { CommandId, RuntimeRequestId, type TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  forkSecretAnswerMessageId,
  type ForkSecretCardAsk,
  type ForkSecretCardCommand,
  forkSecretCardId,
} from "@t3tools/contracts/forkSecretCards";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { Provider, Story, Thread } from "../testkit/story/Story.ts";
import type { CommandBuilder } from "../testkit/story/ThreadCommands.ts";

const story = Story.make({ name: "fork-secret-cards", continueThreadsAfterServerUpdate: false });
const threadId = Thread.ref("lanterns");

let sent = 0;
const change = (
  turnItemId: TurnItemId,
  make: (session: string) => ForkSecretCardCommand["change"],
): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId,
  label: "fork.secret-card.record",
  build: (_ctx, tid) =>
    Effect.succeed({
      type: "fork.secret-card.record" as const,
      threadId: tid,
      commandId: CommandId.make(`secret-card-test:${++sent}`),
      turnItemId,
      change: make(`mcp-test:${tid}`),
    }),
});
const ask = (id: TurnItemId, card: Partial<ForkSecretCardAsk> & { readonly label: string }) =>
  change(id, (session) => ({
    type: "ask",
    session,
    card: { reason: "To print labels.", ...card },
  }));
const answer = (id: TurnItemId, secretStatus: "saved" | "declined" = "saved", revision = 1) =>
  change(id, () => ({
    type: "answer",
    revision,
    secretStatus,
    wake: `[Secret ${secretStatus} · Printer key · ${id}]`,
  }));

const printer = forkSecretCardId("printer");
const courier = forkSecretCardId("courier");
const card = (p: OrchestrationV2ThreadProjection, id: TurnItemId) => {
  const item = p.turnItems.find((candidate) => candidate.id === id);
  assert.ok(item?.type === "secret_request");
  return item;
};
const statuses = (p: OrchestrationV2ThreadProjection) =>
  p.turnItems.flatMap((item) => (item.type === "secret_request" ? [item.secretStatus] : []));

it.effect("a card outlives its turn, Stop and a restart, and its answer wakes the agent", () =>
  story(
    Story.runningTurn(threadId, "Print the labels"),
    Story.when(ask(printer, { label: "Printer key" })),
    Story.when(ask(courier, { label: "Courier login" })),
    // What the user types to the agent, or answers elsewhere, is no answer to a card.
    Story.when(Thread.steer(threadId, "Use the small labels")),
    Story.call(Provider.steerTurn, { threadId }),
    Story.succeed(Provider.steerTurn),
    // The server restarts mid-turn, which cuts the run that asked.
    Story.reconcile("startup"),
    Story.projection(threadId, (p) => {
      assert.notEqual(p.runs[0]?.status, "running");
      assert.deepEqual(statuses(p), ["pending", "pending"]);
    }),
    // The thread list still says that the thread waits for the user.
    Story.shell(threadId, (shell) => {
      assert.include([printer, courier].map(String), String(shell.pendingRuntimeRequest?.id));
      assert.isFalse(shell.pendingRuntimeRequest?.blocking);
    }),
    Story.when(answer(printer)),
    Story.turnStarts(threadId),
    Story.projection(threadId, (p) => {
      assert.equal(card(p, printer).secretStatus, "saved");
      assert.equal(card(p, courier).secretStatus, "pending");
      assert.lengthOf(
        p.messages.filter((m) => m.id === forkSecretAnswerMessageId(printer)),
        1,
      );
    }),
    Story.when(answer(printer)),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
    // A decline reaches the turn that is already running, and leaves nothing else changed.
    Story.when(answer(courier, "declined")),
    Story.call(Provider.steerTurn, { threadId }),
    Story.succeed(Provider.steerTurn),
    Story.projection(threadId, (p) => assert.deepEqual(statuses(p), ["saved", "declined"])),
  ),
);

it.effect("asking for the same thing revises the open card, and an old answer is refused", () =>
  story(
    Story.runningTurn(threadId, "Print the labels"),
    Story.when(ask(printer, { label: "Printer key" })),
    Story.when(ask(forkSecretCardId("again"), { label: " printer  KEY", delivery: "file" })),
    Story.when(ask(courier, { label: "Courier login" })),
    Story.projection(threadId, (p) => {
      assert.deepEqual(statuses(p), ["pending", "pending"]);
      assert.equal(card(p, printer).forkRevision, 2);
      assert.equal(card(p, printer).delivery, "file");
    }),
    Story.when(answer(printer, "saved", 1)),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
    Story.when(change(printer, (session) => ({ type: "withdraw", session, revision: 2 }))),
    Story.projection(threadId, (p) => {
      assert.deepEqual(statuses(p), ["cancelled", "pending"]);
      assert.lengthOf(
        p.messages.filter((m) => m.id.startsWith("async-answer:")),
        0,
      );
    }),
  ),
);

it.effect("a snoozed card stays answerable, and archiving its thread closes it for good", () =>
  story(
    Story.runningTurn(threadId, "Print the labels"),
    Story.when(ask(printer, { label: "Printer key" })),
    Story.emit(Provider.turnCompleted(threadId)),
    Story.when({
      _tag: "CommandBuilder",
      threadId,
      label: "snooze",
      build: (_ctx, tid) =>
        Effect.succeed({
          type: "thread.user-input.snooze" as const,
          commandId: CommandId.make("snooze-printer"),
          threadId: tid,
          requestId: RuntimeRequestId.make(printer),
          revision: 1,
          snoozedUntil: "2999-01-01T09:00:00.000Z",
        }),
    }),
    Story.projection(threadId, (p) => {
      assert.equal(card(p, printer).forkSnoozedUntil, "2999-01-01T09:00:00.000Z");
      assert.equal(card(p, printer).secretStatus, "pending");
    }),
    Story.when(Thread.archive(threadId)),
    Story.call(Provider.unloadThread, { threadId }),
    Story.succeed(Provider.unloadThread),
    Story.projection(threadId, (p) => assert.deepEqual(statuses(p), ["cancelled"])),
    Story.when(Thread.unarchive(threadId)),
    Story.when(answer(printer)),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
  ),
);

const continuing = Story.make({
  name: "fork-secret-cards-on",
  continueThreadsAfterServerUpdate: true,
});
it.effect("a turn cut by a restart goes on while its card stays open", () =>
  continuing(
    Story.runningTurn(threadId, "Print the labels"),
    Story.when(ask(printer, { label: "Printer key" })),
    Story.reconcile("startup"),
    Story.turnStarts(threadId),
    Story.projection(threadId, (p) => assert.deepEqual(statuses(p), ["pending"])),
  ),
);
