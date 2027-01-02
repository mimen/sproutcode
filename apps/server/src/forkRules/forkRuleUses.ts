import { FORK_RULE_USES_SHOWN, type ForkRuleUse, ForkRuleText } from "@t3tools/contracts/forkRules";
import { MessageId, type RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ForkRuleMention, forkRuleMentions } from "@t3tools/shared/forkRuleLinks";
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

/** Keeps what the replies of a run that ended say was done under a rule. */
export const recordForkRuleUses = Effect.fn("ForkRules.record")(function* <E>(
  sql: SqlClient.SqlClient,
  runId: RunId,
  rules: Effect.Effect<{ readonly rules: readonly ForkRuleNow[] }, E>,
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
  const named = replies.flatMap((reply) =>
    forkRuleMentions(reply.text ?? "").map((mention) => ({ reply, mention })),
  );
  if (named.length === 0) return 0;
  const known = new Map((yield* rules).rules.map((rule) => [rule.id as string, rule]));
  yield* sql.withTransaction(
    Effect.gen(function* () {
      for (const { reply, mention } of named) {
        const rule = known.get(mention.ruleId);
        yield* sql`
          INSERT OR IGNORE INTO fork_rule_uses ${sql.insert({
            rule_id: mention.ruleId,
            use_key: useKey(mention, runId),
            thread_id: reply.threadId,
            message_id: reply.messageId,
            passage: mention.passage || mention.ruleId,
            at: reply.at,
            url: mention.about?.url ?? null,
            label: mention.about?.label ?? null,
            // Without one, the agent named a rule that is not in the file.
            version: rule ? yield* versionOf(sql, rule) : null,
          })}`;
      }
    }),
  );
  return named.length;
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
    readonly messageId: string;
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
          messageId: MessageId.make(messageId),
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
