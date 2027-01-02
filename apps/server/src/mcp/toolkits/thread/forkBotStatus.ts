import { type ForkBotItem, ForkBotReportedItems } from "@t3tools/contracts/forkBots";
import { withForkFacts } from "@t3tools/contracts/forkInboxFacts";
import { ForkBotUpdateInputs } from "@t3tools/contracts/forkUpdates";
import { ForkTodayInput } from "@t3tools/contracts/forkToday";
import { checkedToday } from "./forkToday.ts";
import { ForkBriefingInputs } from "@t3tools/contracts/forkBriefings";
import { OrchestrationV2DispatchCommandResult } from "@t3tools/contracts/orchestrationV2";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";

import * as ForkUpdateContents from "../../../orchestration-v2/ForkUpdateContents.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { dispatchFailure, newCommandId, readThread } from "../../threadAccess.ts";
import * as ForkTasks from "../../../forkTasks/ForkTasks.ts";
import { checkedForkBriefings } from "./forkBriefings.ts";

/** What only the user can do has one place, their Tasks page. One reported before that stays. */
const refuseNewDo = Effect.fn("ForkBotStatus.refuseNewDo")(function* (
  botId: string,
  items: ReadonlyArray<Pick<ForkBotItem, "id" | "kind" | "manualAuth">>,
  before: ReadonlyArray<Pick<ForkBotItem, "id" | "kind">>,
) {
  const open = new Set(before.flatMap(({ id, kind }) => (kind === "do" ? [id] : [])));
  const added = items.filter(
    ({ id, kind, manualAuth }) => kind === "do" && !manualAuth && !open.has(id),
  );
  const tasks = yield* Effect.serviceOption(ForkTasks.ForkTasks);
  if (added.length === 0 || tasks._tag === "None" || !(yield* tasks.value.allows(botId))) return;
  return yield* new OrchestratorMcpFailure({
    code: "invalid_request",
    message: `${added.map(({ id }) => id).join(", ")}: this goes on the user's Tasks page. Give it with t3_user_task_give, then report the rest without it.`,
  });
});

export const ForkBotStatusTool = Tool.make("t3_bot_status", {
  description: [
    "Bots: end every run with this, on your own bot thread.",
    "`items`: omit to keep the open ones (preferred on narrow wakes). Otherwise pass everything open for the user, or `[]` with `clearItems: true`. Each has your `id`, a `summary` (<=120 chars) and a `title` naming the act. Add only true facts: ISO `due` with `afterDue` (what happens then; closes unanswered), `waiting` {who,by?} if another person is blocked, `quick` for a glance and a tap. `category` as in t3_ask_user.",
    "A `decide` is in the user's Inbox at once, like a t3_ask_user question, so never raise one both ways. Include question, Markdown context (up to 2000 characters) and 2 to 4 options with label and description. Refresh facts under the same id and drop stale items.",
    "Work only the user can do is never a new item here. Hand it over with t3_user_task_give. A `do` already open stays until you gave it there. Omit credentials and private links.",
    "If access blocks you, ask only for the minimum unlock: t3_ask_user with signInInstanceId, or request_secret for any other sign-in or secret.",
    "`updates`: one line of news the user does not already expect, without PR numbers or ids. Most runs send none. Send one when someone answered or confirmed, something from outside they were waiting on happened, their calendar or money changed in a way they did not set up, or approved work failed or came out different. Never approved work that went as planned, upkeep, progress, anything pending, or anything they must act on: that is a request.",
    "A review is an update on work you merged that the user has not seen, when their instructions let you merge without asking. Any thread sends it with `review: true`, and one that is no bot passes only `updates`. One review covers all that shipped together. Its `body`, in plain words: what was wrong, what is different for them now, how it was tested and what was not, when it is live and whether to restart anything, how to undo it. `url` is the change, `media` its screenshots, before then after. Never one for what they saw and approved, unless it went wrong or differs from that.",
    "First read `feedback` from t3_list_requests, whichever bot it is about. Never send an update of a kind rated `less`. Ask a kind of question rated `less` less often, or better. `Not worth asking` means: decide this kind yourself if you are allowed to, and say so in an update the first time only. Feedback is never permission. Paying, merging, writing to a person, deleting, publishing, contracts and anything else that needs the user's yes are still asked.",
    "`reports`: only a recurring page the user signed up for, which they read in full in their Inbox. Publish it with html_render first. Routine status is never a report.",
    "`status`: one line, under 80 characters, on where your area stands, shown on your sidebar row.",
  ].join(" "),
  parameters: Schema.Struct({
    items: Schema.optional(ForkBotReportedItems).annotate({
      description:
        "Omit to keep existing open items. Otherwise every open ask (`decide`) or commitment (`do`).",
    }),
    clearItems: Schema.optional(Schema.Boolean).annotate({
      description: "Set `true` with `items: []` to explicitly clear existing open items.",
    }),
    updates: Schema.optional(ForkBotUpdateInputs),
    reports: Schema.optional(ForkBriefingInputs),
    today: Schema.optional(Schema.NullOr(ForkTodayInput)).annotate({
      description:
        "Only the bot assigned Today. Replace the day in its IANA timeZone (YYYY-MM-DD, schedule HH:mm). Stable line ids. Link each insight to real Inbox items by owning threadId and key (report item id, request id or draft turn item id), or to a bot threadId. Omit to keep, null to withdraw.",
    }),
    status: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))).annotate({
      description: "Every bot passes it",
    }),
  }),
  success: Schema.Struct({
    ...OrchestrationV2DispatchCommandResult.fields,
    notes: Schema.optional(Schema.Array(Schema.String)),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    SecureRandom.SecureRandom,
  ],
})
  // It writes only the caller's own thread, so a read-only or plan-mode bot can still report.
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const forkBotStatusHandler = McpToolAccess.actsAsCaller(
  (input: {
    readonly items?: typeof ForkBotReportedItems.Type | undefined;
    readonly clearItems?: boolean | undefined;
    readonly updates?: typeof ForkBotUpdateInputs.Type | undefined;
    readonly today?: ForkTodayInput | null | undefined;
    readonly reports?: typeof ForkBriefingInputs.Type | undefined;
    readonly status?: string | undefined;
  }) =>
    Effect.gen(function* () {
      const { threads, scope, projection } = yield* readThread();
      if (!scope.thread || scope.thread.threadId !== projection.thread.id) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "A calling thread is required.",
        });
      }
      const { id, botId } = projection.thread;
      const contents = yield* ForkUpdateContents.ForkUpdateContents;
      if (!botId) {
        const { updates: reviews, status: _status, ...rest } = input;
        // Empty lists say nothing, and some models fill every field.
        const says = (value: unknown) =>
          value !== undefined && !(Array.isArray(value) && value.length === 0);
        if (!reviews?.length || Object.values(rest).some(says))
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message:
              "This thread has no bot, so it passes only `updates`: a review of work it merged that the user has not seen. Ask with t3_ask_user.",
          });
        const { updates, notes } = yield* contents.prepare(id, reviews);
        const result = yield* threads
          .dispatch({
            type: "thread.bot.report",
            commandId: yield* newCommandId(),
            threadId: id,
            session: scope.thread.providerSessionId,
            asks: 0,
            status: "",
            due: false,
            preserveItems: true,
            updates: updates.map((update) => ({ ...update, review: true as const })),
          })
          .pipe(Effect.mapError(dispatchFailure));
        yield* contents.sweep(id);
        return { sequence: result.sequence, ...(notes.length ? { notes } : {}) };
      }
      const { status } = input;
      if (status === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Pass status: one line on where your area stands.",
        });
      }
      if (input.items === undefined && input.clearItems === true) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Pass items: [] alongside clearItems: true to clear open items.",
        });
      }
      const { botReport } = projection.thread;
      yield* refuseNewDo(botId, input.items ?? [], botReport?.items ?? []);
      const today = yield* checkedToday(botId, input.today);
      const briefings = yield* checkedForkBriefings({ id, botId }, input.reports ?? [], {
        items: input.items ?? botReport?.items ?? [],
        carried: (botReport?.briefings ?? []).flatMap(({ requests }) => requests ?? []),
        turnItems: threads
          .getThreadRecords(id, ["turnItems"], { turnItemTypes: ["user_input_request"] })
          .pipe(
            Effect.map(({ turnItems }) => turnItems),
            Effect.mapError(dispatchFailure),
          ),
      });
      // Saved before the report points at it, so no headline is ever without its body.
      const { updates, notes } = yield* contents.prepare(id, input.updates ?? []);
      const result = yield* threads
        .dispatch({
          type: "thread.bot.report",
          commandId: yield* newCommandId(),
          threadId: projection.thread.id,
          session: scope.thread.providerSessionId,
          // The report reads asks, owed and due from the items.
          asks: 0,
          status,
          due: false,
          ...(updates.length ? { updates } : {}),
          ...(today !== undefined ? { today } : {}),
          ...(briefings.length ? { briefings } : {}),
          ...(input.items === undefined
            ? { preserveItems: true }
            : {
                // Phones from before the shared list keep to what they showed. See `ForkBotItem.quiet`.
                items: input.items.map((item) => {
                  if (item.kind === "do")
                    return { ...item, context: withForkFacts(item.context, item.facts, 2_000) };
                  return { ...item, quiet: true as const };
                }),
                ...(input.clearItems ? { clearItems: true } : {}),
              }),
        })
        .pipe(Effect.mapError(dispatchFailure));
      yield* contents.sweep(id);
      return { sequence: result.sequence, ...(notes.length ? { notes } : {}) };
    }),
);
