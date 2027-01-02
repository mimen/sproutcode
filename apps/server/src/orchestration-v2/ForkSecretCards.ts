import {
  ACCESS_WAIT_MS,
  accessCardProse,
  type ForkAccessCard,
  isAccessTouchUp,
  withAccessChoices,
} from "@t3tools/contracts/forkAccessCard";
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
  OrchestrationV2Run,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as SqlClient from "effect/sql/SqlClient";

import { readablePayload } from "./ForkReadableRows.ts";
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

/** Whether the agent got a value for the card and never said how it went. */
export const isUnconfirmedCard = (
  item: OrchestrationV2TurnItem,
): item is SecretCard & { readonly forkRevision: number; readonly forkAccess: ForkAccessCard } =>
  item.type === "secret_request" &&
  item.forkRevision !== undefined &&
  item.secretStatus === "cancelled" &&
  item.forkAccess?.unconfirmed === true;

/** The same rule in SQL, for turn item `i` whose run is `run`. A card without a revision ends with its run. */
export const openSecretCard = (sql: SqlClient.SqlClient) => sql`(
  json_extract(${readablePayload(sql, "i")}, '$.secretStatus') = 'pending'
  AND (run.status IN ('preparing', 'starting', 'running', 'waiting')
    OR (json_type(${readablePayload(sql, "i")}, '$.forkRevision') = 'integer' AND run.status <> 'rolled_back')))`;

/**
 * The newest card in thread `t` that waits on the user rather than on its run. With a lone `max()`,
 * SQLite takes the payload from the row that has it, so the settlement sweep sorts nothing.
 */
export const standingSecretCard = (sql: SqlClient.SqlClient) => sql`(
  SELECT CASE WHEN max(card.updated_at || card.turn_item_id) IS NOT NULL THEN card.payload_json END
  FROM orchestration_v2_projection_turn_items card INDEXED BY fork_turn_items_waiting_secret_idx
  WHERE card.thread_id = t.thread_id AND card.type = 'secret_request' AND card.status = 'waiting'
    AND json_type(${readablePayload(sql, "card")}, '$.forkRevision') = 'integer'
    AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_runs asked
      WHERE asked.run_id = card.run_id AND asked.status = 'rolled_back'))`;

/** How the Inbox lists a card. Its own name is only who it is for. */
export const secretCardTitle = (card: {
  readonly label: string;
  readonly access: number;
  readonly enter: string | null;
  readonly valueLabel: string | null;
}) =>
  card.enter === "none"
    ? `Access to ${card.label}`
    : card.enter === "code"
      ? `Code for ${card.label}`
      : card.access && card.valueLabel
        ? `${card.valueLabel} for ${card.label}`
        : `Enter ${card.label}`;

const updated = (item: SecretCard, now: DateTime.Utc): NewEvent => ({
  type: "turn-item.updated",
  threadId: item.threadId,
  ...(item.runId === null ? {} : { runId: item.runId }),
  ...(item.nodeId === null ? {} : { nodeId: item.nodeId }),
  occurredAt: now,
  payload: { ...item, updatedAt: now },
});

/** What a card shows while it waits for someone, which means nothing once it is closed. */
const settled = ({
  waiting: _waiting,
  released: _released,
  handed: _handed,
  unconfirmed: _unconfirmed,
  expiresAt: _expires,
  error: _error,
  show: _show,
  ...access
}: ForkAccessCard) => access;

const closed = (
  { forkSnoozedUntil: _snoozed, ...item }: SecretCard,
  secretStatus: "saved" | "declined" | "cancelled",
  now: DateTime.Utc,
) =>
  updated(
    {
      ...item,
      ...(item.forkAccess && { forkAccess: settled(item.forkAccess) }),
      status: secretStatus === "saved" ? "completed" : "cancelled",
      secretStatus,
      completedAt: now,
    },
    now,
  );

/** Asks again on a card that was closed without a result. */
const reopened = <Card extends SecretCard>(card: Card) => ({
  ...card,
  status: "waiting" as const,
  secretStatus: "pending" as const,
  completedAt: null,
});

/** The thread's cards, without those of a turn the user rolled back. */
const threadSecretCards = Effect.fn("ForkSecretCards.read")(function* (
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

const after = (now: DateTime.Utc, milliseconds: number) =>
  DateTime.formatIso(DateTime.add(now, { milliseconds }));
const waitUntil = (now: DateTime.Utc) => after(now, ACCESS_WAIT_MS);

/** What an ask puts on the card. A small change to an open card keeps its rows and fields. */
const asked = (ask: ForkSecretCardAsk, now: DateTime.Utc, open?: SecretCard) => {
  const { label, reason, url, placeholder, delivery, fields, access } = ask;
  const title = { title: label, label };
  if (access === undefined)
    return {
      ...title,
      reason,
      ...(url === undefined ? {} : { url }),
      ...(placeholder === undefined ? {} : { placeholder }),
      ...(delivery === undefined ? {} : { delivery }),
      ...(fields === undefined ? {} : { fields }),
    };
  const { waiting, expiresIn, ...look } = access;
  const kept = open?.forkAccess && isAccessTouchUp(access) ? open : undefined;
  const {
    error: _error,
    expiresAt,
    waiting: _waiting,
    released: _released,
    handed: _handed,
    unconfirmed: _unconfirmed,
    ...before
  }: Partial<ForkAccessCard> = kept?.forkAccess ?? {};
  // Saying what it does with the value is no new step. An error, a code or a prompt is.
  const handed =
    (open?.forkAccess?.handed === true || open?.forkAccess?.unconfirmed === true) &&
    waiting !== undefined &&
    look.enter === undefined &&
    look.show === undefined &&
    look.error === undefined &&
    expiresIn === undefined;
  // A prompt to answer elsewhere takes the place of what was typed before it.
  const elsewhere = look.show !== undefined && look.enter === undefined && before.enter !== "none";
  const forkAccess: ForkAccessCard = {
    ...(elsewhere
      ? {
          ...(before.icon && { icon: before.icon }),
          ...(before.where && { where: before.where }),
          enter: "none" as const,
        }
      : before),
    ...look,
    line: reason,
    ...(handed ? { handed } : {}),
    // A new prompt has its own time. An error about the last one does not stop its clock.
    ...(expiresAt !== undefined && look.show === undefined ? { expiresAt } : {}),
    ...(expiresIn === undefined ? {} : { expiresAt: after(now, expiresIn * 1000) }),
    ...(waiting === undefined ? {} : { waiting: { text: waiting, until: waitUntil(now) } }),
  };
  const link = url ?? kept?.url;
  const hint = placeholder ?? kept?.placeholder;
  const to = delivery ?? kept?.delivery;
  // An empty list shows an older app that there is nothing to type.
  const inputs = forkAccess.enter === "none" ? [] : (fields ?? kept?.fields);
  return {
    ...title,
    reason: accessCardProse(reason, { ...forkAccess, waiting }),
    ...(link === undefined ? {} : { url: link }),
    ...(hint === undefined ? {} : { placeholder: hint }),
    ...(to === undefined ? {} : { delivery: to }),
    ...(inputs === undefined ? {} : { fields: inputs }),
    forkAccess,
  };
};

const topicOf = (card: SecretCard) =>
  forkSecretCardTopic(card.label, card.forkAccess?.line ?? card.reason);

/** The card an ask is about: its own on a retry, else the open one for the same thing. */
export const secretCardFor = (
  cards: ReadonlyArray<SecretCard>,
  id: string,
  { label, reason }: Pick<ForkSecretCardAsk, "label" | "reason">,
) =>
  cards.find((card) => card.id === id) ??
  cards.findLast(
    (card) => isStandingSecretCard(card) && topicOf(card) === forkSecretCardTopic(label, reason),
  );

const sameAsk = (card: SecretCard, next: ReturnType<typeof asked>) => {
  const { title, label, reason, url, placeholder, delivery, fields, forkAccess } = card;
  const shown = { title, label, reason, url, placeholder, delivery, fields, forkAccess };
  return (
    canonicalJsonDigest(shown) ===
    canonicalJsonDigest({ ...shown, forkAccess: undefined, ...blank, ...next })
  );
};
const blank = { url: undefined, placeholder: undefined, delivery: undefined, fields: undefined };

/** An answer leaves the card open and shows that its agent is at work on it. */
const answered = (
  card: SecretCard & { readonly forkAccess: ForkAccessCard; readonly forkRevision: number },
  answer: Extract<ForkSecretCardCommand["change"], { type: "answer" }>,
  now: DateTime.Utc,
) => {
  const {
    error: _error,
    released: _released,
    handed: _handed,
    expiresAt,
    show,
    ...access
  } = withAccessChoices(card.forkAccess, answer.choices ?? []);
  // The code or number stays while it is good, since the agent may only say that it failed.
  const current =
    !card.forkAccess.released &&
    (expiresAt === undefined || Date.parse(expiresAt) > DateTime.toEpochMillis(now));
  const { forkSnoozedUntil: _snoozed, ...awake } = card;
  return updated(
    {
      ...awake,
      forkRevision: card.forkRevision + 1,
      forkAccess: {
        ...access,
        ...(current && show ? { show } : {}),
        ...(current && expiresAt ? { expiresAt } : {}),
        ...(answer.handed ? { handed: true } : {}),
        waiting: {
          ...(answer.vault ? { vault: true } : access.busy ? { text: access.busy } : {}),
          until: waitUntil(now),
        },
      },
    },
    now,
  );
};

type Store = Pick<
  ProjectionStoreV2Shape,
  "getThread" | "getThreadRecords" | "getRunningTurnContext" | "getNextTurnItemOrdinal"
>;

const LIVE_RUNS: ReadonlyArray<OrchestrationV2Run["status"]> = [
  "queued",
  "preparing",
  "starting",
  "running",
  "waiting",
];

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
    const { forkAccess, forkRevision } = card;
    return forkAccess && change.secretStatus === "saved"
      ? [answered({ ...card, forkAccess, forkRevision }, change, now)]
      : [closed(card, change.secretStatus, now)];
  }
  if (change.type === "reopen") {
    const card = cards.find((candidate) => candidate.id === turnItemId);
    const { forkAccess: access } = card ?? {};
    // The app also says "not confirmed" when an agent has kept a value for too long.
    if (
      !card ||
      !access ||
      !(isUnconfirmedCard(card) || (isStandingSecretCard(card) && access.handed)) ||
      card.forkRevision !== change.revision
    )
      return yield* Effect.fail("This secure card changed or closed.");
    if ((yield* store.getThread(threadId)).archivedAt !== null)
      return yield* Effect.fail("This thread is archived.");
    return [
      updated(
        { ...reopened(card), forkRevision: change.revision + 1, forkAccess: settled(access) },
        now,
      ),
    ];
  }
  if (change.type === "release") {
    const card = cards.find((candidate) => candidate.id === turnItemId);
    if (!card || !isStandingSecretCard(card) || !card.forkAccess?.waiting) return [];
    // Read again here, where nothing else can start: another turn may already have the answer.
    const { runs } = yield* store.getThreadRecords(threadId, ["runs"], {
      runStatuses: LIVE_RUNS,
      messageRoles: [],
    });
    if (runs.some((run) => LIVE_RUNS.includes(run.status))) return [];
    const { waiting: _waiting, ...forkAccess } = card.forkAccess;
    if (forkAccess.handed) {
      const { payload, ...event } = closed(card, "cancelled", now);
      return [
        {
          ...event,
          payload: {
            ...payload,
            forkRevision: card.forkRevision + 1,
            forkAccess: { ...settled(card.forkAccess), unconfirmed: true },
          },
        } as NewEvent,
      ];
    }
    return [
      updated(
        {
          ...card,
          forkRevision: card.forkRevision + 1,
          forkAccess: { ...forkAccess, released: true },
        },
        now,
      ),
    ];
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
    if (
      !card ||
      !(isStandingSecretCard(card) || isUnconfirmedCard(card)) ||
      card.forkRevision !== change.revision
    )
      return yield* Effect.fail(
        "This secure card changed or closed. List open requests before withdrawing.",
      );
    return [
      change.done === undefined
        ? closed(card, "cancelled", now)
        : closed(
            card.forkAccess
              ? { ...card, forkAccess: { ...card.forkAccess, done: change.done } }
              : card,
            "saved",
            now,
          ),
    ];
  }
  const card = secretCardFor(cards, turnItemId, change.card);
  const unconfirmed = change.change && card !== undefined && isUnconfirmedCard(card);
  if (change.change && !unconfirmed && !(card && isStandingSecretCard(card)))
    return yield* Effect.fail("That card is no longer open. Leave out requestId to ask anew.");
  if (card) {
    const ask = asked(change.card, now, card);
    // A retry of an ask the user already answered, or of the same words, changes nothing.
    if (!unconfirmed && (!isStandingSecretCard(card) || sameAsk(card, ask))) return [];
    const {
      url: _url,
      placeholder: _hint,
      delivery: _to,
      fields: _fields,
      forkAccess: _look,
      ...kept
    } = unconfirmed ? reopened(card) : card;
    return [updated({ ...kept, ...ask, forkRevision: (card.forkRevision ?? 0) + 1 }, now)];
  }
  return [
    updated(
      {
        ...asked(change.card, now),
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
export const cardWake = Effect.fn("ForkSecretCards.wake")(function* (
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
    messageId: MessageId.make(
      forkSecretAnswerMessageId(
        turnItemId,
        card?.type === "secret_request" && card.forkAccess ? change.revision : undefined,
      ),
    ),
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
