import type { ForkBotReport } from "@t3tools/contracts/forkBots";
import { forkMediaFiles } from "@t3tools/contracts/forkMedia";
import { ForkUpdateContent, forkUpdateContentIds } from "@t3tools/contracts/forkUpdates";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";

// Fork: each update's body and detail, apart from the report, whose every change rewrites the
// thread record. No event holds these rows, so rebuilding projections must leave this table alone.
// A row is saved before the report that points at it. A missing one leaves a headline and its link.
export const ensureForkUpdateContents = (sql: SqlClient.SqlClient) => sql`
  CREATE TABLE IF NOT EXISTS fork_update_contents (
    thread_id TEXT NOT NULL,
    update_id TEXT NOT NULL,
    content_json TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    PRIMARY KEY (thread_id, update_id)
  )`;

const ContentJson = Schema.fromJsonString(ForkUpdateContent);
const encodeContent = Schema.encodeEffect(ContentJson);
export const decodeForkUpdateContent = Schema.decodeUnknownOption(ContentJson);

/** The attachments of an update that are its own. A page belongs to the tool call that made it. */
export const forkUpdateFiles = (content: ForkUpdateContent | undefined): readonly string[] =>
  forkMediaFiles([...(content?.detail ? [content.detail] : []), ...(content?.media ?? [])]);

/** The files that go when a thread does. A page belongs to the tool call that made it. */
export const forkUpdateFileIds = (sql: SqlClient.SqlClient, threadId: string) =>
  sql<{ readonly content: string }>`
    SELECT content_json AS content FROM fork_update_contents
    WHERE thread_id = ${threadId}
  `.pipe(
    Effect.map((rows) => [
      ...new Set(
        rows.flatMap(({ content }) =>
          forkUpdateFiles(Option.getOrUndefined(decodeForkUpdateContent(content))),
        ),
      ),
    ]),
  );

/** The saved contents of these entries. One that is missing is left out. */
export const readForkUpdateContents = Effect.fn("ForkUpdateContents.read")(function* (
  sql: SqlClient.SqlClient,
  threadId: string,
  ids: readonly string[],
) {
  if (!ids.length) return new Map<string, ForkUpdateContent>();
  const rows = yield* sql<{ readonly id: string; readonly content: string }>`
    SELECT update_id AS id, content_json AS content FROM fork_update_contents
    WHERE thread_id = ${threadId} AND ${sql.in("update_id", ids)}`;
  return new Map(
    rows.flatMap(({ id, content }) =>
      Option.match(decodeForkUpdateContent(content), {
        onNone: () => [],
        onSome: (decoded) => [[id, decoded] as const],
      }),
    ),
  );
});

export const writeForkUpdateContent = Effect.fn("ForkUpdateContents.write")(function* (
  sql: SqlClient.SqlClient,
  threadId: string,
  id: string,
  content: ForkUpdateContent,
) {
  const json = yield* encodeContent(content);
  const now = DateTime.formatIso(yield* DateTime.now);
  yield* sql`
    INSERT INTO fork_update_contents (thread_id, update_id, content_json, saved_at)
    VALUES (${threadId}, ${id}, ${json}, ${now})
    ON CONFLICT (thread_id, update_id)
    DO UPDATE SET content_json = excluded.content_json, saved_at = excluded.saved_at`;
});

/** What moves with a bot thread. Its files and pages stay on the machine that has them. */
export const packForkUpdateContents = (
  sql: SqlClient.SqlClient,
  threadId: string,
  report: ForkBotReport | null | undefined,
) =>
  readForkUpdateContents(sql, threadId, [...forkUpdateContentIds(report)]).pipe(
    Effect.map((contents) =>
      Array.from(contents).flatMap(([id, { body, detail }]) => {
        const kept = detail?.attachmentId ? undefined : detail;
        return body || kept
          ? [
              {
                id,
                content: { ...(body ? { body } : {}), ...(kept ? { detail: kept } : {}) },
              },
            ]
          : [];
      }),
    ),
    Effect.catchCause((cause) =>
      Effect.logWarning("inbox: update contents stay behind", { threadId, cause }).pipe(
        Effect.as([]),
      ),
    ),
  );
