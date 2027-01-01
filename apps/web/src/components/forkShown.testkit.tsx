// oxlint-disable t3code/no-untranslated-copy -- What agents wrote in a test.
import { NodeId, RuntimeRequestId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxRow } from "@t3tools/contracts/forkInboxList";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { refreshForkInbox } from "~/state/forkInbox";
import {
  ENVIRONMENT_ID,
  answerRpc,
  type FakeThread,
  installFakeEnvironment,
  threadWithHistory,
  updateFakeThread,
} from "../../test/fakeEnvironment";

type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
type DraftItem = Extract<OrchestrationV2TurnItem, { type: "comma_draft" }>;

/** What a thread of the scene asks the user. */
export interface SceneRequest {
  readonly topic: string;
  /** The title of the thread that asks. */
  readonly from: string;
  readonly title: string;
  readonly question?: Partial<QuestionItem["questions"][number]>;
  readonly draft?: Partial<DraftItem>;
}

const AT = "2026-12-30T09:00:00.000Z";

/**
 * One thread and the requests of other threads it shows. The server side of it is only what those
 * threads hold: `change` is an agent or another device, and every client hears of it from the list.
 */
export function shownScene(name: string, asked: readonly SceneRequest[]) {
  const threadIds = new Map(
    [...new Set(asked.map(({ from }) => from))].map(
      (title, index) => [title, ThreadId.make(`${name}-owner-${index}`)] as const,
    ),
  );
  const { messageId: _, ...base } = threadWithHistory(name, 1).items[0] as Extract<
    OrchestrationV2TurnItem,
    { type: "user_message" }
  >;
  const requests = asked.map(({ topic, from, title, question, draft }) => {
    const threadId = threadIds.get(from)!;
    const key = RuntimeRequestId.make(
      draft ? `comma-draft:${name}:${topic}` : `fork:inbox:${name}:${topic}`,
    );
    const { inputIntent: _intent, text: _text, attachments: _files, ...own } = base;
    const item = (
      draft
        ? {
            ...own,
            threadId,
            type: "comma_draft",
            id: key,
            conversationId: topic,
            draftId: topic,
            draftUpdatedAt: 1,
            platform: "gmail",
            recipientName: topic,
            recipientAddress: "erin@quartet.example",
            attachments: [],
            url: "https://comma.example/c",
            draftStatus: "open",
            text: "Hi",
            ...draft,
          }
        : {
            ...own,
            threadId,
            type: "user_input_request",
            id: TurnItemId.make(`item:${key}`),
            requestId: key,
            responseMode: "message",
            status: "waiting",
            completedAt: null,
            questions: [
              {
                id: `${topic}-1`,
                header: topic,
                question: `${topic}?`,
                options: [
                  { label: "Yes", description: "Do it" },
                  { label: "No", description: "Leave it" },
                ],
                forkRevision: 1,
                forkFacts: { title },
                ...question,
              },
            ],
          }
    ) as QuestionItem | DraftItem;
    const row = {
      key,
      threadId,
      botId: `thread:${threadId}`,
      type: draft ? "draft" : "question",
      title,
      category: draft
        ? "review"
        : question?.forkFacts?.pullRequest
          ? "code"
          : question?.forkTask
            ? "task"
            : "decision",
      createdAt: AT,
      version: "1",
    } as unknown as ForkInboxRow;
    return { key, threadId, item, row: row as ForkInboxRow | null };
  });
  const find = (topic: string) => requests[asked.findIndex((one) => one.topic === topic)]!;
  const owners = (): FakeThread[] =>
    [...threadIds].map(([title, id]) => {
      const thread = threadWithHistory(id, 1);
      const own = requests.filter(({ threadId }) => threadId === id);
      return {
        ...thread,
        title,
        items: [...thread.items, ...own.map(({ item }, at) => ({ ...item, ordinal: 2 + at }))],
        runtimeRequests: own.flatMap(({ key, item }) =>
          item.type === "user_input_request"
            ? [
                {
                  id: key,
                  nodeId: NodeId.make(`node:${key}`),
                  providerTurnId: null,
                  nativeRequestRef: null,
                  kind: "user_input" as const,
                  status: item.status === "waiting" ? ("pending" as const) : ("resolved" as const),
                  responseCapability: { type: "message" as const },
                  createdAt: item.updatedAt,
                  resolvedAt: item.completedAt,
                },
              ]
            : [],
        ),
      };
    });
  const rpcs = [
    answerRpc(WS_METHODS.forkInboxList, () =>
      Effect.succeed({ rows: requests.flatMap(({ row }) => row ?? []), updates: [], more: 0 }),
    ),
    answerRpc(WS_METHODS.forkInboxItem, ({ threadId, key }) =>
      Effect.succeed({
        item:
          requests.find(
            (one) => one.threadId === threadId && (one.key === key || one.item.id === key),
          )?.item ?? null,
        responseCapability: "message",
        talks: true,
      }),
    ),
    answerRpc(WS_METHODS.forkCommaDraftHistory, () => Effect.succeed({ messages: [] })),
  ];
  return {
    threadIds,
    find,
    /** Goes to the fake machine with the thread that shows them. */
    install(here: Partial<FakeThread> = {}, at = AT) {
      const shown = requests.map(({ key, threadId }) => ({ requestId: key, threadId, at }));
      const environment = installFakeEnvironment(
        [
          {
            ...threadWithHistory(name, 1),
            ...here,
            forkShell: { forkShown: shown },
          },
          ...owners(),
        ],
        { acceptCommands: true },
      );
      return {
        [Symbol.dispose]: () => {
          environment[Symbol.dispose]();
          for (const rpc of rpcs) rpc[Symbol.dispose]();
        },
      };
    },
    /** The item and its line in the Inbox changed on the server. A null line is one that is over. */
    async change(topic: string, item: object, row: object | null) {
      const request = find(topic);
      request.item = { ...request.item, ...item } as typeof request.item;
      request.row = row && ({ ...request.row, ...row } as ForkInboxRow);
      for (const owner of owners()) if (owner.id === request.threadId) updateFakeThread(owner);
      await refreshForkInbox(ENVIRONMENT_ID);
    },
    /** Answered with a button, in the thread `where` or else at home. */
    answer(topic: string, label: string, where?: string) {
      const { item, key } = find(topic);
      const question = item.type === "user_input_request" ? item.questions[0]! : null;
      return this.change(
        topic,
        {
          status: "completed",
          completedAt: DateTime.makeUnsafe(Date.now()),
          ...(where ? { forkAnsweredIn: where } : {}),
          questionAnswer: {
            requestId: key,
            answers: { [question!.id]: label },
            attachmentsByQuestionId: {},
            questionTextById: {},
          },
        },
        null,
      );
    },
  };
}
