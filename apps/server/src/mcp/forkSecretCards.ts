import { statedAccess } from "@t3tools/contracts/forkAccessCard";
import { type RunId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import type { ForkInboxUpdate } from "@t3tools/contracts/forkInbox";
import {
  FORK_SECRET_CARD_PENDING_NOTE,
  type ForkSecretCardAsk,
  type ForkSecretCardCommand,
  forkSecretCardId,
  isForkSecretCardId,
} from "@t3tools/contracts/forkSecretCards";
import {
  OrchestratorMcpFailure,
  type OrchestratorMcpRequestSecretInput,
} from "@t3tools/contracts/orchestratorMcp";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { TurnItemId } from "@t3tools/contracts/baseSchemas";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import * as Metrics from "../observability/Metrics.ts";
import {
  isStandingSecretCard,
  isUnconfirmedCard,
  secretCardFor,
} from "../orchestration-v2/ForkSecretCards.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import { dispatchFailure, newCommandId } from "./threadAccess.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const caller = Effect.fn("ForkSecretCards.caller")(function* () {
  const { thread } = yield* McpInvocationContext.McpInvocationContext;
  if (!thread) return yield* invalid("A calling thread is required.");
  return thread;
});

/** Posts a secure card, or revises the open one for the same thing, and returns at once. */
export const askForSecret = Effect.fn("ForkSecretCards.ask")(function* (
  input: OrchestratorMcpRequestSecretInput,
  activeRunId: RunId | null,
) {
  if (input.fields !== undefined && input.delivery === "secretRef")
    return yield* invalid(
      '`fields` values are saved as files. Leave out `value` and `delivery: "secretRef"`.',
    );
  if (input.requestId !== undefined && !isForkSecretCardId(input.requestId))
    return yield* invalid("requestId names no card of request_secret.");
  const { threadId, providerSessionId } = yield* caller();
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const { clientRequestId, label, reason, url, placeholder, fields } = input;
  // The title is part of the key, so one retry key used for two secrets makes two cards.
  const id =
    input.requestId === undefined
      ? forkSecretCardId(
          canonicalJsonDigest([
            threadId,
            activeRunId,
            clientRequestId ?? (yield* (yield* SecureRandom.SecureRandom).uuidV4()),
            label,
          ]),
        )
      : TurnItemId.make(input.requestId);
  const card: ForkSecretCardAsk = {
    label,
    reason,
    ...(url === undefined ? {} : { url }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(fields === undefined ? {} : { fields }),
    ...(fields !== undefined || input.delivery === "file" ? { delivery: "file" } : {}),
    access: statedAccess(input.card ?? {}),
  };
  yield* threads
    .dispatch({
      type: "fork.secret-card.record",
      commandId: yield* newCommandId(),
      threadId,
      turnItemId: id,
      change: {
        type: "ask",
        session: providerSessionId,
        card,
        ...(input.requestId === undefined ? {} : { change: true }),
      },
    })
    .pipe(Effect.mapError(dispatchFailure));
  const { turnItems } = yield* threads
    .getThreadRecords(threadId, ["turnItems"], {
      turnItemTypes: ["secret_request"],
      messageRoles: [],
    })
    .pipe(Effect.mapError(dispatchFailure));
  const posted = secretCardFor(
    turnItems.flatMap((item) => (item.type === "secret_request" ? [item] : [])),
    id,
    card,
  );
  const requestId = RuntimeRequestId.make(posted?.id ?? id);
  // Answered between the post and this read, or by an earlier try.
  if (posted && !isStandingSecretCard(posted))
    return {
      status: "answered" as const,
      requestId,
      note: "Already answered. The answer is in this thread as a message that starts with [Secret.",
    };
  yield* Metrics.increment(Metrics.secretRequestsTotal, { status: "pending" });
  return {
    status: "pending" as const,
    requestId,
    note: FORK_SECRET_CARD_PENDING_NOTE,
  };
});

/** Takes back a card its agent no longer needs, or closes one that did its job. */
export const withdrawSecretCard = Effect.fn("ForkSecretCards.withdraw")(function* (
  input: Omit<typeof ForkInboxUpdate.Type, "replacement"> & { readonly replacement?: unknown },
) {
  if (
    (input.withdrawReason === undefined) === (input.settledAs === undefined) ||
    input.replacement ||
    input.work
  )
    return yield* invalid(
      "On an access card, pass settledAs once it worked, or withdrawReason. To change it, call request_secret with its requestId.",
    );
  const { threadId, providerSessionId } = yield* caller();
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const command: ForkSecretCardCommand = {
    type: "fork.secret-card.record",
    commandId: yield* newCommandId(),
    threadId,
    turnItemId: TurnItemId.make(input.requestId),
    change: {
      type: "withdraw",
      session: providerSessionId,
      revision: input.revision,
      ...(input.settledAs === undefined ? {} : { done: input.settledAs }),
    },
  };
  yield* threads.dispatch(command).pipe(Effect.mapError(dispatchFailure));
  return { requestId: input.requestId, open: false };
});

/** As long as the value itself is kept. After that, nobody wonders how it went. */
const CONFIRM_MS = 24 * 60 * 60_000;

/** The cards an agent may still revise or close. */
export const openSecretCards = (items: ReadonlyArray<OrchestrationV2TurnItem>, nowMs: number) => [
  ...items.filter(isUnconfirmedCard).flatMap((card) =>
    nowMs - DateTime.toEpochMillis(card.updatedAt) < CONFIRM_MS
      ? [
          {
            requestId: RuntimeRequestId.make(card.id),
            revision: card.forkRevision,
            label: card.label,
            unconfirmed: true,
          },
        ]
      : [],
  ),
  ...items.filter(isStandingSecretCard).map((card) => ({
    requestId: RuntimeRequestId.make(card.id),
    revision: card.forkRevision,
    label: card.label,
    ...(card.forkSnoozedUntil && Date.parse(card.forkSnoozedUntil) > nowMs
      ? { snoozedUntil: card.forkSnoozedUntil }
      : {}),
  })),
];
