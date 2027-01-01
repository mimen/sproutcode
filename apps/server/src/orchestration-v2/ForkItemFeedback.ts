import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkItemFeedback } from "@t3tools/contracts/forkFeedback";
import { forkInboxItemRequestId, type ForkInboxAct } from "@t3tools/contracts/forkInbox";
import { forkInboxThreadSource } from "@t3tools/contracts/forkInboxList";
import { clearForkUpdates, unrateForkUpdate } from "@t3tools/contracts/forkUpdates";
import { RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { isDraftKey, talkTitle, type TalkItem, updatedTalkItem } from "./ForkInboxTalk.ts";
import { inboxItemTitle } from "./ForkInboxTitles.ts";
import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

type Event = Omit<OrchestrationV2DomainEvent, "id">;
type Rate = Extract<ForkInboxAct["change"], { type: "rate" }>;
type Store = Pick<
  ProjectionStoreV2Shape,
  "getThread" | "getTurnItem" | "getRuntimeResponseContext" | "itemFeedback"
>;
type About = Pick<ForkItemFeedback, "itemId" | "type" | "title" | "at" | "url" | "kinds">;

/** What feedback on a request or draft is filed under, which stays when its bot words it anew. */
export const feedbackItemId = (item: TalkItem) =>
  item.type === "comma_draft"
    ? (item.forkTalk?.id ?? item.id)
    : (item.questions[0]?.forkReportItemId ?? item.requestId);

const aboutItem = (item: TalkItem): About => ({
  itemId: feedbackItemId(item),
  type: item.type === "comma_draft" ? "message" : item.questions[0]?.forkTask ? "task" : "question",
  title: talkTitle(item) || "Request",
  at: DateTime.formatIso(item.startedAt ?? item.updatedAt),
});

const findItem = Effect.fn("ForkItemFeedback.find")(function* (
  threadId: ThreadId,
  key: string,
  store: Store,
) {
  if (isDraftKey(key)) {
    const item = yield* store.getTurnItem({ threadId, itemId: TurnItemId.make(key) });
    return item?.type === "comma_draft" ? item : undefined;
  }
  const { item } = yield* store.getRuntimeResponseContext(threadId, RuntimeRequestId.make(key));
  return item?.type === "user_input_request" ? item : undefined;
});

const isOpen = (item: TalkItem) =>
  item.type === "comma_draft" ? item.draftStatus === "open" : item.status === "waiting";

/**
 * Files what the user thought of an item, or takes it back. An update is cleared by it and comes back
 * unread without it. A request only tells the user's other devices to read their list again.
 */
export const rateItem = Effect.fn("ForkItemFeedback.rate")(function* (
  threadId: ThreadId,
  change: Rate,
  store: Store,
  now: DateTime.Utc,
): Effect.fn.Return<readonly Event[], Effect.Error<ReturnType<Store["getThread"]>>> {
  const thread = yield* store.getThread(threadId);
  const { botReport: report } = thread;
  const { updateId: key, rating, reason, scope, words } = change;
  const botSet = (next: OrchestrationV2AppThread): Event => ({
    type: "thread.bot-set",
    threadId,
    providerInstanceId: thread.providerInstanceId,
    occurredAt: now,
    payload: next,
  });
  const given = ({ itemId, type, title, at, url, kinds }: About) =>
    rating === null
      ? store.itemFeedback.remove(threadId, itemId)
      : store.itemFeedback.save(threadId, {
          itemId,
          type,
          title,
          at,
          ...(url ? { url } : {}),
          ...(kinds ? { kinds } : {}),
          botId: thread.botId ?? forkInboxThreadSource(threadId),
          rating,
          ...(reason ? { reason } : {}),
          ...(scope ? { scope } : {}),
          ...(words ? { words } : {}),
          ratedAt: DateTime.formatIso(now),
        });

  const unread = report?.updates?.find(({ id }) => id === key);
  const known = yield* store.itemFeedback.read(threadId, key);
  if (report && (unread || known?.type === "update")) {
    if (rating === null) {
      if (!known) return [];
      yield* store.itemFeedback.remove(threadId, key);
      // It came back as news of its own since.
      if (unread) return [botSet({ ...thread, updatedAt: now })];
      const { title: text, at, url, kinds } = known;
      const botReport = unrateForkUpdate(report, {
        id: key,
        text,
        at,
        ...(url ? { url } : {}),
        ...(kinds ? { kinds } : {}),
      });
      return [botSet({ ...thread, botReport, updatedAt: now })];
    }
    yield* given(
      unread
        ? {
            itemId: key,
            type: "update",
            title: unread.text,
            at: unread.at,
            ...(unread.url ? { url: unread.url } : {}),
            ...(unread.kinds ? { kinds: unread.kinds } : {}),
          }
        : known!,
    );
    const botReport = clearForkUpdates(report, new Set([key]));
    return [botSet({ ...thread, botReport, updatedAt: now })];
  }

  const reported = report?.items?.find((item) => forkInboxItemRequestId(threadId, item) === key);
  if (reported) {
    yield* given({
      itemId: reported.id,
      type: reported.kind === "do" ? "task" : "question",
      title: inboxItemTitle(reported),
      at: reported.since ?? report!.reportedAt,
    });
    return [botSet({ ...thread, updatedAt: now })];
  }
  // One another device cleared, and a password or code card, have nothing to file it under.
  const item = yield* findItem(threadId, key, store);
  if (!item) return [];
  yield* given(aboutItem(item));
  return isOpen(item) ? [updatedTalkItem(item, now)] : [];
});
