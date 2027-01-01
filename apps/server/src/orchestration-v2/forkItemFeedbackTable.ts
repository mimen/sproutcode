import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { FORK_NOT_WORTH_ASKING, ForkItemFeedback } from "@t3tools/contracts/forkFeedback";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as Statement from "effect/sql/Statement";

// Fork: what the user thought of Inbox items, one row for each. No event holds these rows, so
// rebuilding projections must leave this table alone.
const createTable = (sql: SqlClient.SqlClient) => sql`
  CREATE TABLE IF NOT EXISTS fork_item_feedback (
    thread_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT,
    kinds_json TEXT,
    rating TEXT NOT NULL,
    reason TEXT,
    scope TEXT,
    words TEXT,
    at TEXT NOT NULL,
    rated_at TEXT NOT NULL,
    PRIMARY KEY (thread_id, item_id)
  )`;

/**
 * Ratings of updates used to sit in each bot's report. They move here whole. The report's schema no
 * longer knows them, so neither a later event nor a rebuild writes them back. Run again it finds
 * none, unless an older build ran in between: then the later rating of an item counts.
 */
const moveRatedUpdates = (sql: SqlClient.SqlClient) => {
  const rated = sql.literal(`CASE WHEN json_valid(t.payload_json)
    THEN json_extract(t.payload_json, '$.botReport.ratedUpdates') END`);
  // Reading every thread's JSON takes longer than looking for the word in it.
  const holds = sql.literal(`instr(t.payload_json, '"ratedUpdates"') > 0`);
  return sql.withTransaction(
    Effect.gen(function* () {
      yield* sql`
        INSERT INTO fork_item_feedback (thread_id, item_id, bot_id, type, title, url, kinds_json,
          rating, reason, scope, at, rated_at)
        SELECT t.thread_id, json_extract(r.value, '$.id'), json_extract(r.value, '$.botId'),
          'update', json_extract(r.value, '$.text'), json_extract(r.value, '$.url'),
          json_extract(r.value, '$.kinds'), json_extract(r.value, '$.rating'),
          json_extract(r.value, '$.reason'), json_extract(r.value, '$.scope'),
          json_extract(r.value, '$.at'), json_extract(r.value, '$.ratedAt')
        FROM orchestration_v2_projection_threads t, json_each(${rated}) r
        WHERE ${holds}
        ON CONFLICT (thread_id, item_id) DO UPDATE SET
          rating = excluded.rating, reason = excluded.reason, scope = excluded.scope,
          words = NULL, rated_at = excluded.rated_at
        WHERE excluded.rated_at > fork_item_feedback.rated_at`;
      yield* sql`
        UPDATE orchestration_v2_projection_threads AS t
        SET payload_json = json_remove(payload_json, '$.botReport.ratedUpdates')
        WHERE ${holds} AND ${rated} IS NOT NULL`;
    }),
  );
};

export const ensureForkItemFeedback = Effect.fn("ForkItemFeedback.ensure")(function* (
  sql: SqlClient.SqlClient,
) {
  yield* createTable(sql);
  yield* sql`CREATE INDEX IF NOT EXISTS fork_item_feedback_rated_idx
    ON fork_item_feedback (rated_at)`;
  yield* moveRatedUpdates(sql);
});

interface Row {
  readonly threadId: string;
  readonly itemId: string;
  readonly kinds: string | null;
}
const decodeKinds = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)));
const decodeFeedback = Schema.decodeUnknownOption(ForkItemFeedback);

/** The rows that match, newest rating first. One that cannot be read is left out. */
const readRows = (sql: SqlClient.SqlClient, where: Statement.Fragment, limit: number) =>
  sql<Row>`
    SELECT thread_id AS "threadId", item_id AS "itemId", bot_id AS "botId", type, title, url,
      kinds_json AS kinds, rating, reason, scope, words, at, rated_at AS "ratedAt"
    FROM fork_item_feedback WHERE ${where}
    ORDER BY rated_at DESC, item_id LIMIT ${limit}`.pipe(
    Effect.map((rows) =>
      rows.flatMap(({ threadId, kinds, ...row }) => {
        const said = Object.fromEntries(
          Object.entries({
            ...row,
            kinds: Option.getOrNull(decodeKinds(kinds)),
          }).filter(([, value]) => value !== null),
        );
        return Option.match(decodeFeedback(said), {
          onNone: () => [],
          onSome: (feedback) => [{ threadId, feedback }],
        });
      }),
    ),
  );

/** What the user thought of one item, or undefined. */
export const readForkItemFeedback = (
  sql: SqlClient.SqlClient,
  threadId: ThreadId,
  itemId: string,
) =>
  readRows(sql, sql`thread_id = ${threadId} AND item_id = ${itemId}`, 1).pipe(
    Effect.map(([row]) => row?.feedback),
  );

/** The feedback on these items, by `forkFeedbackKey`. */
export const readForkFeedbackOn = (
  sql: SqlClient.SqlClient,
  items: ReadonlyArray<{ readonly threadId: string; readonly itemId: string }>,
) =>
  items.length
    ? readRows(
        sql,
        sql`(thread_id, item_id) IN (
          SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]')
          FROM json_each(${JSON.stringify(items.map(({ threadId, itemId }) => [threadId, itemId]))}))`,
        items.length,
      ).pipe(
        Effect.map(
          (rows) =>
            new Map(
              rows.map(({ threadId, feedback }) => [
                forkFeedbackKey(threadId, feedback.itemId),
                feedback,
              ]),
            ),
        ),
      )
    : Effect.succeed(new Map<string, ForkItemFeedback>());

export const forkFeedbackKey = (threadId: string, itemId: string) => `${threadId}\n${itemId}`;

const VERDICT_ROWS = 1000;
/** The latest ratings of these threads' updates. */
export const readRatedUpdates = (sql: SqlClient.SqlClient, threadIds: readonly string[]) =>
  threadIds.length
    ? readRows(sql, sql`type = 'update' AND ${sql.in("thread_id", threadIds)}`, VERDICT_ROWS).pipe(
        Effect.map((rows) => rows.map(({ feedback }) => feedback)),
      )
    : Effect.succeed([]);

const RECENT = 20;
/**
 * What an agent reads: the latest, and older "Not worth asking" beside them, since that one lasts. A
 * settled or archived bot's ratings still say what the user likes.
 */
export const readRecentFeedback = Effect.fn("ForkItemFeedback.recent")(function* (
  sql: SqlClient.SqlClient,
) {
  const kept = sql`EXISTS (SELECT 1 FROM orchestration_v2_projection_threads t
    WHERE t.thread_id = fork_item_feedback.thread_id AND t.deleted_at IS NULL)`;
  const latest = yield* readRows(sql, kept, RECENT);
  if (latest.length < RECENT) return latest.map(({ feedback }) => feedback);
  const known = new Set(
    latest.map(({ threadId, feedback }) => forkFeedbackKey(threadId, feedback.itemId)),
  );
  const lasting = yield* readRows(
    sql,
    sql`rating = 'less' AND reason = ${FORK_NOT_WORTH_ASKING} AND ${kept}`,
    2 * RECENT,
  );
  return [
    ...latest,
    ...lasting
      .filter(({ threadId, feedback }) => !known.has(forkFeedbackKey(threadId, feedback.itemId)))
      .slice(0, RECENT),
  ].map(({ feedback }) => feedback);
});

/** Everything on one thread's items, for a bot that moves to another machine. */
export const packForkItemFeedback = (sql: SqlClient.SqlClient, threadId: string) =>
  readRows(sql, sql`thread_id = ${threadId}`, VERDICT_ROWS).pipe(
    Effect.map((rows) => rows.map(({ feedback }) => feedback)),
    Effect.catchCause((cause) =>
      Effect.logWarning("inbox: feedback stays behind", { threadId, cause }).pipe(Effect.as([])),
    ),
  );

export const saveForkItemFeedback = (
  sql: SqlClient.SqlClient,
  threadId: ThreadId,
  feedback: ForkItemFeedback,
) => sql`
  INSERT INTO fork_item_feedback ${sql.insert({
    thread_id: threadId,
    item_id: feedback.itemId,
    bot_id: feedback.botId,
    type: feedback.type,
    title: feedback.title,
    url: feedback.url ?? null,
    kinds_json: feedback.kinds?.length ? JSON.stringify(feedback.kinds) : null,
    rating: feedback.rating,
    reason: feedback.reason ?? null,
    scope: feedback.scope ?? null,
    words: feedback.words ?? null,
    at: feedback.at,
    rated_at: feedback.ratedAt,
  })}
  ON CONFLICT (thread_id, item_id) DO UPDATE SET
    type = excluded.type, title = excluded.title, url = excluded.url,
    kinds_json = excluded.kinds_json, rating = excluded.rating, reason = excluded.reason,
    scope = excluded.scope, words = excluded.words, rated_at = excluded.rated_at`;

/** What the commands on an item need of this table. */
export const forkItemFeedbackStore = <E>(
  sql: SqlClient.SqlClient,
  failed: (threadId: ThreadId) => (cause: unknown) => E,
) => ({
  read: (threadId: ThreadId, itemId: string) =>
    readForkItemFeedback(sql, threadId, itemId).pipe(Effect.mapError(failed(threadId))),
  save: (threadId: ThreadId, feedback: ForkItemFeedback) =>
    saveForkItemFeedback(sql, threadId, feedback).pipe(
      Effect.mapError(failed(threadId)),
      Effect.asVoid,
    ),
  remove: (threadId: ThreadId, itemId: string) =>
    sql`DELETE FROM fork_item_feedback
      WHERE thread_id = ${threadId} AND item_id = ${itemId}`.pipe(
      Effect.mapError(failed(threadId)),
      Effect.asVoid,
    ),
});
export type ForkItemFeedbackStore<E> = ReturnType<typeof forkItemFeedbackStore<E>>;
