import { FORK_RULE_USES_SHOWN, type ForkRuleUse, ForkRuleText } from "@t3tools/contracts/forkRules";
import { MessageId, type RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type ForkRuleMention,
  forkLandingUrl,
  forkRuleMentions,
  isForkLanding,
  splitForkRules,
} from "@t3tools/shared/forkRuleLinks";
import type { ForkBotUpdateInput } from "@t3tools/contracts/forkUpdates";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";

import type { ForkRuleNow } from "./forkRulesFile.ts";

/**
 * One act is one use, wherever it is told of again: the thread that ordered the work names the same
 * pull request. Without anything it was for, it counts once for its run.
 */
const useKey = ({ about }: ForkRuleMention, runId: string) => about?.url.toLowerCase() ?? runId;

const TextJson = Schema.fromJsonString(ForkRuleText);
const encodeText = Schema.encodeEffect(TextJson);
const decodeText = Schema.decodeUnknownOption(TextJson);
const textOf = ({ name, words, limits }: ForkRuleNow) => encodeText({ name, words, limits });

const versionOf = Effect.fn("ForkRules.version")(function* (
  sql: SqlClient.SqlClient,
  rule: ForkRuleNow,
) {
  const text = yield* textOf(rule);
  yield* sql`INSERT OR IGNORE INTO fork_rule_versions (rule_id, text_json) VALUES (${rule.id}, ${text})`;
  const [row] = yield* sql<{ readonly version: number }>`
    SELECT version FROM fork_rule_versions WHERE rule_id = ${rule.id} AND text_json = ${text}`;
  return row?.version ?? null;
});

interface Named {
  readonly mention: ForkRuleMention;
  readonly key: string;
  readonly threadId: string;
  readonly messageId: string | null;
  readonly at: string;
}
type Rules<E> = Effect.Effect<{ readonly rules: readonly ForkRuleNow[] }, E>;

const keep = Effect.fn("ForkRules.keep")(function* <E>(
  sql: SqlClient.SqlClient,
  named: readonly Named[],
  rules: Rules<E>,
) {
  if (named.length === 0) return;
  const known = new Map((yield* rules).rules.map((rule) => [rule.id as string, rule]));
  yield* sql.withTransaction(
    Effect.gen(function* () {
      for (const { mention, key, threadId, messageId, at } of named) {
        const rule = known.get(mention.ruleId);
        yield* sql`
          INSERT INTO fork_rule_uses ${sql.insert({
            rule_id: mention.ruleId,
            use_key: key,
            thread_id: threadId,
            message_id: messageId,
            passage: mention.passage || mention.ruleId,
            at,
            url: mention.about?.url ?? null,
            label: mention.about?.label ?? null,
            // Without one, the agent named a rule that is not in the file.
            version: rule ? yield* versionOf(sql, rule) : null,
          })}
          -- An update goes out before the reply that says the same. The reply is a place to go to.
          ON CONFLICT (rule_id, use_key) DO UPDATE SET
            message_id = excluded.message_id, passage = excluded.passage
          WHERE fork_rule_uses.message_id IS NULL AND excluded.message_id IS NOT NULL
            AND fork_rule_uses.thread_id = excluded.thread_id`;
      }
    }),
  );
});

/** Keeps what the replies of a run that ended say was done under a rule. */
export const recordForkRuleUses = Effect.fn("ForkRules.record")(function* <E>(
  sql: SqlClient.SqlClient,
  runId: RunId,
  rules: Rules<E>,
) {
  const replies = yield* sql<{
    readonly threadId: string;
    readonly messageId: string;
    readonly at: string;
    readonly text: string | null;
  }>`
    SELECT thread_id AS "threadId", message_id AS "messageId", created_at AS at,
      payload_json ->> '$.text' AS text
    FROM orchestration_v2_projection_messages
    WHERE run_id = ${runId} AND role = 'assistant' ORDER BY created_at, message_id`;
  const named = replies.flatMap(({ text, ...reply }) =>
    forkRuleMentions(text ?? "").map((mention) => ({
      ...reply,
      mention,
      key: useKey(mention, runId),
    })),
  );
  yield* keep(sql, named, rules);
});

/** Keeps what an update says was done, since a bot often tells of an act only there. */
export const recordForkRuleUpdates = Effect.fn("ForkRules.recordUpdates")(function* <E>(
  sql: SqlClient.SqlClient,
  threadId: string,
  updates: ReadonlyArray<Pick<ForkBotUpdateInput, "text" | "url" | "body">>,
  rules: Rules<E>,
) {
  const mentions = updates.flatMap(({ text, url, body }) => {
    const headline = splitForkRules(text).text;
    const about = url && isForkLanding(url) ? { url: forkLandingUrl(url), label: headline } : null;
    return forkRuleMentions(`${text}\n${body ?? ""}`).map((mention) => ({
      ...mention,
      passage: headline || mention.name,
      ...(!mention.about && about ? { about } : {}),
    }));
  });
  if (mentions.length === 0) return;
  const [run] = yield* sql<{ readonly id: string }>`
    SELECT run_id AS id FROM orchestration_v2_projection_runs
    WHERE thread_id = ${threadId} AND status = 'running' ORDER BY ordinal DESC LIMIT 1`;
  const at = DateTime.formatIso(yield* DateTime.now);
  yield* keep(
    sql,
    mentions.map((mention) => ({
      mention,
      // The reply of the same run that names no link either means the same act.
      key: useKey(mention, run?.id ?? `update:${threadId}:${at}`),
      threadId,
      messageId: null,
      at,
    })),
    rules,
  );
});

const PULL_REQUEST = /\/(?:pull|pulls|merge_requests)\/\d+$/i;

/**
 * The uses of a rule, newest first. Where one is for a pull request, it counts only once that is
 * merged: an agent can name a rule and then hold the merge.
 */
export const readForkRuleUses = Effect.fn("ForkRules.uses")(function* (
  sql: SqlClient.SqlClient,
  ruleId: string,
  limit = FORK_RULE_USES_SHOWN,
) {
  const rows = yield* sql<{
    readonly key: string;
    readonly threadId: string;
    readonly messageId: string | null;
    readonly passage: string;
    readonly at: string;
    readonly url: string | null;
    readonly label: string | null;
    readonly title: string;
    readonly botId: string | null;
  }>`
    SELECT u.use_key AS key, u.thread_id AS "threadId", u.message_id AS "messageId", u.passage, u.at, u.url,
      u.label, t.title, t.payload_json ->> '$.botId' AS "botId"
    FROM fork_rule_uses u JOIN orchestration_v2_projection_threads t ON t.thread_id = u.thread_id
    WHERE u.rule_id = ${ruleId} AND u.version IS NOT NULL AND t.deleted_at IS NULL
    ORDER BY u.at DESC, u.use_key`;
  const pulls = rows.flatMap(({ url }) => (url && PULL_REQUEST.test(url) ? [url] : []));
  const merged = new Map(
    pulls.length === 0
      ? []
      : (yield* sql<{ readonly url: string; readonly title: string | null }>`
          SELECT DISTINCT lower(p.value ->> '$.url') AS url, p.value ->> '$.snapshot.title' AS title
          FROM orchestration_v2_projection_threads t, json_each(t.payload_json, '$.pullRequests') p
          WHERE instr(t.payload_json, '"pullRequests"') > 0
            AND p.value ->> '$.snapshot.state' = 'merged'`).map(({ url, title }) => [url, title]),
  );
  const uses = rows.flatMap((row) => {
    const landed = row.url !== null && merged.has(row.url.toLowerCase());
    // A number alone says little in a list.
    const title =
      landed && /^\W*(?:PR\s*)?#?\d+$/i.test(row.label ?? "") && merged.get(row.url!.toLowerCase());
    if (row.url && PULL_REQUEST.test(row.url) && !landed) return [];
    return [{ ...row, landed, label: title ? `${title.trim()} ${row.label}` : row.label }];
  });
  return {
    useCount: uses.length,
    uses: uses.slice(0, limit).map(
      ({ key, threadId, messageId, passage, at, url, label, title, botId, landed }) =>
        ({
          key,
          threadId: ThreadId.make(threadId),
          ...(messageId ? { messageId: MessageId.make(messageId) } : {}),
          passage,
          at,
          by: title.trim() || threadId,
          ...(botId ? { botId } : {}),
          ...(url ? { about: { url, label: label?.trim() || url } } : {}),
          ...(landed ? { landed: true } : {}),
        }) satisfies ForkRuleUse,
    ),
  };
});

/** How a rule read when this message named it, or nothing where it reads the same today. */
export const readForkRuleBefore = Effect.fn("ForkRules.before")(function* (
  sql: SqlClient.SqlClient,
  rule: ForkRuleNow,
  messageId: string,
) {
  const [message] = yield* sql<{ readonly runId: string | null; readonly text: string | null }>`
    SELECT run_id AS "runId", payload_json ->> '$.text' AS text
    FROM orchestration_v2_projection_messages WHERE message_id = ${messageId}`;
  // A later reply that tells of the same act names its first use.
  const keys = forkRuleMentions(message?.text ?? "")
    .filter(({ ruleId }) => ruleId === rule.id)
    .map((mention) => useKey(mention, message?.runId ?? ""));
  if (keys.length === 0) return undefined;
  const [row] = yield* sql<{ readonly text: string }>`
    SELECT v.text_json AS text FROM fork_rule_uses u
    JOIN fork_rule_versions v ON v.version = u.version
    WHERE u.rule_id = ${rule.id} AND ${sql.in("u.use_key", keys)} ORDER BY u.at LIMIT 1`;
  return !row || row.text === (yield* textOf(rule))
    ? undefined
    : Option.getOrUndefined(decodeText(row.text));
});
