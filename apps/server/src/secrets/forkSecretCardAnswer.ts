// Answers a secure card that outlived its run. Upstream's cards hand their ref to a waiting tool call.
import { CommandId, type SecretRef, type ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  accessChoices,
  type ForkAccessAct,
  type ForkAccessChoices,
} from "@t3tools/contracts/forkAccessCard";
import {
  forkAccessPressedNote,
  forkSecretDeclinedNote,
  forkSecretSavedNote,
} from "@t3tools/contracts/forkSecretCards";
import { SecretRequestError } from "@t3tools/contracts/secretRequest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type { ServerSecretStore } from "../auth/ServerSecretStore.ts";
import * as Metrics from "../observability/Metrics.ts";
import type { SecretCard } from "../orchestration-v2/ForkSecretCards.ts";
import type { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";

type FieldName = string | undefined;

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

const storeFailed = (cause: unknown) => new SecretRequestError({ reason: "store_failed", cause });

/** Shares the refs, the store and the private files of `SecretRequests`, whose sweeps then cover them. */
export const makeSecretCardAnswer = Effect.fnUntraced(function* <EncodeError>(
  refs: {
    readonly refFor: (
      threadId: ThreadId,
      itemId: string,
      field?: string,
    ) => Effect.Effect<SecretRef>;
    readonly storeName: (ref: SecretRef) => string;
    readonly encodeStored: (stored: {
      readonly projectId: string;
      readonly value: string;
      readonly savedAt: number;
    }) => Effect.Effect<string, EncodeError>;
    readonly store: Pick<ServerSecretStore["Service"], "set">;
    readonly removeLogged: (name: string) => Effect.Effect<boolean>;
  },
  files: {
    readonly dir: string | undefined;
    readonly write: (
      dir: string,
      file: string,
      value: string,
    ) => Effect.Effect<void, SecretRequestError>;
  },
  dispatch: ThreadManagementService["Service"]["dispatch"],
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const fileFor = (dir: string, ref: SecretRef) => path.join(dir, ref.split(":")[1] ?? "");

  /** Puts one value where the agent is allowed to reach it, and says where that is. */
  const hand = Effect.fnUntraced(function* (
    card: SecretCard,
    ref: SecretRef,
    stored: { readonly projectId: string; readonly value: string; readonly savedAt: number },
  ) {
    if (card.delivery === "file") {
      if (files.dir === undefined) return yield* new SecretRequestError({ reason: "store_failed" });
      const file = fileFor(files.dir, ref);
      yield* files.write(files.dir, file, stored.value);
      return file;
    }
    const encoded = yield* refs.encodeStored(stored).pipe(Effect.orDie);
    yield* refs.store
      .set(refs.storeName(ref), new TextEncoder().encode(encoded))
      .pipe(Effect.mapError(storeFailed));
    return ref;
  });

  return Effect.fn("SecretRequests.answerCard")(
    function* (
      card: SecretCard,
      projectId: string,
      answer: ReadonlyArray<readonly [FieldName, string]> | ForkAccessAct | undefined,
      picked?: ForkAccessChoices,
    ) {
      const { threadId, id, forkRevision: revision = 1, forkAccess: access } = card;
      const act = answer !== undefined && "act" in answer ? answer.act : undefined;
      const values = answer === undefined || "act" in answer ? undefined : answer;
      const choices = answer === undefined || !access ? [] : accessChoices(access, picked);
      // Only a card without a value takes a bare press, or the user would think they had entered one.
      if (
        act === "reopen" ||
        choices === undefined ||
        (act !== undefined && !access) ||
        (act === "press" && access?.enter !== "none") ||
        (act === "vault" && access?.vault !== true)
      )
        return yield* new SecretRequestError({ reason: "fields_mismatch" });
      // The next step of a sign-in must not replace the value the agent still uses for this one.
      const refFor = (name: FieldName) =>
        refs.refFor(threadId, access ? `${id}#${revision}` : id, name);
      const savedAt = yield* Clock.currentTimeMillis;
      const secretStatus = answer === undefined ? "declined" : "saved";
      const clear = Effect.forEach(values ?? [], ([name]) =>
        Effect.gen(function* () {
          const ref = yield* refFor(name);
          yield* refs.removeLogged(refs.storeName(ref));
          if (files.dir !== undefined)
            yield* fileSystem
              .remove(fileFor(files.dir, ref), { force: true })
              .pipe(
                Effect.catch(() => Effect.logWarning("Could not delete a refused secret's file")),
              );
        }),
      );
      yield* Effect.gen(function* () {
        const handed = yield* Effect.forEach(values ?? [], ([name, value]) =>
          refFor(name).pipe(
            Effect.flatMap((ref) => hand(card, ref, { projectId, value, savedAt })),
            Effect.map((where) => [name, where] as const),
          ),
        );
        yield* dispatch({
          type: "fork.secret-card.record",
          // Timed, so a retry after a refused attempt is a new command. The card takes one answer.
          commandId: CommandId.make(`secret-card:${id}:${revision}:${secretStatus}:${savedAt}`),
          threadId,
          turnItemId: id,
          change: {
            type: "answer",
            revision,
            secretStatus,
            choices,
            ...(act === "vault" ? { vault: true } : {}),
            ...(values === undefined ? {} : { handed: true }),
            wake:
              answer === undefined
                ? forkSecretDeclinedNote(card)
                : act === undefined
                  ? forkSecretSavedNote(card, handed, choices)
                  : forkAccessPressedNote(card, act, choices),
          },
        }).pipe(
          Effect.mapError((cause) => new SecretRequestError({ reason: "record_failed", cause })),
        );
      }).pipe(Effect.onError(() => clear));
      yield* Metrics.increment(Metrics.secretRequestsTotal, { status: secretStatus });
    },
    // A client that leaves mid-answer must not delete a value whose message is already on its way.
    Effect.uninterruptible,
  );
});

/** Lets the user fill in a card again whose value was never confirmed. */
export const reopenSecretCard = Effect.fn("SecretRequests.reopenCard")(function* (
  dispatch: ThreadManagementService["Service"]["dispatch"],
  { id, threadId }: Pick<SecretCard, "id" | "threadId">,
  revision: number | undefined,
) {
  const now = yield* Clock.currentTimeMillis;
  yield* dispatch({
    type: "fork.secret-card.record",
    commandId: CommandId.make(`secret-card:${id}:${revision}:reopen:${now}`),
    threadId,
    turnItemId: id,
    change: { type: "reopen", revision: revision ?? 1 },
  }).pipe(Effect.mapError((cause) => new SecretRequestError({ reason: "changed", cause })));
});
