import { assert, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { withForkFacts, withoutForkFacts } from "@t3tools/contracts/forkInboxFacts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { pickerAnswerHitsQuery, upgradeFleetMessageSearch } from "./ForkFleetSearch.ts";
import { readToday } from "./ForkToday.ts";

const AT = "2026-12-24T12:00:00.000Z";

it.effect(
  "backfills CJK search for archived threads, handles empty multi-select, and skips rolled-back picker answers (V8, V9)",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO projection_projects (project_id, title, workspace_root, default_model_selection_json, scripts_json, created_at, updated_at)
        VALUES ('p1', 'Proj', '/tmp/p1', '{}', '[]', ${AT}, ${AT})`;
      yield* sql`INSERT INTO orchestration_v2_projection_threads
        (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, archived_at, payload_json)
        VALUES ('t1', 'p1', 'Archived CJK', 'codex', 'full-access', 'default', ${AT}, ${AT}, ${AT}, '{}')`;
      yield* sql`INSERT INTO orchestration_v2_projection_messages
        (message_id, thread_id, role, streaming, created_at, updated_at, payload_json, cjk_bigrams)
        VALUES ('m1', 't1', 'user', 0, ${AT}, ${AT}, '{"text":"東京検索"}', '東京 京検 検索')`;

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
        VALUES ('r-ok', 't1', 1, 'codex', 'codex', 'completed', ${AT}, '{}'),
               ('r-rb', 't1', 2, 'codex', 'codex', 'rolled_back', ${AT}, '{}')`;
      yield* sql`INSERT INTO orchestration_v2_projection_nodes (node_id, thread_id, run_id, root_node_id, kind, status, payload_json)
        VALUES ('n-ok', 't1', 'r-ok', 'n-ok', 'tool_call', 'completed', '{}'),
               ('n-rb', 't1', 'r-rb', 'n-rb', 'tool_call', 'completed', '{}')`;
      yield* sql`INSERT INTO orchestration_v2_projection_runtime_requests
        (runtime_request_id, thread_id, node_id, kind, status, created_at, resolved_at, payload_json)
        VALUES ('req-ok', 't1', 'n-ok', 'user_input', 'resolved', ${AT}, ${AT},
                '{"answers":{"EmptyMulti":[],"KeepKey":"needle-ok"}}'),
               ('req-rb', 't1', 'n-rb', 'user_input', 'resolved', ${AT}, ${AT},
                '{"answers":{"RolledKey":"needle-rb"}}')`;

      const hits = yield* pickerAnswerHitsQuery(sql, {
        substrings: JSON.stringify([{ token: "needle", accentInsensitive: "*needle*" }]),
        hitLimit: 10,
        projectIds: null,
        excludedThreadIds: "[]",
      });
      assert.deepStrictEqual(
        hits.map((h) => (h as { readonly messageId: string }).messageId),
        ["req-ok"],
      );
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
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
