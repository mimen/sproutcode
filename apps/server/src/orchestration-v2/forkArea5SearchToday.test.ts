import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import { EventId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { withForkFacts, withoutForkFacts } from "@t3tools/contracts/forkInboxFacts";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { upgradeFleetMessageSearch } from "./ForkFleetSearch.ts";
import { readToday } from "./ForkToday.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ThreadSearch from "./ThreadSearch.ts";

const AT = "2026-12-24T12:00:00.000Z";
const AT_UTC = DateTime.makeUnsafe(AT);
const providerInstanceId = ProviderInstanceId.make("codex");

const layerSearch = Layer.mergeAll(
  ThreadSearch.layer,
  ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest)),
  ProjectStore.layer,
).pipe(Layer.provideMerge(SqlitePersistence.layerMemory));

const createThreadEvent = (threadId: ThreadId, projectId: ProjectId, title: string) => ({
  id: EventId.make(`created:${threadId}`),
  type: "thread.created" as const,
  threadId,
  providerInstanceId,
  occurredAt: AT_UTC,
  payload: {
    createdBy: "user" as const,
    creationSource: "web" as const,
    id: threadId,
    projectId,
    title,
    providerInstanceId,
    modelSelection: { instanceId: providerInstanceId, model: "gpt-5" },
    runtimeMode: "full-access" as const,
    interactionMode: "default" as const,
    branch: null,
    worktreePath: null,
    linkedPullRequest: null,
    branchPullRequest: null,
    activeProviderThreadId: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    forkedFrom: null,
    createdAt: AT_UTC,
    updatedAt: AT_UTC,
    archivedAt: AT_UTC,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
  },
});

it.effect(
  "backfills CJK search for archived threads, handles empty multi-select, and skips rolled-back picker answers (V8, V9)",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const projects = yield* ProjectStore.ProjectStoreV2;
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const search = yield* ThreadSearch.ThreadSearch;

      const projectId = ProjectId.make("p1");
      const tOk = ThreadId.make("t-ok");
      const tRb = ThreadId.make("t-rb");
      yield* projects.apply({
        sequence: 0,
        eventId: EventId.make("created:p1"),
        aggregateKind: "project",
        aggregateId: projectId,
        occurredAt: AT,
        commandId: null,
        causationEventId: null,
        correlationId: null,
        metadata: {},
        type: "project.created",
        payload: {
          projectId,
          title: "Proj",
          workspaceRoot: "/tmp/p1",
          defaultModelSelection: null,
          scripts: [],
          createdAt: AT,
          updatedAt: AT,
        },
      });
      yield* projections.apply(createThreadEvent(tOk, projectId, "Archived CJK"));
      yield* projections.apply(createThreadEvent(tRb, projectId, "Rolled Back"));
      yield* sql`INSERT INTO orchestration_v2_projection_messages
        (message_id, thread_id, role, streaming, created_at, updated_at, payload_json, cjk_bigrams)
        VALUES ('m1', ${tOk}, 'user', 0, ${AT}, ${AT}, '{"text":"東京検索"}', '東京 京検 検索')`;

      // Simulate pre-fix database: remove marker and delete archived CJK index row.
      yield* sql`DELETE FROM orchestration_v2_projection_metadata WHERE projection_name = 'fork:cjk-archived-search-v1'`;
      yield* sql`DELETE FROM orchestration_v2_message_cjk_search`;
      yield* upgradeFleetMessageSearch(sql);

      const [cjk] = yield* sql<{ readonly count: number }>`
        SELECT COUNT(*) AS count FROM orchestration_v2_message_cjk_search
      `;
      assert.strictEqual(cjk?.count, 1);

      // Picker answers: empty multi-select array keeps sibling questions searchable; rolled-back run is excluded.
      yield* sql`INSERT INTO orchestration_v2_projection_runs (run_id, thread_id, ordinal, provider, provider_instance_id, status, requested_at, payload_json)
        VALUES ('r-ok', ${tOk}, 1, 'codex', 'codex', 'completed', ${AT}, '{}'),
               ('r-rb', ${tRb}, 1, 'codex', 'codex', 'rolled_back', ${AT}, '{}')`;
      yield* sql`INSERT INTO orchestration_v2_projection_nodes (node_id, thread_id, run_id, root_node_id, kind, status, payload_json)
        VALUES ('n-ok', ${tOk}, 'r-ok', 'n-ok', 'tool_call', 'completed', '{}'),
               ('n-rb', ${tRb}, 'r-rb', 'n-rb', 'tool_call', 'completed', '{}')`;
      yield* sql`INSERT INTO orchestration_v2_projection_runtime_requests
        (runtime_request_id, thread_id, node_id, kind, status, created_at, resolved_at, payload_json)
        VALUES ('req-ok', ${tOk}, 'n-ok', 'user_input', 'resolved', ${AT}, ${AT},
                '{"answers":{"EmptyMulti":[],"KeepKey":"needle-ok"}}'),
               ('req-rb', ${tRb}, 'n-rb', 'user_input', 'resolved', ${AT}, ${AT},
                '{"answers":{"RolledKey":"needle-rb"}}')`;

      const hits = (yield* search.searchThreads({ query: "needle", projectId })).matches;
      assert.deepStrictEqual(
        hits.map((h) => h.threadId),
        [tOk],
      );
    }).pipe(Effect.provide(layerSearch)),
);

it.effect(
  "closes Today links for dismissed/cancelled direct t3_ask_user items (V12) and deduplicates revised fact lines (V13)",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO orchestration_v2_projection_turn_items
        (turn_item_id, thread_id, node_id, ordinal, type, status, updated_at, payload_json)
        VALUES ('item:fork:inbox:dismissed', 'bot-1', 'n1', 1, 'user_input_request', 'cancelled', ${AT},
                '{"requestId":"fork:inbox:dismissed","questions":[{"question":"Ship?"}]}')`;

      const today = yield* readToday(
        sql,
        {
          day: "2026-12-24",
          timeZone: "America/Los_Angeles",
          at: "2026-12-24T00:00:00.000Z",
          threadId: ThreadId.make("bot-1"),
          botId: "chief",
          lines: [
            {
              text: "Decide on ship",
              links: [{ threadId: ThreadId.make("bot-1"), key: "fork:inbox:dismissed" }],
            },
          ],
        } as never,
        [],
        new Map(),
      );
      assert.deepStrictEqual(today.closed, [
        { threadId: ThreadId.make("bot-1"), key: "fork:inbox:dismissed" },
      ]);

      const oldFacts = [{ label: "Phone", value: "555-0100" }] as const;
      const newFacts = [{ label: "Phone", value: "555-0199" }] as const;
      const initial = withForkFacts("Call venue", oldFacts);
      const revised = withForkFacts(withoutForkFacts(initial, oldFacts), newFacts);
      assert.strictEqual(revised, "Call venue\n\n- **Phone:** 555-0199");
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
