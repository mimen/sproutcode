import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as SqlClient from "effect/sql/SqlClient";

import { makeForkBotsDirectory } from "../orchestration-v2/forkBotsDirectory.ts";
import {
  FORK_RULES_PATH,
  type ForkRulesNow,
  NO_FORK_RULES,
  parseForkRules,
  withForkRuleStops,
} from "./forkRulesFile.ts";
import { readForkRuleStops } from "./forkRulesTable.ts";

/** Fork: rules. The rules as they hold here now, read fresh on every call. None without the file. */
export const makeForkRulesReader = Effect.fn("ForkRules.reader")(function* (
  sql: SqlClient.SqlClient | undefined,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* makeForkBotsDirectory;
  return Effect.gen(function* () {
    const dir = yield* directory;
    if (dir === null) return NO_FORK_RULES as ForkRulesNow;
    const contents = yield* fileSystem
      .readFileString(path.join(dir, FORK_RULES_PATH))
      .pipe(Effect.option);
    if (contents._tag === "None") return NO_FORK_RULES as ForkRulesNow;
    const file = parseForkRules(contents.value);
    if (file.problems.length)
      yield* Effect.logWarning("rules: some cannot be read", { problems: file.problems });
    const stops = sql
      ? yield* readForkRuleStops(sql).pipe(NodeSqliteClient.readOnly)
      : new Map<string, string>();
    return { ...file, rules: withForkRuleStops(file.rules, stops) } as ForkRulesNow;
  });
});
