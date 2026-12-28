import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotReport } from "@t3tools/contracts/forkBots";
import type { ForkInboxTalk, ForkInboxTalkSend } from "@t3tools/contracts/forkInboxTalk";
import {
  clearForkUpdates,
  findForkUpdate,
  forkUpdateKey,
  isForkUpdateKey,
  talkedForkUpdate,
} from "@t3tools/contracts/forkUpdates";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2Command,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { askedTalk, botSaid, onlyFromUser, returnedTalk } from "./ForkInboxTalk.ts";
import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

/**
 * Fork: a question about an update. It takes the path of a reply to a request, and the exchange
 * sits on the update in its bot's report, where a request keeps it on its own item.
 */

type Event = Omit<OrchestrationV2DomainEvent, "id">;
type Store = Pick<ProjectionStoreV2Shape, "getThread" | "getThreadRecords" | "getMessagesById">;

/** An update has no versions. Each development is an entry of its own. */
const REVISION = 1;

const saved = (
  thread: OrchestrationV2AppThread,
  botReport: ForkBotReport,
  now: DateTime.Utc,
): readonly Event[] =>
  botReport === thread.botReport
    ? []
    : [
        {
          type: "thread.bot-set",
          threadId: thread.id,
          providerInstanceId: thread.providerInstanceId,
          occurredAt: now,
          payload: { ...thread, botReport, updatedAt: now },
        },
      ];

const talked = (
  thread: OrchestrationV2AppThread,
  key: string,
  talk: ForkInboxTalk,
  now: DateTime.Utc,
) => saved(thread, talkedForkUpdate(thread.botReport!, key, talk), now);

/** The user asks. A message about an update that is gone still reaches the bot. */
export const sendUpdateTalk = Effect.fn("ForkUpdateTalk.send")(function* (
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
  send: ForkInboxTalkSend,
  thread: OrchestrationV2AppThread,
) {
  yield* onlyFromUser(command);
  const key = send.requestId;
  const update = findForkUpdate(thread.botReport, key);
  if (!update || send.undo) return { events: [], text: command.text };
  const now = yield* DateTime.now;
  const talk = update.talk ?? { id: key, messages: [] };
  const next = yield* askedTalk(command, send, talk, REVISION, now);
  return {
    events: talked(thread, key, next, now),
    text: `[Inbox reply · ${update.text} · v${REVISION} · ${key} · update]\n${send.text.trim()}`,
  };
});

/** The bot answers through `t3_update_request`, or clears an update the user only thanked it for. */
export const answerUpdateTalk = Effect.fn("ForkUpdateTalk.answer")(function* (
  thread: OrchestrationV2AppThread,
  change: {
    readonly requestId: string;
    readonly reply?: string | undefined;
    readonly settledAs?: string | undefined;
    readonly replacement?: unknown;
    readonly withdrawReason?: string | undefined;
    readonly work?: unknown;
  },
) {
  const { requestId: key, reply, settledAs, replacement, withdrawReason, work } = change;
  if (replacement || withdrawReason || work || !(reply || settledAs))
    return yield* Effect.fail(
      "On an update, pass reply to answer the user, or settledAs when they asked nothing. News goes in t3_bot_status.",
    );
  const update = findForkUpdate(thread.botReport, key);
  if (!update?.talk)
    return yield* Effect.fail("The user has not written about that update. Nothing changed.");
  const now = yield* DateTime.now;
  const next = botSaid(update.talk, REVISION, { reply, news: settledAs ? null : "replied" }, now);
  const report = talkedForkUpdate(thread.botReport!, key, next);
  return saved(thread, settledAs ? clearForkUpdates(report, new Set([update.id])) : report, now);
});

/** Brings an update back once the run that had its question is over, however it ended. */
export const returnUpdateTalk = Effect.fn("ForkUpdateTalk.return")(function* (
  threadId: ThreadId,
  key: string,
  store: Store,
) {
  const thread = yield* store.getThread(threadId);
  const talk = findForkUpdate(thread.botReport, key)?.talk;
  if (!talk) return [];
  const now = yield* DateTime.now;
  const next = yield* returnedTalk(threadId, talk, REVISION, store, now);
  return next ? talked(thread, key, next, now) : [];
});

/** The user opened the answer, so it is no longer news. */
export const seenUpdateTalk = Effect.fn("ForkUpdateTalk.seen")(function* (
  thread: OrchestrationV2AppThread,
  key: string,
) {
  const talk = findForkUpdate(thread.botReport, key)?.talk;
  if (!talk?.news) return [];
  const { news: _news, ...rest } = talk;
  return talked(thread, key, rest, yield* DateTime.now);
});

/** The keys of updates that wait for their bot. */
export const awaitingUpdates = (report: ForkBotReport | null | undefined) =>
  [...(report?.updates ?? []), ...(report?.pastUpdates ?? [])].flatMap((update) =>
    update.talk?.awaiting ? [{ key: forkUpdateKey(update), messageId: update.talk.awaiting }] : [],
  );

/** A bot's own stories, and what the user asked that it has not answered, for one that lost its chat. */
export const recentUpdates = (report: ForkBotReport | null | undefined) =>
  [...(report?.pastUpdates ?? []), ...(report?.updates ?? [])].flatMap((update) => {
    const { story, text, talk } = update;
    const asked = talk?.awaiting
      ? talk.messages.findLast(({ from }) => from === "user")
      : undefined;
    return story || asked
      ? [
          {
            text,
            ...(story ? { story } : {}),
            ...(asked
              ? { requestId: forkUpdateKey(update), unanswered: asked.text.slice(0, 1_200) }
              : {}),
          },
        ]
      : [];
  });

export { isForkUpdateKey };
