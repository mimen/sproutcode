import { CommandId, MessageId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  ForkRuleError,
  type ForkRuleDetail,
  type ForkRuleReadInput,
  type ForkRuleRow,
  type ForkRulesList,
  type ForkRuleStopInput,
} from "@t3tools/contracts/forkRules";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import { FORK_RULES_PATH, type ForkRuleNow, type ForkRulesNow } from "./forkRulesFile.ts";
import { readForkRuleBefore, readForkRuleUses } from "./forkRuleUses.ts";
import { makeForkRulesReader } from "./readForkRules.ts";

/** Longer than any app offers Undo. After that, only the file starts a rule again. */
const UNDO_WITHIN = Duration.minutes(1);
const MAX_USES = 200;

const row = ({ id, name, state }: ForkRuleNow): ForkRuleRow => ({ id, name, state });
const failed = (what: string) =>
  Effect.catchCause((cause: Cause.Cause<unknown>) =>
    Effect.logWarning(`rules: ${what} failed`, { cause: Cause.pretty(cause) }).pipe(
      Effect.andThen(Effect.fail(new ForkRuleError({ reason: "failed" }))),
    ),
  );

/** Fork: rules. What a client asks for, and the user's Stop. */
export const makeForkRules = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const threads = yield* Threads.ThreadManagementService;
  const readRules = yield* makeForkRulesReader(sql);

  const list = readRules.pipe(
    Effect.map(({ rules }): ForkRulesList => ({ rules: rules.map(row) })),
    failed("list"),
  );

  const find: (
    ruleId: string,
  ) => Effect.Effect<{ readonly rule: ForkRuleNow; readonly file: ForkRulesNow }, ForkRuleError> =
    Effect.fn("ForkRules.find")(function* (ruleId: string) {
      const file = yield* readRules.pipe(failed("read"));
      const rule = file.rules.find(({ id }) => id === ruleId);
      return rule ? { rule, file } : yield* new ForkRuleError({ reason: "unknown" });
    });

  const read = Effect.fn("ForkRules.read")(function* (input: ForkRuleReadInput) {
    const { rule } = yield* find(input.ruleId);
    const { bots, started: _started, ended: _ended, ...shown } = rule;
    return yield* Effect.gen(function* () {
      const limit = input.uses === undefined ? undefined : Math.min(input.uses, MAX_USES);
      const used = yield* readForkRuleUses(sql, rule.id, limit);
      const before = input.messageId
        ? yield* readForkRuleBefore(sql, rule, input.messageId)
        : undefined;
      return {
        ...shown,
        ...(bots ? { followers: bots } : {}),
        ...(before ? { before } : {}),
        ...used,
      } satisfies ForkRuleDetail;
    }).pipe(NodeSqliteClient.readOnly, failed("read"));
  });

  const send = Effect.fn("ForkRules.send")(function* (
    target: { readonly threadId: string; readonly projectId: string },
    key: string,
    text: string,
    isRunning: boolean,
  ) {
    const id = `fork-rule:${key}:${target.threadId}`;
    yield* threads
      .sendToThread({
        projectId: ProjectId.make(target.projectId),
        threadId: ThreadId.make(target.threadId),
        commandId: CommandId.make(`server:${id}`),
        messageId: MessageId.make(id),
        text,
        attachments: [],
        // A thread that sleeps gets the rules as they are when it next starts.
        ...(isRunning
          ? { mode: "steer" as const, forkOnlyRunning: true as const }
          : { mode: "queue" as const }),
        createdBy: "agent",
        creationSource: "server",
      })
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("rules: a thread was not told", {
            threadId: target.threadId,
            cause: Cause.pretty(cause),
          }),
        ),
      );
  });

  /** Tells those at work under the rule at once, and the bot that keeps the file. */
  const tell = Effect.fn("ForkRules.tell")(function* (
    { id, name, bots }: ForkRuleNow,
    keeper: string | undefined,
    at: string,
    stopped: boolean,
  ) {
    const rows = yield* sql<{
      readonly threadId: string;
      readonly projectId: string;
      readonly botId: string | null;
      readonly isRunning: number;
    }>`
      SELECT t.thread_id AS "threadId", t.project_id AS "projectId",
        t.payload_json ->> '$.botId' AS "botId",
        EXISTS (SELECT 1 FROM orchestration_v2_projection_runs r
          WHERE r.thread_id = t.thread_id AND r.status = 'running') AS "isRunning"
      FROM orchestration_v2_projection_threads t
      WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
        AND t.payload_json ->> '$.handoff.state' IS NOT 'departed'
      ORDER BY t.payload_json ->> '$.settledOverride' IS 'settled',
        t.payload_json ->> '$.botReport.reportedAt' DESC`.pipe(NodeSqliteClient.readOnly);
    const rule = `the rule ${name} (${id})`;
    const key = `${id}:${stopped ? "stop" : "undo"}:${at}`;
    const keeping = keeper ? rows.find(({ botId }) => botId === keeper) : undefined;
    const working = rows.filter(
      (thread) =>
        thread.isRunning &&
        thread !== keeping &&
        (bots === null || (thread.botId !== null && bots.includes(thread.botId))),
    );
    const now = stopped
      ? `The user stopped ${rule}. Do nothing more under it. Ask first from now on. What is already done stays.`
      : `The user took the stop back: ${rule} holds again, with the same limits.`;
    yield* Effect.forEach(working, (thread) => send(thread, key, now, true), {
      concurrency: 4,
      discard: true,
    });
    if (keeping)
      yield* send(
        keeping,
        key,
        stopped
          ? `${now}\n\nThis holds on this machine only. End it in ${FORK_RULES_PATH} for the others: \`state = "ended"\` and \`ended = "${at}"\`.`
          : `${now}\n\nIf you ended it in ${FORK_RULES_PATH}, make it active again.`,
        false,
      );
  });

  const stop = Effect.fn("ForkRules.stop")(function* (input: ForkRuleStopInput) {
    const { rule, file } = yield* find(input.ruleId);
    const now = yield* DateTime.now;
    const at = DateTime.formatIso(now);
    if (input.stopped) {
      if (rule.state !== "active") return row(rule);
      yield* sql`
        INSERT INTO fork_rule_stops (rule_id, at) VALUES (${rule.id}, ${at})
        ON CONFLICT (rule_id) DO UPDATE SET at = excluded.at`.pipe(failed("stop"));
    } else {
      if (rule.state === "active") return row(rule);
      const since = Date.parse(rule.endedAt ?? "");
      if (
        rule.state !== "stopped" ||
        !(DateTime.toEpochMillis(now) - since <= Duration.toMillis(UNDO_WITHIN))
      )
        return yield* new ForkRuleError({ reason: "too_late" });
      yield* sql`DELETE FROM fork_rule_stops WHERE rule_id = ${rule.id}`.pipe(failed("undo"));
    }
    // It is stopped already. Whoever could not be told reads it at the next start.
    yield* tell(rule, file.keeper, at, input.stopped).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("rules: nobody was told", { cause: Cause.pretty(cause) }),
      ),
    );
    return row({ ...rule, state: input.stopped ? "stopped" : "active" });
  });

  return { list, read, stop };
});
