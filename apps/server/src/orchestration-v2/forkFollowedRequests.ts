import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxPullRequestRef } from "@t3tools/contracts/forkInboxFacts";
import { OrchestrationV2TurnItemJson } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as Statement from "effect/sql/Statement";

import { askedPullRequest, type FollowedRequest, pullRequestKey } from "./ForkInboxFollowers.ts";

const decodeItem = Schema.decodeUnknownOption(Schema.fromJsonString(OrchestrationV2TurnItemJson));
/** An answer can be taken back for as long as this is looked at. */
const KEPT = Duration.days(14);

const readRequests = Effect.fn("ForkFollowedRequests.read")(function* (
  sql: SqlClient.SqlClient,
  which: Statement.Fragment,
) {
  const rows = yield* sql<{
    readonly asker: string | null;
    readonly item: string;
    readonly gone: number;
  }>`
    SELECT json_extract(t.payload_json, '$.title') AS asker, i.payload_json AS item,
      -- As the Inbox leaves out what such a thread asks.
      (t.deleted_at IS NOT NULL OR t.archived_at IS NOT NULL
        OR json_extract(t.payload_json, '$.settledOverride') IS 'settled'
        OR json_extract(t.payload_json, '$.handoff.state') IS 'departed') AS gone
    FROM orchestration_v2_projection_runtime_requests r
    JOIN orchestration_v2_projection_threads t ON t.thread_id = r.thread_id
    JOIN orchestration_v2_projection_turn_items i
      -- The plus leaves the index on threads alone, so SQLite finds the item by its node.
      ON +i.thread_id = r.thread_id AND i.node_id = r.node_id AND i.type = 'user_input_request'
    WHERE r.kind = 'user_input' AND r.runtime_request_id GLOB 'fork:inbox:*' AND ${which}
    ORDER BY r.created_at, r.runtime_request_id`;
  const requests = rows.flatMap((row): FollowedRequest[] => {
    const item = Option.getOrUndefined(decodeItem(row.item));
    return item?.type === "user_input_request" && item.questions[0]
      ? [{ asker: row.asker?.trim() || "Untitled", item, askerGone: row.gone === 1 }]
      : [];
  });
  return { requests, unreadable: rows.length - requests.length };
});

/** The requests other threads wait for, and which of those threads are over themselves. */
export const readFollowed = Effect.fn("ForkFollowedRequests.followed")(function* (
  sql: SqlClient.SqlClient,
) {
  const since = DateTime.formatIso(DateTime.subtractDuration(yield* DateTime.now, KEPT));
  const { requests, unreadable } = yield* readRequests(
    sql,
    sql`(r.status = 'pending' OR r.resolved_at > ${since})
      AND json_type(i.payload_json, '$.forkFollowers') = 'array'
      AND json_extract(i.payload_json, '$.forkReopenedAs') IS NULL`,
  );
  const ids = [
    ...new Set(
      requests.flatMap(({ item }) => (item.forkFollowers ?? []).map(({ threadId }) => threadId)),
    ),
  ];
  const alive = ids.length
    ? yield* sql<{ readonly id: string }>`
        SELECT thread_id AS id FROM orchestration_v2_projection_threads
        WHERE ${sql.in("thread_id", ids)} AND ((deleted_at IS NULL AND archived_at IS NULL)
          -- What a bot that moved left behind is often put away. The bot itself still waits.
          OR json_extract(payload_json, '$.handoff.state') IS 'departed')`
    : [];
  const over = new Set(ids);
  for (const { id } of alive) over.delete(ThreadId.make(id));
  return { requests: requests.map((request) => ({ ...request, over })), unreadable };
});

/** Open requests that name one of these pull requests in their own field, the oldest first. */
export const readAskedAbout = Effect.fn("ForkFollowedRequests.askedAbout")(function* (
  sql: SqlClient.SqlClient,
  pullRequests: ReadonlyArray<ForkInboxPullRequestRef>,
) {
  const keys = new Set(pullRequests.map(pullRequestKey));
  if (keys.size === 0) return [];
  const { requests } = yield* readRequests(
    sql,
    sql`r.status = 'pending'
      AND json_type(i.payload_json, '$.questions[0].forkFacts.pullRequest') = 'object'`,
  );
  return requests.filter(
    ({ item, askerGone }) => !askerGone && keys.has(askedPullRequest(item) ?? ""),
  );
});

/** The open requests a thread waits for. */
export const readFollowedBy = Effect.fn("ForkFollowedRequests.followedBy")(function* (
  sql: SqlClient.SqlClient,
  threadId: ThreadId,
) {
  const { requests } = yield* readRequests(
    sql,
    sql`r.status = 'pending' AND json_type(i.payload_json, '$.forkFollowers') = 'array'`,
  );
  return requests.filter(
    ({ item, askerGone }) =>
      !askerGone && item.forkFollowers?.some((one) => one.threadId === threadId),
  );
});
