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
/** With the fork's own jobs, which let go of a card once the turn that had it is over. */
const accessStory = Story.make({
  name: "fork-access-cards",
  continueThreadsAfterServerUpdate: false,
  forkBots: true,
});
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

it.effect("one sign-in stays one card through its steps, and never hangs on its agent", () =>
  accessStory(
    Story.runningTurn(threadId, "Update the box office page"),
    Story.when(
      ask(printer, {
        label: "Google",
        reason: "boxoffice@afterhours.example",
        access: { saveIn: ["Agents vault"] },
      }),
    ),
    Story.when(
      change(printer, () => ({
        type: "answer",
        revision: 1,
        secretStatus: "saved",
        choices: [["", "once"]],
        handed: true,
        wake: "[Secret saved · Google]",
      })),
    ),
    Story.call(Provider.steerTurn, { threadId }),
    Story.succeed(Provider.steerTurn),
    // Answered, it stays open and shows that the agent has it.
    Story.projection(threadId, (p) => {
      const { forkAccess, forkRevision, secretStatus } = card(p, printer);
      assert.equal(secretStatus, "pending");
      assert.equal(forkRevision, 2);
      assert.isDefined(forkAccess?.waiting);
      assert.deepEqual(forkAccess?.saveIn, ["once", "Agents vault"]);
    }),
    // The next step changes the same card, whatever the retry key or words.
    Story.when(
      change(printer, (session) => ({
        type: "ask",
        session,
        change: true,
        card: {
          label: "Google",
          reason: "boxoffice@afterhours.example",
          access: { enter: "code" },
        },
      })),
    ),
    Story.when(answer(printer, "saved", 3)),
    Story.call(Provider.steerTurn, { threadId }),
    Story.succeed(Provider.steerTurn),
    Story.projection(threadId, (p) => {
      assert.lengthOf(statuses(p), 1);
      assert.equal(card(p, printer).forkAccess?.enter, "code");
      assert.isUndefined(card(p, printer).forkAccess?.saveIn);
      // Each answer reached the agent as its own message.
      assert.lengthOf(
        p.messages.filter((m) => m.id.startsWith("async-answer:")),
        2,
      );
    }),
    // The agent ends its turn without saying how it went.
    Story.emit(Provider.turnCompleted(threadId)),
    Story.projection(threadId, (p) => {
      const { forkAccess, secretStatus } = card(p, printer);
      assert.equal(secretStatus, "pending");
      assert.isUndefined(forkAccess?.waiting);
      assert.isTrue(forkAccess?.released);
    }),
    // Another account of the same service is not this sign-in.
    Story.when(Thread.send(threadId, "Now the other account")),
    Story.turnStarts(threadId),
    Story.when(ask(courier, { label: "Google", reason: "tickets@afterhours.example", access: {} })),
    Story.projection(threadId, (p) => assert.deepEqual(statuses(p), ["pending", "pending"])),
    Story.when(
      change(printer, (session) => ({
        type: "withdraw",
        session,
        revision: 5,
        done: "Signed in",
      })),
    ),
    Story.projection(threadId, (p) => {
      assert.deepEqual(statuses(p), ["saved", "pending"]);
      assert.equal(card(p, printer).forkAccess?.done, "Signed in");
    }),
    Story.when(
      change(printer, (session) => ({
        type: "ask",
        session,
        change: true,
        card: { label: "Google", reason: "To print labels.", access: { error: "No." } },
      })),
    ),
    Story.rejected("OrchestratorDispatchError", /no longer open/),
  ),
);

it.effect("a value nobody confirmed stops asking, and either side can take the card up again", () =>
  accessStory(
    Story.runningTurn(threadId, "Print the labels"),
    Story.when(ask(printer, { label: "Printer key", access: { saveIn: ["Agents vault"] } })),
    Story.when(
      change(printer, () => ({
        type: "answer",
        revision: 1,
        secretStatus: "saved",
        handed: true,
        wake: "[Secret saved · Printer key]",
      })),
    ),
    Story.call(Provider.steerTurn, { threadId }),
    Story.succeed(Provider.steerTurn),
    // What the agent does with the value is no new step.
    Story.when(
      change(printer, (session) => ({
        type: "ask",
        session,
        change: true,
        card: {
          label: "Printer key",
          reason: "To print labels.",
          access: { waiting: "Trying it" },
        },
      })),
    ),
    Story.emit(Provider.turnCompleted(threadId)),
    Story.projection(threadId, (p) => {
      const item = card(p, printer);
      assert.equal(item.secretStatus, "cancelled");
      assert.isTrue(item.forkAccess?.unconfirmed);
      assert.deepEqual(item.forkAccess?.saveIn, ["Agents vault"]);
    }),
    Story.shell(threadId, (shell) => assert.isNull(shell.pendingRuntimeRequest)),
    // The user tries again: the card asks, and nobody is woken for that.
    Story.when(change(printer, () => ({ type: "reopen", revision: 4 }))),
    Story.projection(threadId, (p) => {
      const item = card(p, printer);
      assert.equal(item.secretStatus, "pending");
      assert.isUndefined(item.forkAccess?.unconfirmed);
      assert.lengthOf(p.runs, 1);
    }),
    Story.when(change(printer, () => ({ type: "reopen", revision: 5 }))),
    Story.rejected("OrchestratorDispatchError", /changed or closed/),
    Story.when(
      change(printer, () => ({
        type: "answer",
        revision: 5,
        secretStatus: "saved",
        handed: true,
        wake: "[Secret saved · Printer key]",
      })),
    ),
    Story.turnStarts(threadId),
    Story.emit(Provider.turnCompleted(threadId)),
    Story.projection(threadId, (p) => assert.deepEqual(statuses(p), ["cancelled"])),
    // The agent says later how it went.
    Story.when(Thread.send(threadId, "Did the key work?")),
    Story.turnStarts(threadId),
    Story.when(
      change(printer, (session) => ({ type: "withdraw", session, revision: 7, done: "Printed" })),
    ),
    Story.projection(threadId, (p) => {
      const item = card(p, printer);
      assert.equal(item.secretStatus, "saved");
      assert.equal(item.forkAccess?.done, "Printed");
      assert.isUndefined(item.forkAccess?.unconfirmed);
    }),
  ),
);

const press = change(printer, () => ({
  type: "answer",
  revision: 1,
  secretStatus: "saved",
  wake: "[Access pressed · Printer key]",
}));
const usableAgain = Story.projection(threadId, (p) => {
  const { forkAccess, secretStatus } = card(p, printer);
  assert.equal(secretStatus, "pending");
  assert.isUndefined(forkAccess?.waiting);
  assert.isTrue(forkAccess?.released);
});

it.effect("a card answered while its turn still runs is let go once the last turn ends", () =>
  accessStory(
    Story.runningTurn(threadId, "Print the labels"),
    Story.when(ask(printer, { label: "Printer key", access: { enter: "none" } })),
    Story.when(press),
    Story.call(Provider.steerTurn, { threadId }),
    Story.succeed(Provider.steerTurn),
    // Another turn is next, so the end of this one is too early to let go.
    Story.when(Thread.queue(threadId, "And the envelopes")),
    Story.emit(Provider.turnCompleted(threadId)),
    Story.turnStarts(threadId),
    Story.projection(threadId, (p) => assert.isDefined(card(p, printer).forkAccess?.waiting)),
    Story.emit(Provider.turnCompleted(threadId)),
    usableAgain,
  ),
);

it.effect("a card answered just after its turn ended is let go once the turn it woke ends", () =>
  accessStory(
    Story.runningTurn(threadId, "Print the labels"),
    Story.when(ask(printer, { label: "Printer key", access: { enter: "none" } })),
    Story.emit(Provider.turnCompleted(threadId)),
    Story.when(press),
    Story.turnStarts(threadId),
    Story.projection(threadId, (p) => assert.isDefined(card(p, printer).forkAccess?.waiting)),
    Story.emit(Provider.turnCompleted(threadId)),
    usableAgain,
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

it.effect(
  "a card moves its thread's row while the turn goes on, and an ordinary step does not",
  () =>
    Effect.suspend(() => {
      const stamps: Array<string | undefined> = [];
      const note = Story.shell(threadId, (shell) => void stamps.push(shell.inboxStamp));
      const look = (access: ForkSecretCardAsk["access"]) =>
        change(printer, (session) => ({
          type: "ask",
          session,
          change: true,
          card: { label: "Printer key", reason: "To print labels.", access },
        }));
      return accessStory(
        Story.runningTurn(threadId, "Print the labels"),
        note,
        Story.when(ask(printer, { label: "Printer key", access: { enter: "none" } })),
        note,
        Story.advance("1 second"),
        Story.when(press),
        Story.call(Provider.steerTurn, { threadId }),
        Story.succeed(Provider.steerTurn),
        note,
        Story.advance("1 second"),
        note,
        // A number to tap, then an error.
        Story.when(look({ enter: "none", show: { label: "Tap this number", number: "58" } })),
        note,
        Story.advance("1 second"),
        Story.when(look({ error: "That did not work." })),
        note,
        Story.when(
          change(printer, (session) => ({
            type: "withdraw",
            session,
            revision: 4,
            done: "Printed",
          })),
        ),
        note,
        Story.shell(threadId, (shell) => {
          assert.equal(shell.status, "running");
          const [before, asked, pressed, waited, number, error, closed] = stamps;
          assert.isUndefined(before);
          assert.isUndefined(closed);
          assert.equal(waited, pressed);
          assert.equal(new Set([asked, pressed, number, error]).size, 4);
        }),
      );
    }),
);

it.effect("a press that waited for no turn when the server stopped still reaches the agent", () =>
  Story.make({ name: "fork-access-stop", continueThreadsAfterServerUpdate: true, forkBots: true })(
    Story.runningTurn(threadId, "Print the labels"),
    Story.when(ask(printer, { label: "Printer key", access: { enter: "none" } })),
    Story.emit(Provider.turnCompleted(threadId)),
    Story.when(Thread.send(threadId, "And the envelopes")),
    Story.call(Provider.startTurn, { threadId }),
    Story.when(press),
    Story.reconcile("shutdown", { abortInFlightCalls: true }),
    Story.reconcile("startup"),
    Story.turnStarts(threadId, /Access pressed/),
    Story.emit(Provider.turnCompleted(threadId)),
  ),
);
