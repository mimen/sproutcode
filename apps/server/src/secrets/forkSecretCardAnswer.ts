// Answers a secure card that outlived its run. Upstream's cards hand their ref to a waiting tool call.
import { CommandId, type SecretRef, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { SECRET_REQUEST_UNSAVED_NOTE, SecretRequestError } from "@t3tools/contracts/secretRequest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import type { SecretCard } from "../orchestration-v2/ForkSecretCards.ts";
import type { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import * as Metrics from "../observability/Metrics.ts";

type FieldName = string | undefined;
type Failing = Effect.Effect<unknown, SecretRequestError>;

/** Refuses an answer to a card that closed, or to words the user no longer sees. */
export const checkSecretCard = (
  card: Pick<SecretCard, "secretStatus" | "forkRevision">,
  revision: number | undefined,
) =>
  card.secretStatus === "cancelled"
    ? new SecretRequestError({ reason: "closed" })
    : card.secretStatus === "pending" &&
        card.forkRevision !== undefined &&
        revision !== undefined &&
        revision !== card.forkRevision
      ? new SecretRequestError({ reason: "changed" })
      : Effect.void;

const line = (label: string) => label.trim().replace(/\s+/g, " ");

function savedNote(card: SecretCard, handed: ReadonlyArray<readonly [FieldName, string]>) {
  const head = `[Secret saved · ${line(card.label)} · ${card.id}]`;
  if (card.delivery !== "file")
    return `${head}\nsecretRef: ${handed[0]?.[1]}\nOne use, within 24 hours. Pass it to the T3 tool that needs it. You never see the value.`;
  const files = handed.map(([name, file]) => (name ? `${name}: ${file}` : `file: ${file}`));
  return `${head}\n${files.join("\n")}\nRead it only inside commands and never print it. Deleted after 24 hours.`;
}

const declinedNote = (card: SecretCard) =>
  `[Secret declined · ${line(card.label)} · ${card.id}]\n${SECRET_REQUEST_UNSAVED_NOTE.declined}`;

export const makeSecretCardAnswer = (secrets: {
  readonly refFor: (
    threadId: ThreadId,
    itemId: string,
    field: FieldName,
  ) => Effect.Effect<SecretRef>;
  readonly fileFor: (ref: SecretRef) => Effect.Effect<string, SecretRequestError>;
  readonly store: (
    ref: SecretRef,
    stored: { readonly projectId: string; readonly value: string; readonly savedAt: number },
  ) => Failing;
  readonly write: (file: string, value: string) => Failing;
  readonly discard: (ref: SecretRef) => Effect.Effect<unknown>;
  readonly dispatch: ThreadManagementService["Service"]["dispatch"];
}) =>
  Effect.fn("SecretRequests.answerCard")(
    function* (
      card: SecretCard,
      projectId: string,
      values: ReadonlyArray<readonly [FieldName, string]> | undefined,
    ) {
      const { threadId, id, forkRevision: revision = 1 } = card;
      const now = yield* Clock.currentTimeMillis;
      const names: ReadonlyArray<FieldName> = card.fields?.map(({ name }) => name) ?? [undefined];
      const clear = Effect.forEach(names, (name) =>
        secrets.refFor(threadId, id, name).pipe(Effect.flatMap(secrets.discard)),
      );
      const secretStatus = values === undefined ? "declined" : "saved";
      yield* Effect.gen(function* () {
        const handed = yield* Effect.forEach(values ?? [], ([name, value]) =>
          Effect.gen(function* () {
            const ref = yield* secrets.refFor(threadId, id, name);
            if (card.delivery !== "file") {
              yield* secrets.store(ref, { projectId, value, savedAt: now });
              return [name, ref] as const;
            }
            const file = yield* secrets.fileFor(ref);
            yield* secrets.write(file, value);
            return [name, file] as const;
          }),
        );
        yield* secrets
          .dispatch({
            type: "fork.secret-card.record",
            // Timed, so a retry after a refused attempt is a new command. The card allows one answer.
            commandId: CommandId.make(`secret-card:${id}:${revision}:${secretStatus}:${now}`),
            threadId,
            turnItemId: id,
            change: {
              type: "answer",
              revision,
              secretStatus,
              wake: values === undefined ? declinedNote(card) : savedNote(card, handed),
            },
          })
          .pipe(
            Effect.mapError((cause) => new SecretRequestError({ reason: "record_failed", cause })),
          );
      }).pipe(Effect.onError(() => clear));
      yield* Metrics.increment(Metrics.secretRequestsTotal, { status: secretStatus });
    },
    // A client that leaves mid-answer must not delete a value whose message is already on its way.
    Effect.uninterruptible,
  );
