import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotReport } from "@t3tools/contracts/forkBots";
import { ForkInboxTalk } from "@t3tools/contracts/forkInboxTalk";
import { ForkBotUpdate } from "@t3tools/contracts/forkUpdates";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as Statement from "effect/sql/Statement";

import { isForkItemMoved } from "./forkItemsTable.ts";

/**
 * Fork: updates as rows of `fork_items`, one per story. For one release the report keeps them too,
 * in the same commit, so that an older build still finds them.
 */

export type KeptUpdates = Pick<ForkBotReport, "updates" | "pastUpdates">;

/** An update as its row has it. */
interface UpdateRow {
  readonly id: string;
  readonly state: "unread" | "read";
  readonly content: string;
  readonly talk: string | null;
  readonly since: string | null;
  readonly at: string;
  readonly position: number;
}

/** Read ones first, in the order they were read, which is not the order of their time. */
export function forkUpdateRows(threadId: string, kept: KeptUpdates): readonly UpdateRow[] {
  const used = new Set<string>();
  const all = [
    ...(kept.pastUpdates ?? []).map((update) => ({ update, state: "read" as const })),
    ...(kept.updates ?? []).map((update) => ({ update, state: "unread" as const })),
  ];
  // An unread one has its story's own id, should a read one of that story still be there.
  const named = all.toReversed().map(({ update, state }) => {
    const story = update.story ?? update.id;
    const own = `update:${JSON.stringify([threadId, story])}`;
    const id = used.has(own) ? `update:${JSON.stringify([threadId, story, update.id])}` : own;
    used.add(id);
    return { id, update, state };
  });
  return named.toReversed().map(({ id, update, state }, position) => {
    const { talk, ...content } = update;
    const { waitingSince, ...said } = talk ?? {};
    return {
      id,
      state,
      content: JSON.stringify(content),
      talk: talk ? JSON.stringify(said) : null,
      since: waitingSince ?? null,
      at: update.at,
      position,
    };
  });
}

/** Makes the thread's rows these, and changes none that already is. */
export const forkUpdateWrites = (
  sql: SqlClient.SqlClient,
  thread: { readonly id: string; readonly botId?: string | null | undefined },
  kept: KeptUpdates,
  now: string | null,
): readonly Statement.Statement<{ readonly id: string }>[] => {
  const rows = JSON.stringify(forkUpdateRows(thread.id, kept));
  return [
    sql<{ readonly id: string }>`
      DELETE FROM fork_items
      WHERE type = 'update' AND thread_id = ${thread.id}
        AND item_id NOT IN (SELECT value ->> '$.id' FROM json_each(${rows}))
      RETURNING item_id AS id`,
    sql<{ readonly id: string }>`
      INSERT INTO fork_items (item_id, type, thread_id, bot_id, state, version, content_json,
        talk_json, position, created_at, updated_at, with_bot_since)
      SELECT value ->> '$.id', 'update', ${thread.id}, ${thread.botId ?? null}, value ->> '$.state',
        1, value ->> '$.content', value ->> '$.talk', value ->> '$.position', value ->> '$.at',
        coalesce(${now}, value ->> '$.at'), value ->> '$.since'
      FROM json_each(${rows}) WHERE true
      ON CONFLICT (item_id) DO UPDATE SET
        version = version + ((state, content_json, talk_json, with_bot_since)
          IS NOT (excluded.state, excluded.content_json, excluded.talk_json, excluded.with_bot_since)),
        bot_id = excluded.bot_id, state = excluded.state, content_json = excluded.content_json,
        talk_json = excluded.talk_json, position = excluded.position,
        updated_at = excluded.updated_at, with_bot_since = excluded.with_bot_since
      WHERE (bot_id, state, content_json, talk_json, position, with_bot_since)
        IS NOT (excluded.bot_id, excluded.state, excluded.content_json, excluded.talk_json,
          excluded.position, excluded.with_bot_since)
      RETURNING item_id AS id`,
  ];
};

/** What a thread's event changes here, in the same commit as the event. */
export const forkItemWrites = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  event: Pick<OrchestrationV2DomainEvent, "type" | "occurredAt"> & {
    readonly payload: Pick<OrchestrationV2AppThread, "id" | "botId" | "botReport">;
  },
) {
  const { payload: thread } = event;
  if (event.type !== "thread.bot-set" && !(event.type === "thread.created" && thread.botReport))
    return [];
  if (!(yield* isForkItemMoved(sql, "updates"))) return [];
  return forkUpdateWrites(
    sql,
    thread,
    thread.botReport ?? {},
    DateTime.formatIso(event.occurredAt),
  );
});

const decodeContent = Schema.decodeUnknownOption(Schema.fromJsonString(ForkBotUpdate));
const decodeTalk = Schema.decodeUnknownOption(Schema.fromJsonString(ForkInboxTalk));

interface StoredUpdate {
  readonly threadId: string;
  readonly state: string;
  readonly content: string;
  readonly talk: string | null;
  readonly since: string | null;
}

/** Updates by the thread they came from, as a report has them. */
export const readForkUpdates = Effect.fn("ForkUpdateItems.read")(function* (
  sql: SqlClient.SqlClient,
  which: { readonly threadId: ThreadId } | "unread",
) {
  const rows = yield* sql<StoredUpdate>`
    SELECT thread_id AS "threadId", state, content_json AS content, talk_json AS talk,
      with_bot_since AS since
    FROM fork_items
    WHERE type = 'update'
      AND ${which === "unread" ? sql`state = 'unread'` : sql`thread_id = ${which.threadId}`}
    ORDER BY thread_id, position`;
  const threads = new Map<string, { updates: ForkBotUpdate[]; pastUpdates: ForkBotUpdate[] }>();
  for (const { threadId, state, content, talk: said, since } of rows) {
    const update = Option.getOrUndefined(decodeContent(content));
    if (!update) continue;
    const talk = said === null ? undefined : Option.getOrUndefined(decodeTalk(said));
    const kept = threads.get(threadId) ?? { updates: [], pastUpdates: [] };
    threads.set(threadId, kept);
    kept[state === "unread" ? "updates" : "pastUpdates"].push({
      ...update,
      ...(talk ? { talk: { ...talk, ...(since ? { waitingSince: since } : {}) } } : {}),
    });
  }
  return threads;
});

/** A deleted thread's updates go with its texts. Its tasks outlive it. */
export const purgeForkUpdates = (
  sql: SqlClient.SqlClient,
  threadId: string,
  extraWhere: Statement.Fragment = sql`1 = 1`,
) =>
  isForkItemMoved(sql, "updates").pipe(
    Effect.flatMap((isMoved) =>
      isMoved
        ? sql`
            DELETE FROM fork_items
            WHERE type = 'update' AND thread_id = ${threadId} AND ${extraWhere}`
        : Effect.void,
    ),
  );
