import type { ForkInboxRow } from "@t3tools/contracts/forkInboxList";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import { makeForkInboxIndex } from "../orchestration-v2/ForkInboxIndex.ts";

type OpenRequest = ForkInboxRow & { readonly thread: string };

/** fork: inbox. What every thread on this machine has in the user's Inbox, with the thread's title. */
export class ForkOpenRequests extends Context.Reference<{
  readonly list: Effect.Effect<ReadonlyArray<OpenRequest>, { readonly message: string }>;
}>("t3/mcp/ForkOpenRequests", { defaultValue: () => ({ list: Effect.succeed([]) }) }) {}

export const layer = Layer.effect(
  ForkOpenRequests,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const index = yield* makeForkInboxIndex;
    return ForkOpenRequests.of({
      list: Effect.gen(function* () {
        const { rows } = yield* index.list();
        if (rows.length === 0) return [];
        const threads = yield* sql<{ readonly id: string; readonly title: string }>`
          SELECT thread_id AS id, json_extract(payload_json, '$.title') AS title
          FROM orchestration_v2_projection_threads
          WHERE ${sql.in("thread_id", [...new Set(rows.map(({ threadId }) => threadId))])}`;
        const titles = new Map(threads.map(({ id, title }) => [id, title]));
        return rows.map((row) => ({ ...row, thread: titles.get(row.threadId) ?? "" }));
      }).pipe(Effect.mapError(() => ({ message: "Could not read the Inbox." }))),
    });
  }),
);
