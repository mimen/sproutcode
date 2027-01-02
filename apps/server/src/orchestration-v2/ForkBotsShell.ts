import { forkBotShellReport } from "@t3tools/contracts/forkBots";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2ConversationMessage,
} from "@t3tools/contracts/orchestrationV2";
import type * as SqlClient from "effect/sql/SqlClient";

import { readablePayload } from "./ForkReadableRows.ts";
import { forkTitleDrift } from "./ForkTitleDrift.ts";

/** Another thread's agent sent this message, here or over a link; not the user, not a schedule. */
export const isForkAgentSentMessage = (
  message: Pick<OrchestrationV2ConversationMessage, "senderThreadId" | "linkedSender">,
) => message.senderThreadId !== undefined || message.linkedSender !== undefined;

/** Mirrors `isForkAgentSentMessage` for the shell query's run alias. */
export const isForkAgentSentShellRun = (sql: SqlClient.SqlClient, alias: string) => {
  return sql`EXISTS (
    SELECT 1 FROM orchestration_v2_projection_messages sent
    WHERE sent.message_id = json_extract(${readablePayload(sql, alias)}, '$.userMessageId')
      AND (
        json_extract(sent.payload_json, '$.senderThreadId') IS NOT NULL
        OR json_extract(sent.payload_json, '$.linkedSender') IS NOT NULL
      )
  )`;
};

/** The shell shows the run that blocks the queue in place of a later one, so its sender counts then. */
export const isForkLatestRunAgentSent = (
  row: {
    readonly blocking_run_id: string | null;
    readonly blocking_run_agent_sent: number;
    readonly latest_run_id: string | null;
    readonly latest_run_agent_sent: number;
  },
  shownRunId: string | null,
) =>
  (shownRunId === row.blocking_run_id && shownRunId !== row.latest_run_id
    ? row.blocking_run_agent_sent
    : row.latest_run_agent_sent) === 1;

/** What the fork adds to a thread's shell. */
export const forkBotShell = (
  thread: Pick<
    OrchestrationV2AppThread,
    | "botId"
    | "botDeprioritized"
    | "botReport"
    | "botReply"
    | "botChatAt"
    | "botLimit"
    | "ownerBotThreadId"
    | "coOwnerBotThreadIds"
    | "lineage"
    | "title"
    | "titleCheck"
    | "lastTitleRegeneration"
  >,
  latestRunAgentSent = false,
) => ({
  ...(latestRunAgentSent ? { latestRunAgentSent: true } : {}),
  ...(thread.botId ? { botId: thread.botId } : {}),
  ...(thread.botId && thread.botDeprioritized ? { botDeprioritized: true } : {}),
  ...(thread.botReport ? { botReport: forkBotShellReport(thread.botReport) } : {}),
  ...(!thread.botId && thread.lineage.relationshipToParent !== "subagent" && thread.ownerBotThreadId
    ? {
        ownerBotThreadId: thread.ownerBotThreadId,
        ...(thread.coOwnerBotThreadIds?.length
          ? { coOwnerBotThreadIds: thread.coOwnerBotThreadIds }
          : {}),
      }
    : {}),
  ...(thread.botReply ? { botReply: thread.botReply } : {}),
  ...(thread.botChatAt ? { botChatAt: thread.botChatAt } : {}),
  ...(thread.botLimit ? { botLimit: thread.botLimit } : {}),
  ...forkTitleDrift(thread),
});

/** A thread as a fork of it starts: bot state and the check of its title stay with the source. */
export const withoutForkState = ({
  botDeprioritized: _botDeprioritized,
  botReport: _botReport,
  botReply: _botReply,
  botChatAt: _botChatAt,
  botLimit: _botLimit,
  ownerBotThreadId: _ownerBotThreadId,
  coOwnerBotThreadIds: _coOwnerBotThreadIds,
  botInbox: _botInbox,
  titleCheck: _titleCheck,
  ...thread
}: OrchestrationV2AppThread) => thread;

/** The Chief of staff bot thread, the one place an unprompted picker is urgent enough to push. */
export const CHIEF_OF_STAFF_THREAD_ID = "900fb89d-b896-40cd-abb5-a46c6da89ab5";
