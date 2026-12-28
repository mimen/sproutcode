import { type RunId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import type { ForkInboxUpdate } from "@t3tools/contracts/forkInbox";
import { type ForkSecretCardCommand, forkSecretCardId } from "@t3tools/contracts/forkSecretCards";
import {
  OrchestratorMcpFailure,
  type OrchestratorMcpRequestSecretInput,
} from "@t3tools/contracts/orchestratorMcp";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { TurnItemId } from "@t3tools/contracts/baseSchemas";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";

import * as Metrics from "../observability/Metrics.ts";
import { isStandingSecretCard, secretCardFor } from "../orchestration-v2/ForkSecretCards.ts";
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
  const { threadId, providerSessionId } = yield* caller();
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const { clientRequestId, label, reason, url, placeholder, fields } = input;
  // The title is part of the key, so one retry key used for two secrets makes two cards.
  const id = forkSecretCardId(
    canonicalJsonDigest([
      threadId,
      activeRunId,
      clientRequestId ?? (yield* (yield* SecureRandom.SecureRandom).uuidV4()),
      label,
    ]),
  );
  yield* threads
    .dispatch({
      type: "fork.secret-card.record",
      commandId: yield* newCommandId(),
      threadId,
      turnItemId: id,
      change: {
        type: "ask",
        session: providerSessionId,
        card: {
          label,
          reason,
          ...(url === undefined ? {} : { url }),
          ...(placeholder === undefined ? {} : { placeholder }),
          ...(fields === undefined ? {} : { fields }),
          ...(fields !== undefined || input.delivery === "file" ? { delivery: "file" } : {}),
        },
      },
    })
    .pipe(Effect.mapError(dispatchFailure));
  const { turnItems } = yield* threads
    .getThreadRecords(threadId, ["turnItems"], {
      turnItemTypes: ["secret_request"],
      messageRoles: [],
    })
    .pipe(Effect.mapError(dispatchFailure));
  const card = secretCardFor(
    turnItems.flatMap((item) => (item.type === "secret_request" ? [item] : [])),
    id,
    label,
  );
  const requestId = RuntimeRequestId.make(card?.id ?? id);
  // Answered between the post and this read, or by an earlier try.
  if (card && !isStandingSecretCard(card))
    return {
      status: "answered" as const,
      requestId,
      note: "Already answered. The answer is in this thread as a message that starts with [Secret.",
    };
  yield* Metrics.increment(Metrics.secretRequestsTotal, { status: "pending" });
  return {
    status: "pending" as const,
    requestId,
    note: "The card is open and stays open. Do other work, then end your turn. The answer arrives as a message that starts with [Secret saved or [Secret declined. Never poll or ask in chat.",
  };
});

/** Takes back a card its agent no longer needs. */
export const withdrawSecretCard = Effect.fn("ForkSecretCards.withdraw")(function* (
  input: typeof ForkInboxUpdate.Type,
) {
  if (!input.withdrawReason || input.replacement || input.settledAs || input.reply || input.work)
    return yield* invalid(
      "On a secure card, pass only withdrawReason. To change it, call request_secret again with the same label.",
    );
  const { threadId, providerSessionId } = yield* caller();
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const command: ForkSecretCardCommand = {
    type: "fork.secret-card.record",
    commandId: yield* newCommandId(),
    threadId,
    turnItemId: TurnItemId.make(input.requestId),
    change: { type: "withdraw", session: providerSessionId, revision: input.revision },
  };
  yield* threads.dispatch(command).pipe(Effect.mapError(dispatchFailure));
  return { requestId: input.requestId, open: false };
});

/** The open cards an agent may still revise or withdraw. */
export const openSecretCards = (items: ReadonlyArray<OrchestrationV2TurnItem>, nowMs: number) =>
  items.filter(isStandingSecretCard).map((card) => ({
    requestId: RuntimeRequestId.make(card.id),
    revision: card.forkRevision,
    label: card.label,
    ...(card.forkSnoozedUntil && Date.parse(card.forkSnoozedUntil) > nowMs
      ? { snoozedUntil: card.forkSnoozedUntil }
      : {}),
  }));
