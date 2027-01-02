import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import { ensureForkProjectionIndexes } from "../orchestration-v2/forkSqliteIndexes.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";

// After an update, the server and a `t3` command can open a database from before both at once.
it.live("opens twice at once where columns are still to be added", () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped({ prefix: "t3-two-starts-" });
    const open = <A, E>(file: string, use: Effect.Effect<A, E, SqlClient.SqlClient>) =>
      use.pipe(
        Effect.provide(
          SqlitePersistence.layerFromPath(file).pipe(Layer.provide(NodeServices.layer)),
        ),
      );
    const columns = Effect.flatMap(
      SqlClient.SqlClient,
      (sql) => sql<{ readonly name: string }>`
        SELECT name FROM pragma_table_info('fork_tasks')
        UNION SELECT name FROM pragma_table_info('fork_task_blocks')`,
    );
    for (let attempt = 0; attempt < 6; attempt++) {
      const file = `${folder}/${attempt}.sqlite`;
      yield* open(
        file,
        Effect.flatMap(SqlClient.SqlClient, (sql) =>
          Effect.andThen(
            sql`ALTER TABLE fork_tasks DROP COLUMN snoozed_until`,
            sql`ALTER TABLE fork_tasks DROP COLUMN waiting_since`,
          ).pipe(Effect.andThen(sql`ALTER TABLE fork_task_blocks DROP COLUMN asked_json`)),
        ),
      );
      const opened = yield* Effect.all(
        [Effect.exit(open(file, columns)), Effect.exit(open(file, columns))],
        { concurrency: 2 },
      );
      for (const one of opened) {
        assert.isTrue(Exit.isSuccess(one), String(one));
        if (Exit.isSuccess(one))
          assert.includeMembers(
            one.value.map(({ name }) => name),
            ["snoozed_until", "waiting_since", "asked_json"],
          );
      }
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

// query_only refuses BEGIN IMMEDIATE, which every command would otherwise take on the live database.
it.effect("takes no write lock where nothing is missing", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`PRAGMA query_only = ON`;
    yield* ensureForkProjectionIndexes(sql);
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
