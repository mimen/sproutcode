import { assert, it } from "@effect/vitest";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { readAskedAbout } from "./forkFollowedRequests.ts";

const AT = "2026-12-03T10:00:00.000Z";

it.effect("counts only open questions that name the same pull request in their own field", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const ask = Effect.fn("test.ask")(function* (
      name: string,
      pullRequest: object | undefined,
      { thread = {}, status = "pending", context = "Checks pass." } = {},
    ) {
      const id = `fork:inbox:${name}:0`;
      yield* sql`
        INSERT INTO orchestration_v2_projection_threads (
          thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
          created_at, updated_at, archived_at, deleted_at, payload_json
        ) VALUES (${name}, 'app', ${name}, 'codex', 'full-access', 'default', ${AT}, ${AT},
          NULL, NULL, ${JSON.stringify({ title: name, ...thread })})`;
      yield* sql`
        INSERT INTO orchestration_v2_projection_runtime_requests (
          runtime_request_id, thread_id, node_id, kind, status, created_at, payload_json
        ) VALUES (${id}, ${name}, ${`node:${id}`}, 'user_input', ${status}, ${AT}, '{}')`;
      const question = {
        id: "decision-1",
        header: "PR",
        question: "Ship it?",
        options: [],
        forkRevision: 1,
        forkContext: context,
        ...(pullRequest ? { forkFacts: { pullRequest } } : {}),
      } as unknown as OrchestrationV2UserInputQuestion;
      const item = {
        id: `item:${id}`,
        threadId: name,
        runId: null,
        nodeId: `node:${id}`,
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 1,
        status: "waiting",
        title: null,
        startedAt: AT,
        completedAt: null,
        updatedAt: AT,
        type: "user_input_request",
        requestId: id,
        questions: [question],
        responseMode: "message",
      };
      yield* sql`
        INSERT INTO orchestration_v2_projection_turn_items (
          turn_item_id, thread_id, node_id, ordinal, type, status, updated_at, payload_json
        ) VALUES (${item.id}, ${name}, ${item.nodeId}, 1, 'user_input_request', 'waiting', ${AT},
          ${JSON.stringify(item)})`;
    });
    const same = { repository: "acme/app", number: 12 };
    yield* ask("same", same);
    yield* ask("spelled otherwise", { ...same, repository: "Acme/App", host: "GitHub.com" });
    yield* ask("other number", { ...same, number: 13 });
    yield* ask("other repository", { ...same, repository: "acme/site" });
    yield* ask("other host", { ...same, host: "git.acme.example" });
    yield* ask("only a link", undefined, { context: "https://github.com/acme/app/pull/12" });
    yield* ask("answered", same, { status: "resolved" });
    yield* ask("put away", same, { thread: { settledOverride: "settled" } });
    yield* ask("on another machine", same, { thread: { handoff: { state: "departed" } } });
    const found = yield* readAskedAbout(sql, [same]);
    assert.deepEqual(
      found.map(({ asker }) => asker),
      ["same", "spelled otherwise"],
    );
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
