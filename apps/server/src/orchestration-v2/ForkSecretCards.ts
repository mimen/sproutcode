import { MessageId, type ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxSnooze } from "@t3tools/contracts/forkInbox";
import {
  forkSecretAnswerMessageId,
  type ForkSecretCardAsk,
  type ForkSecretCardCommand,
  forkSecretCardTopic,
} from "@t3tools/contracts/forkSecretCards";
import type {
  OrchestrationV2Command,
  OrchestrationV2DomainEvent,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as SqlClient from "effect/sql/SqlClient";

import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";
import type { ProviderSessionManagerV2Shape } from "./ProviderSessionManager.ts";

export type SecretCard = Extract<OrchestrationV2TurnItem, { type: "secret_request" }>;
type NewEvent = Omit<OrchestrationV2DomainEvent, "id">;

/** Whether the card waits on the user rather than on its run. */
export const isStandingSecretCard = (
  item: OrchestrationV2TurnItem,
): item is SecretCard & { readonly forkRevision: number; readonly secretStatus: "pending" } =>
  item.type === "secret_request" &&
  item.forkRevision !== undefined &&
  item.secretStatus === "pending";

/** The same rule in SQL, for turn item `i` whose run is `run`. A card without a revision ends with its run. */
export const openSecretCard = (sql: SqlClient.SqlClient) => sql`(
  json_extract(i.payload_json, '$.secretStatus') = 'pending'
  AND (run.status IN ('preparing', 'starting', 'running', 'waiting')
    OR (json_type(i.payload_json, '$.forkRevision') = 'integer' AND run.status <> 'rolled_back')))`;

/** The newest card in thread `t` that waits on the user rather than on its run. */
export const standingSecretCard = (sql: SqlClient.SqlClient) => sql`(
  SELECT card.payload_json
  FROM orchestration_v2_projection_turn_items card INDEXED BY fork_turn_items_waiting_secret_idx
  WHERE card.thread_id = t.thread_id AND card.type = 'secret_request' AND card.status = 'waiting'
    AND json_type(card.payload_json, '$.forkRevision') = 'integer'
    AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_runs asked
      WHERE asked.run_id = card.run_id AND asked.status = 'rolled_back')
  ORDER BY card.updated_at DESC, card.turn_item_id DESC LIMIT 1)`;

const updated = (item: SecretCard, now: DateTime.Utc): NewEvent => ({
  type: "turn-item.updated",
  threadId: item.threadId,
  ...(item.runId === null ? {} : { runId: item.runId }),
  ...(item.nodeId === null ? {} : { nodeId: item.nodeId }),
  occurredAt: now,
  payload: { ...item, updatedAt: now },
});

const closed = (
  { forkSnoozedUntil: _snoozed, ...item }: SecretCard,
  secretStatus: "saved" | "declined" | "cancelled",
  now: DateTime.Utc,
) =>
  updated(
    {
      ...item,
      status: secretStatus === "saved" ? "completed" : "cancelled",
      secretStatus,
      completedAt: now,
    },
    now,
  );

/** The thread's cards, without those of a turn the user rolled back. */
export const threadSecretCards = Effect.fn("ForkSecretCards.read")(function* (
  threadId: ThreadId,
  store: Pick<ProjectionStoreV2Shape, "getThreadRecords">,
) {
  const { turnItems, runs } = yield* store.getThreadRecords(threadId, ["turnItems", "runs"], {
    turnItemTypes: ["secret_request"],
    runStatuses: ["rolled_back"],
    messageRoles: [],
  });
  const rolledBack = new Set(
    runs.filter((run) => run.status === "rolled_back").map((run) => run.id),
  );
  return turnItems.filter(
    (item): item is SecretCard =>
      item.type === "secret_request" && (item.runId === null || !rolledBack.has(item.runId)),
  );
});

const asked = ({ label, reason, url, placeholder, delivery, fields }: ForkSecretCardAsk) => ({
  title: label,
  label,
  reason,
  ...(url === undefined ? {} : { url }),
  ...(placeholder === undefined ? {} : { placeholder }),
  ...(delivery === undefined ? {} : { delivery }),
  ...(fields === undefined ? {} : { fields }),
});

/** The card an ask is about: its own on a retry, else the open one for the same thing. */
export const secretCardFor = (cards: ReadonlyArray<SecretCard>, id: string, label: string) =>
  cards.find((card) => card.id === id) ??
  cards.findLast(
    (card) =>
      isStandingSecretCard(card) && forkSecretCardTopic(card.label) === forkSecretCardTopic(label),
  );

type Store = Pick<
  ProjectionStoreV2Shape,
  "getThreadRecords" | "getRunningTurnContext" | "getNextTurnItemOrdinal"
>;

export const recordSecretCard = Effect.fn("ForkSecretCards.record")(function* (
  command: ForkSecretCardCommand,
  store: Store,
  sessions: Pick<ProviderSessionManagerV2Shape, "ownsMcpCredential">,
) {
  const { threadId, turnItemId, change } = command;
  const now = yield* DateTime.now;
  const cards = yield* threadSecretCards(threadId, store);
  if (change.type === "answer") {
    const card = cards.find((candidate) => candidate.id === turnItemId);
    if (!card || !isStandingSecretCard(card) || card.forkRevision !== change.revision)
      return yield* Effect.fail("This secure card changed or closed.");
    return [closed(card, change.secretStatus, now)];
  }
  const { run, providerThread, providerTurn } = yield* store.getRunningTurnContext(threadId);
  if (
    !run?.rootNodeId ||
    !providerTurn ||
    !providerThread?.providerSessionId ||
    !(yield* sessions.ownsMcpCredential(providerThread.providerSessionId, threadId, change.session))
  )
    return yield* Effect.fail("The requesting session is no longer running.");
  if (change.type === "withdraw") {
    const card = cards.find((candidate) => candidate.id === turnItemId);
    if (!card || !isStandingSecretCard(card) || card.forkRevision !== change.revision)
      return yield* Effect.fail(
        "This secure card changed or closed. List open requests before withdrawing.",
      );
    return [closed(card, "cancelled", now)];
  }
  const card = secretCardFor(cards, turnItemId, change.card.label);
  if (card) {
    // A retry of an ask the user already answered, or of the same words, changes nothing.
    if (
      !isStandingSecretCard(card) ||
      canonicalJsonDigest(asked(card)) === canonicalJsonDigest(asked(change.card))
    )
      return [];
    const { url: _url, placeholder: _hint, delivery: _to, fields: _fields, ...kept } = card;
    return [updated({ ...kept, ...asked(change.card), forkRevision: card.forkRevision + 1 }, now)];
  }
  return [
    updated(
      {
        ...asked(change.card),
        type: "secret_request",
        id: turnItemId,
        threadId,
        runId: run.id,
        nodeId: run.rootNodeId,
        providerThreadId: providerThread.id,
        providerTurnId: providerTurn.id,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: yield* store.getNextTurnItemOrdinal(threadId),
        status: "waiting",
        startedAt: now,
        completedAt: null,
        updatedAt: now,
        secretStatus: "pending",
        forkRevision: 1,
      },
      now,
    ),
  ];
});

/** Putting a card off changes only where the Inbox lists it. It can still be answered. */
export const snoozeSecretCard = Effect.fn("ForkSecretCards.snooze")(function* (
  { threadId, requestId, revision, snoozedUntil }: ForkInboxSnooze,
  store: Pick<ProjectionStoreV2Shape, "getThreadRecords">,
) {
  const now = yield* DateTime.now;
  const card = (yield* threadSecretCards(threadId, store)).find(
    ({ id }) => id === TurnItemId.make(requestId),
  );
  if (!card || !isStandingSecretCard(card) || card.forkRevision !== revision)
    return yield* Effect.fail("This secure card changed or closed. Check the current version.");
  const { forkSnoozedUntil: _before, ...awake } = card;
  return updated(
    snoozedUntil && Date.parse(snoozedUntil) > DateTime.toEpochMillis(now)
      ? { ...awake, forkSnoozedUntil: snoozedUntil }
      : awake,
    now,
  );
});

/** Closes what an archived thread still asks for. */
export const closeSecretCards = Effect.fn("ForkSecretCards.close")(function* (
  threadId: ThreadId,
  store: Pick<ProjectionStoreV2Shape, "getThreadRecords">,
  now: DateTime.Utc,
) {
  const { turnItems } = yield* store.getThreadRecords(threadId, ["turnItems"], {
    turnItemTypes: ["secret_request"],
    turnItemStatuses: ["waiting"],
    messageRoles: [],
  });
  return turnItems.filter(isStandingSecretCard).map((card) => closed(card, "cancelled", now));
});

/** The message an answered card sends its agent. It joins a running turn, or starts the next one. */
export const secretCardWake = Effect.fn("ForkSecretCards.wake")(function* (
  command: { readonly type: string },
  store: Pick<ProjectionStoreV2Shape, "getThread" | "getTurnItem" | "getRunningTurnContext">,
  sessions: Pick<ProviderSessionManagerV2Shape, "get">,
) {
  if (!isSecretCardCommand(command) || command.change.type !== "answer") return undefined;
  const { threadId, turnItemId, commandId, change } = command;
  const { handoff } = yield* store.getThread(threadId);
  if (handoff?.state === "departing" || handoff?.state === "departed")
    return yield* Effect.fail("This thread moved to another machine. Answer the card there.");
  const card = yield* store.getTurnItem({ threadId, itemId: turnItemId });
  const runId = card?.runId ?? undefined;
  const { run, providerThread, providerTurn } = yield* store.getRunningTurnContext(threadId);
  const session =
    run && providerTurn && providerThread?.providerSessionId
      ? yield* sessions.get(providerThread.providerSessionId)
      : Option.none();
  const message: Extract<OrchestrationV2Command, { type: "message.dispatch" }> = {
    type: "message.dispatch",
    commandId,
    threadId,
    messageId: MessageId.make(forkSecretAnswerMessageId(turnItemId)),
    text: change.wake,
    attachments: [],
    createdBy: "user",
    creationSource: "server",
    dispatchMode:
      run &&
      Option.isSome(session) &&
      session.value.providerSession.capabilities.turns.supportsActiveSteering
        ? { type: "steer_active", targetRunId: run.id }
        : { type: "queue_after_active" },
  };
  return {
    message,
    options: {
      preserveQueueHold: true,
      askingProviderThreadId: card?.providerThreadId ?? undefined,
      answeredRunId: runId,
    },
    runId,
  };
});

const isSecretCardCommand = (command: {
  readonly type: string;
}): command is ForkSecretCardCommand => command.type === "fork.secret-card.record";
