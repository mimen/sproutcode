import {
  MessageId,
  RuntimeRequestId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { forkSecretAnswerMessageId } from "@t3tools/contracts/forkSecretCards";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { v2Projection } from "../state/orchestrationV2TestFixtures.ts";
import { mergeOlderHistoryIntoProjection } from "../state/threadHistoryMerge.ts";
import {
  buildThreadFeed,
  formatItemCopyText,
  createThreadFeedCache,
  deriveThreadFeedPresentation,
  threadFeedActivityId,
  threadFeedEntryMatchesSource,
  type ThreadFeedEntry,
} from "./threadFeed.ts";

const threadId = ThreadId.make("thread-1");
const sourceThreadId = ThreadId.make("thread-source");
const runId = RunId.make("run-1");

function base(id: string, updatedAt: string, ordinal: number) {
  const timestamp = DateTime.makeUnsafe(updatedAt);
  return {
    id: TurnItemId.make(id),
    threadId,
    runId,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal,
    status: "completed" as const,
    title: null,
    startedAt: timestamp,
    completedAt: timestamp,
    updatedAt: timestamp,
  };
}

function projected(
  item: OrchestrationV2TurnItem,
  position: number,
  visibility: OrchestrationV2ProjectedTurnItem["visibility"] = "local",
): OrchestrationV2ProjectedTurnItem {
  return {
    position,
    visibility,
    sourceThreadId: visibility === "local" ? threadId : sourceThreadId,
    sourceItemId: item.id,
    item,
  };
}

function userMessage(updatedAt = "2026-06-20T00:00:01.000Z") {
  return {
    ...base("item-user", updatedAt, 0),
    type: "user_message" as const,
    messageId: MessageId.make("message-user"),
    createdBy: "user" as const,
    creationSource: "mobile" as const,
    inputIntent: "turn_start" as const,
    text: "Run checks",
    attachments: [],
  };
}

function command(updatedAt = "2026-06-20T00:00:02.000Z") {
  return {
    ...base("item-command", updatedAt, 1),
    type: "command_execution" as const,
    input: "vp check",
    output: "ok",
    exitCode: 0,
  };
}

function assistantMessage(updatedAt = "2026-06-20T00:00:03.000Z") {
  return {
    ...base("item-assistant", updatedAt, 2),
    type: "assistant_message" as const,
    messageId: MessageId.make("message-assistant"),
    text: "Done",
    streaming: false,
  };
}

describe("buildThreadFeed", () => {
  it("keeps a searched decision addressable outside a folded run after paging", () => {
    const requestId = RuntimeRequestId.make("fork:inbox:art:0");
    const row = projected(
      {
        ...base("item:" + requestId, "2026-06-20T00:00:02.000Z", 2),
        type: "user_input_request",
        requestId,
        questions: [
          {
            id: "decision-1",
            header: "Artwork",
            question: "Which cover?",
            options: [],
            forkRevision: 1,
            forkContext: "The amber sleeve is matte.",
          },
        ],
        status: "cancelled",
        title: "The pressing was cancelled.",
      },
      2,
    );
    const page = mergeOlderHistoryIntoProjection(
      { ...v2Projection, visibleTurnItems: [projected(assistantMessage(), 3)] },
      [projected(userMessage(), 0), projected(command(), 1), row],
    );
    const feed = buildThreadFeed(page.visibleTurnItems);
    const shown = deriveThreadFeedPresentation(
      feed,
      null,
      new Set(),
      new Set(),
      null,
      false,
      undefined,
      { toolCallVisibility: "zen", revealedMessageId: null },
    );
    for (const entries of [feed, shown]) {
      const hit = entries.find((entry) => threadFeedEntryMatchesSource(entry, row.item.id));
      expect(hit?.id).toBe(threadFeedActivityId(row));
      expect(hit?.type === "activity-group" && hit.activities[0]?.getFullDetail()).toContain(
        "amber sleeve",
      );
    }
    if (row.item.type !== "user_input_request") throw new Error("Missing request");
    const answered = projected(
      {
        ...row.item,
        status: "completed",
        title: null,
        questionAnswer: {
          requestId,
          answers: { "decision-1": "Amber" },
          attachmentsByQuestionId: {},
        },
      },
      2,
    );
    const delivery = projected(
      {
        ...userMessage("2026-06-20T00:00:04.000Z"),
        creationSource: "server",
        id: TurnItemId.make("delivery"),
        messageId: MessageId.make(`async-answer:${requestId}`),
        runId: RunId.make("next"),
        text: "[Inbox answer] Amber",
      },
      4,
    );
    const cache = createThreadFeedCache();
    const intervening = projected(assistantMessage(), 3);
    expect(buildThreadFeed([delivery], { cache })[0]?.type).toBe("message");
    expect(buildThreadFeed([answered, delivery], { cache })).toHaveLength(1);
    const linked = deriveThreadFeedPresentation(
      buildThreadFeed([answered, intervening, delivery], { cache }),
      null,
      new Set(),
      new Set(),
      null,
      false,
      undefined,
      { toolCallVisibility: "zen", revealedMessageId: null },
    );
    for (const [from, to] of [
      [answered, delivery],
      [delivery, answered],
    ] as const) {
      const hit = linked.find((entry) => threadFeedEntryMatchesSource(entry, from.item.id));
      expect(hit?.type === "activity-group" && hit.activities[0]?.forkLink).toMatchObject({
        delivery: from === delivery,
        topic: "Artwork",
        target: to.item.id,
        answeredAt: "2026-06-20T00:00:04.000Z",
      });
    }
    expect(
      linked.some((entry) => entry.type === "message" && entry.id.startsWith("async-answer:")),
    ).toBe(false);
    if (answered.item.type !== "user_input_request") throw new Error("Missing answer");
    const at = "2026-06-20T00:00:05.000Z";
    const work = projected({ ...command(at), runId: delivery.item.runId }, 5);
    const recorded = projected(
      {
        ...answered.item,
        forkWork: {
          itemId: work.item.id,
          kind: "command_execution",
          at,
          summary: "Checked amber artwork",
          driver: ProviderDriverKind.make("codex"),
        },
      },
      2,
    );
    expect(formatItemCopyText(recorded, recorded.item)).toContain(
      "Codex · " + at + " · Checked amber artwork",
    );
    const withWork = (request: OrchestrationV2ProjectedTurnItem, reveal = false) =>
      deriveThreadFeedPresentation(
        buildThreadFeed([request, intervening, delivery, work], { cache }),
        null,
        new Set(),
        new Set(),
        null,
        false,
        cache,
        {
          toolCallVisibility: reveal ? "hideAll" : "zen",
          revealedMessageId: reveal ? MessageId.make(work.item.id) : null,
        },
      );
    const matchesWork = (entry: ThreadFeedEntry) =>
      threadFeedEntryMatchesSource(entry, work.item.id);
    expect(withWork(answered).some(matchesWork)).toBe(false);
    expect(withWork(recorded, true).find(matchesWork)?.id).toBe(threadFeedActivityId(work));
    const updated = withWork(recorded);
    const source = updated.find(matchesWork);
    expect(source?.id).toBe(threadFeedActivityId(work));
    expect(source?.type === "activity-group" && source.activities[0]?.forkLink).toBeUndefined();
    const origin = updated.find((entry) => threadFeedEntryMatchesSource(entry, recorded.item.id));
    expect(origin?.type === "activity-group" && origin.activities[0]?.forkLink?.target).toBe(
      delivery.item.id,
    );
    expect(withWork(answered).some(matchesWork)).toBe(false);
    expect(buildThreadFeed([answered, intervening], { cache })[0]).toMatchObject({
      activities: [expect.not.objectContaining({ forkLink: expect.anything() })],
    });
  });

  it("shows an answered secure card, and not the message that carries its answer", () => {
    const card = projected(
      {
        ...base("card", "2026-06-20T00:00:02.000Z", 1),
        type: "secret_request",
        label: "Printer key",
        reason: "To print labels.",
        secretStatus: "saved",
        forkRevision: 1,
      },
      1,
    );
    const answer = (cardId: string) =>
      projected(
        {
          ...userMessage("2026-06-20T00:00:04.000Z"),
          id: TurnItemId.make("answer"),
          messageId: MessageId.make(forkSecretAnswerMessageId(cardId)),
          runId: RunId.make("next"),
          text: "[Secret saved · Printer key · card]",
        },
        2,
      );
    const messages = (cardId: string) =>
      buildThreadFeed([card, answer(cardId)]).filter((entry) => entry.type === "message");
    expect(messages("card")).toHaveLength(0);
    // Its card is outside the loaded page. The message is written for the agent, with where the
    // value is, so it stays hidden there too.
    expect(messages("another")).toHaveLength(0);
    for (const answered of [
      card,
      { ...card, item: { ...card.item, forkAccess: { line: "Labels" } } },
    ])
      for (const entries of [
        buildThreadFeed([answered, answer("card")]),
        deriveThreadFeedPresentation(
          buildThreadFeed([answered, answer("card")]),
          null,
          new Set(),
          new Set(),
          null,
          false,
          undefined,
          { toolCallVisibility: "zen", revealedMessageId: null },
        ),
      ])
        expect(entries.some((entry) => threadFeedEntryMatchesSource(entry, "card"))).toBe(true);
  });
});
