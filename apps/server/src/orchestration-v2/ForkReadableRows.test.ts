import { assert, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2AppThread } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as CommaDraftCards from "../forkCommaDrafts/CommaDraftCards.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ForkBotLimits from "./ForkBotLimits.ts";
import { makeForkBotQuestions } from "./ForkBotQuestions.ts";
import { makeForkInboxIndex } from "./ForkInboxIndex.ts";
import { standingSecretCard } from "./ForkSecretCards.ts";

const AT = "2026-12-03T10:00:00.000Z";
const CONVERSATION = "j57sk123abc45d67e89fg012h3ij456k";

/** One thread with an open and a closed request, two drafts, a secure card and a failed run. */
const seedThread = Effect.fnUntraced(function* (id: string) {
  const sql = yield* SqlClient.SqlClient;
  const now = DateTime.formatIso(yield* DateTime.now);
  yield* sql`INSERT INTO orchestration_v2_projection_threads (
      thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
      created_at, updated_at, payload_json
    ) VALUES (${id}, 'project:1', ${id}, 'codex', 'full-access', 'default', ${AT}, ${AT},
      ${JSON.stringify({ botId: id })})`;
  const item = (key: string, type: string, status: string, payload: object) =>
    sql`INSERT INTO orchestration_v2_projection_turn_items (
        turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json
      ) VALUES (${key}, ${id}, ${`run:${id}`}, ${`node:${key}`}, 1, ${type}, ${status}, ${now},
        ${JSON.stringify({ startedAt: AT, ...payload })})`;
  for (const state of ["pending", "resolved"]) {
    const requestId = `fork:inbox:${id}:${state}`;
    yield* sql`INSERT INTO orchestration_v2_projection_runtime_requests (
        runtime_request_id, thread_id, node_id, kind, status, created_at, payload_json
      ) VALUES (${requestId}, ${id}, ${`node:asked:${requestId}`}, 'user_input', ${state}, ${AT},
        ${JSON.stringify({ responseCapability: { type: "message" } })})`;
    yield* item(`asked:${requestId}`, "user_input_request", "waiting", {
      requestId,
      questions: [
        {
          id: "decision-1",
          header: "Tent",
          question: "Accept the tent quote?",
          options: [],
          forkRevision: 1,
          forkFacts: { replyConversationId: CONVERSATION, replySince: 40 },
        },
      ],
      ...(state === "resolved" ? { completedAt: AT, forkSettledAs: "Yes" } : {}),
    });
  }
  for (const draftStatus of ["open", "sent"]) {
    yield* item(`comma-draft:${id}:${draftStatus}`, "comma_draft", "completed", {
      draftStatus,
      draftId: "draft",
      draftUpdatedAt: 1,
      conversationId: CONVERSATION,
      platform: "imessage",
      recipientName: "Ana",
      text: "See you Friday",
      url: "https://example.com/draft",
      ...(draftStatus === "sent" ? { completedAt: AT } : {}),
    });
  }
  yield* item(`card:${id}`, "secret_request", "waiting", {
    secretStatus: "pending",
    label: "GitHub",
    forkRevision: 1,
  });
  yield* item(`limit:${id}`, "error", "failed", { failure: { class: "usage_limit" } });
  yield* sql`INSERT INTO orchestration_v2_projection_runs (
      run_id, thread_id, ordinal, provider, provider_instance_id, status, requested_at,
      completed_at, payload_json
    ) VALUES (${`run:${id}`}, ${id}, 1, 'codex', 'codex', 'failed', ${now}, ${now},
      ${JSON.stringify({ modelSelection: { instanceId: "codex", model: "gpt-5.4" } })})`;
});

const seed = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* seedThread("damaged");
  yield* seedThread("healthy");
  for (const table of ["runs", "turn_items"])
    yield* sql`UPDATE ${sql.literal(`orchestration_v2_projection_${table}`)}
      SET payload_json = '{' WHERE thread_id = 'damaged'`;
});
const layerTest = Layer.mergeAll(
  CommaDraftCards.layer,
  ForkBotLimits.layer,
  Layer.effectDiscard(seed),
).pipe(
  Layer.provideMerge(ServerSettings.layerTest()),
  Layer.provideMerge(SqlitePersistence.layerMemory),
);

// regression: one damaged record used to empty the Inbox and stop every bot from starting.
it.layer(layerTest)("reads across threads with one damaged thread", (it) => {
  it.effect("the Inbox list keeps every other thread's requests, drafts and cards", () =>
    Effect.gen(function* () {
      const { rows } = yield* (yield* makeForkInboxIndex).list();
      assert.sameMembers(
        rows.map(({ threadId }) => threadId as string),
        ["healthy", "healthy", "healthy"],
      );
    }),
  );

  it.effect("the Inbox history does too", () =>
    Effect.gen(function* () {
      const { rows } = yield* (yield* makeForkInboxIndex).history();
      assert.sameMembers(
        rows.map(({ threadId }) => threadId as string),
        ["healthy", "healthy"],
      );
    }),
  );

  it.effect("so do the questions older apps read", () =>
    Effect.gen(function* () {
      const read = yield* makeForkBotQuestions;
      const { questions, drafts, secretItems } = yield* read({});
      for (const listed of [questions, drafts ?? [], secretItems ?? []])
        assert.deepEqual(
          listed.map(({ threadId }) => threadId as string),
          ["healthy"],
        );
    }),
  );

  it.effect("replies are still followed", () =>
    Effect.gen(function* () {
      const watches = yield* (yield* CommaDraftCards.CommaDraftCards).replyWatches();
      assert.deepEqual(
        watches.map(({ threadId }) => threadId as string),
        ["healthy"],
      );
    }),
  );

  it.effect("a bot can still be placed", () =>
    Effect.gen(function* () {
      const limits = yield* ForkBotLimits.ForkBotLimits;
      const codex = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" };
      assert.isNotNull(
        yield* limits.place({
          id: ThreadId.make("healthy"),
          projectId: "project:1",
          archivedAt: null,
          deletedAt: null,
          lineage: { relationshipToParent: null },
          botId: "healthy",
          modelSelection: codex,
        } as OrchestrationV2AppThread),
      );
    }),
  );

  it.effect("a thread shows the newest card it can read", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      for (const [id, at, payload] of [
        ["newest", "2099-01-02T00:00:00.000Z", '{"forkRevision":1,"label":"newest"}'],
        ["older", "2099-01-01T00:00:00.000Z", '{"forkRevision":1,"label":"older"}'],
        ["unreadable", "2099-01-03T00:00:00.000Z", "{"],
      ] as const)
        yield* sql`INSERT INTO orchestration_v2_projection_turn_items (
            turn_item_id, thread_id, ordinal, type, status, updated_at, payload_json
          ) VALUES (${id}, 'healthy', 9, 'secret_request', 'waiting', ${at}, ${payload})`;
      const cards = yield* sql<{ readonly id: string; readonly card: string | null }>`
        SELECT t.thread_id AS id, ${standingSecretCard(sql)} AS card
        FROM orchestration_v2_projection_threads t ORDER BY t.thread_id`;
      assert.deepEqual(cards, [
        { id: "damaged", card: null },
        { id: "healthy", card: '{"forkRevision":1,"label":"newest"}' },
      ]);
    }),
  );
});
