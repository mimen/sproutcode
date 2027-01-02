// What the fork adds to Orchestrator.ts, behind one import there.
import {
  endForkBotChat,
  isForkBotChatMessage,
  isForkBotChatting,
  startForkBotChat,
} from "@t3tools/contracts/forkBots";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2Command,
  OrchestrationV2ConversationMessage,
  OrchestrationV2DomainEvent,
  OrchestrationV2ServerCommand,
} from "@t3tools/contracts/orchestrationV2";
import { isForkSecretCardId } from "@t3tools/contracts/forkSecretCards";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { recordCommaDraft, type ProviderTurnForRun } from "./ForkCommaDraftRecord.ts";
import { recordInbox, settleBotReply, snoozeInbox } from "./ForkInbox.ts";
import { actOnInbox } from "./ForkInboxAct.ts";
import { sendInboxTalk } from "./ForkInboxTalk.ts";
import { cardWake, recordSecretCard, snoozeSecretCard } from "./ForkSecretCards.ts";
import { recordTitleCheck } from "./ForkTitleDrift.ts";
import { isForkUpdateKey, sendUpdateTalk } from "./ForkUpdateTalk.ts";
import {
  OrchestratorCommandRejectedError,
  type OrchestratorDispatchError,
} from "./Orchestrator.ts";
import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";
import type { ProviderSessionManagerV2Shape } from "./ProviderSessionManager.ts";

export { isForkInboxAnswer } from "@t3tools/contracts/forkInbox";
export {
  applyForkBotThreadCommand,
  type ForkBotThreadCommandType,
  isForkBotThreadCommand,
} from "./forkBotThreadCommands.ts";
export { closeSecretCards, isStandingSecretCard } from "./ForkSecretCards.ts";
export { inboxPromotion } from "./ForkInboxAct.ts";
export { readInboxAnswer } from "./ForkInboxAnswer.ts";
export { reopenedForkBotChat } from "@t3tools/contracts/forkBots";

type Message = Extract<OrchestrationV2Command, { type: "message.dispatch" }>;
type NewEvent = Omit<OrchestrationV2DomainEvent, "id">;

/** Settling a chat with a bot ends the chat; the bot, its session and queue go on. */
export const settledForkBotChat = (thread: OrchestrationV2AppThread, now: DateTime.Utc) =>
  isForkBotChatting(thread)
    ? {
        type: "thread.settled" as const,
        threadId: thread.id,
        providerInstanceId: thread.providerInstanceId,
        occurredAt: now,
        payload: { ...endForkBotChat(thread), updatedAt: now },
      }
    : undefined;

/** Typing to a bot moves it into the user's threads. */
export const startedForkBotChat = (
  command: Message,
  thread: OrchestrationV2AppThread,
  now: DateTime.Utc,
) =>
  thread.botId != null &&
  thread.botChatAt == null &&
  isForkBotChatMessage({ ...command, id: command.messageId })
    ? {
        type: "thread.bot-set" as const,
        threadId: command.threadId,
        providerInstanceId: thread.providerInstanceId,
        occurredAt: now,
        payload: startForkBotChat(thread, now),
      }
    : undefined;

const FORK_COMMANDS = [
  "thread.bot.set",
  "thread.bot.deprioritized.set",
  "thread.bot.report",
  "thread.bot.item.snooze",
  "thread.bot.inbox",
  "thread.bot.reply",
  "thread.owner.set",
  "thread.owner.edit",
  "thread.user-input.snooze",
  "fork.inbox.act",
  "fork.inbox.record",
  "comma_draft.record",
  "fork.secret-card.record",
  "thread.title-check.record",
] as const;

/** Whether the fork added the command. Every one of them acts on its own `threadId`. */
export const isForkCommand = <Command extends { readonly type: string }>(
  command: Command,
): command is Extract<Command, { type: (typeof FORK_COMMANDS)[number] }> =>
  (FORK_COMMANDS as ReadonlyArray<string>).includes(command.type);

/** What a message changes besides the conversation, in order. An item and its message share a commit. */
export const messageChanges = Effect.fn("ForkOrchestrator.messageChanges")(function* (
  command: Message,
  thread: OrchestrationV2AppThread,
  store: ProjectionStoreV2Shape,
) {
  const reply = command.forkBotResolutions ? [yield* settleBotReply(command, thread)] : [];
  const { forkInboxTalk: send } = command;
  const talk = send
    ? yield* isForkUpdateKey(send.requestId)
        ? sendUpdateTalk(command, send, thread)
        : sendInboxTalk(command, send, store)
    : undefined;
  const changes: ReadonlyArray<NewEvent> = [...reply, ...(talk?.events ?? [])];
  return { talk, changes };
});

/** A refusal in words is certain, so the app says why instead of sending the message again. */
export const refusalIn = (error: OrchestratorDispatchError) =>
  typeof error.cause === "string"
    ? new OrchestratorCommandRejectedError({
        commandId: error.commandId,
        commandType: error.commandType,
        cause: error.cause,
      })
    : error;

const RECORD_COMMANDS = [
  "thread.user-input.snooze",
  "fork.inbox.act",
  "fork.inbox.record",
  "comma_draft.record",
  "fork.secret-card.record",
  "thread.title-check.record",
] as const;

type RecordCommand = Extract<
  OrchestrationV2ServerCommand,
  { type: (typeof RECORD_COMMANDS)[number] }
>;

/** Whether the command only writes events, which `recorder` does. */
export const isForkRecordCommand = (
  command: OrchestrationV2ServerCommand,
): command is RecordCommand => (RECORD_COMMANDS as ReadonlyArray<string>).includes(command.type);

const record = Effect.fn("ForkOrchestrator.record")(function* (
  command: RecordCommand,
  store: ProjectionStoreV2Shape,
  sessions: ProviderSessionManagerV2Shape,
  providerTurnForRun: ProviderTurnForRun,
): Effect.fn.Return<
  ReadonlyArray<NewEvent>,
  | Effect.Error<ReturnType<typeof snoozeInbox>>
  | Effect.Error<ReturnType<typeof actOnInbox>>
  | Effect.Error<ReturnType<typeof recordInbox>>
  | Effect.Error<ReturnType<typeof recordCommaDraft>>
  | Effect.Error<ReturnType<typeof recordTitleCheck>>
  | Effect.Error<ReturnType<typeof snoozeSecretCard>>
  | Effect.Error<ReturnType<typeof recordSecretCard>>,
  Effect.Services<ReturnType<typeof recordInbox>>
> {
  switch (command.type) {
    case "thread.user-input.snooze":
      return [
        yield* isForkSecretCardId(command.requestId)
          ? snoozeSecretCard(command, store)
          : snoozeInbox(command, store),
      ];
    case "fork.inbox.act":
      return yield* actOnInbox(command, store);
    case "fork.inbox.record":
      return yield* recordInbox(command, store, sessions);
    case "comma_draft.record":
      return [yield* recordCommaDraft(command, store, providerTurnForRun)];
    case "fork.secret-card.record":
      return yield* recordSecretCard(command, store, sessions);
    case "thread.title-check.record":
      return yield* recordTitleCheck(command, store);
  }
});

/** Runs the commands that only write events. An answered secure card also has a message to send. */
export const recorder = (
  store: ProjectionStoreV2Shape,
  sessions: ProviderSessionManagerV2Shape,
  providerTurnForRun: ProviderTurnForRun,
) =>
  Effect.fnUntraced(function* <EmitError, Failure>(
    command: RecordCommand,
    emit: (event: NewEvent) => Effect.Effect<unknown, EmitError>,
    mapError: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, Failure, R>,
  ) {
    const changes = yield* record(command, store, sessions, providerTurnForRun).pipe(mapError);
    for (const event of changes) yield* emit(event);
    // Sent in the same commit, so a card never closes without its agent hearing of it.
    return yield* cardWake(command, store, sessions).pipe(mapError);
  });

/** `command` as the message's own sender gave it, for a promotion someone else may have asked for. */
export const sentBy = <Command extends OrchestrationV2ServerCommand>(
  command: Command,
  { id: messageId, sender }: Pick<OrchestrationV2ConversationMessage, "id" | "sender">,
): Command => (sender === undefined ? command : { ...command, messageId, sender });

/** Keeps the device a message came from on the message its command stores. */
export const withSender = <Event extends object>(
  command: OrchestrationV2ServerCommand,
  event: Event,
): Event => {
  const { type, payload } = event as Partial<OrchestrationV2DomainEvent>;
  if (type !== "message.updated" || !("sender" in command) || command.sender === undefined)
    return event;
  const { messageId, sender } = command;
  return payload !== undefined && "id" in payload && payload.id === messageId
    ? { ...event, payload: { ...payload, sender } }
    : event;
};
