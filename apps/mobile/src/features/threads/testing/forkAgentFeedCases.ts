// fork: agent-messages. What a thread's list draws for agents' messages, run by the feed's own test.
import { RegistryContext } from "@effect/atom-react";
import {
  EnvironmentId,
  MessageId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { buildThreadFeed } from "@t3tools/client-runtime/work-log/thread-feed";
import * as DateTime from "effect/DateTime";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act, type ComponentProps, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, type Mock } from "vite-plus/test";

import { atomRegistryModule } from "./forkAgentFeedState";
import { useForkAgentFilterMenu } from "../forkAgentFilterMenu";
import type { ThreadFeed } from "../ThreadFeed";

type FeedProps = ComponentProps<typeof ThreadFeed>;

const environmentId = EnvironmentId.make("bakery");
const threadId = ThreadId.make("counter");
const REPLY = "[Inbox reply · Pick a glaze · v2 · fork:inbox:glaze:0 · still open]\nHoney, please";

const item = (id: string, run: string, second: number) => {
  const at = DateTime.makeUnsafe(Date.UTC(2026, 0, 1, 0, 0, second));
  return {
    id: TurnItemId.make(id),
    threadId,
    runId: RunId.make(run),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: second,
    status: "completed" as const,
    title: null,
    startedAt: at,
    completedAt: at,
    updatedAt: at,
  };
};
const said = { type: "user_message", inputIntent: "turn_start", attachments: [] } as const;

const items: OrchestrationV2TurnItem[] = [
  {
    ...item("reply", "run-1", 1),
    ...said,
    messageId: MessageId.make("m-reply"),
    createdBy: "user",
    creationSource: "mobile",
    text: REPLY,
  },
  {
    ...item("hot", "run-2", 2),
    ...said,
    messageId: MessageId.make("m-hot"),
    createdBy: "agent",
    creationSource: "mcp",
    linkedSender: { environmentId, threadId: ThreadId.make("oven"), title: "Oven" },
    text: "The oven is **hot**\n\nAll three trays fit.",
  },
  {
    ...item("thanks", "run-2", 3),
    type: "dynamic_tool",
    toolName: "mcp__t3-code__t3_thread_send",
    input: { threadId: "oven", message: "Trays are going in" },
    output: { threadId: "oven" },
  },
  {
    ...item("told", "run-2", 4),
    type: "assistant_message",
    messageId: MessageId.make("m-told"),
    text: "I told the oven.",
    streaming: false,
  },
];

export const forkAgentFeedItems = items.map((entry, position) => ({
  position,
  visibility: "local" as const,
  sourceThreadId: threadId,
  sourceItemId: entry.id,
  item: entry,
}));

/** The thread's title menu, opened, over the line that says which filter is on. */
function Header() {
  const { items: menu, bar } = useForkAgentFilterMenu({ environmentId, threadId }, "Bakery");
  const choices = menu.flatMap((entry) => ("items" in entry ? entry.items : []));
  return createElement(
    "nav",
    null,
    createElement("h1", null, bar.subtitle),
    choices.map((choice) =>
      createElement(
        "button",
        { key: choice.id, onClick: "onPress" in choice ? choice.onPress : undefined },
        choice.title,
      ),
    ),
  );
}

export function forkAgentFeedCases(Feed: typeof ThreadFeed, navigate: Mock) {
  describe("ThreadFeed with agents' messages", () => {
    it("draws them as rows, filters them, and brings back one that is jumped to", async () => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      const container = document.createElement("div");
      const root = createRoot(container);
      const feed = buildThreadFeed(forkAgentFeedItems);
      const render = (more: Partial<FeedProps> = {}) =>
        act(async () =>
          root.render(
            createElement(
              RegistryContext as unknown as (props: {
                value: AtomRegistry.AtomRegistry;
                children?: ReactNode;
              }) => ReactNode,
              { value: atomRegistryModule.appAtomRegistry },
              createElement(Header),
              createElement(Feed, {
                environmentId,
                threadId,
                detailRef: { environmentId, threadId },
                threadTitle: "Counter",
                feed,
                queuedMessages: [],
                dispatchingMessageId: null,
                onEditPendingMessage: null,
                contentPresentation: { kind: "ready" },
                latestRun: null,
                activeWorkStartedAt: null,
                listRef: { current: null },
                freeze: { value: false } as FeedProps["freeze"],
                contentInsetEndAdjustment: { value: 0 } as FeedProps["contentInsetEndAdjustment"],
                anchorMessageId: null,
                keyboardOffset: 0,
                ...more,
              }),
            ),
          ),
        );
      const choices = () => [...container.querySelectorAll<HTMLButtonElement>("nav button")];
      const pick = (title: string) =>
        act(async () =>
          choices()
            .find((choice) => choice.textContent === title)!
            .click(),
        );
      const line = () => container.querySelector("h1")!.textContent;
      const press = (label: string) =>
        act(async () =>
          container.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`)!.click(),
        );
      const text = () => container.querySelector("nav")!.nextElementSibling!.textContent;
      try {
        await render();
        // Two lines each, without the markdown, and no tool call for the one that went out.
        expect(text()).toContain("The oven is hot");
        expect(text()).not.toContain("All three trays fit.");
        expect(text()).toContain("Trays are going in");
        expect(text()).toContain("I told the oven.");
        // The Inbox reply says what it answers, without the label its agent reads.
        expect(text()).toContain("Pick a glaze");
        expect(text()).toContain("Honey, please");
        expect(text()).not.toContain("still open");
        expect(choices().map(({ textContent }) => textContent)).toEqual([
          "Everything",
          "Just me",
          "Agents",
          "Oven",
        ]);
        expect(line()).toBe("");

        // The whole row opens it, and the name in it goes to the conversation.
        const preview = [...container.querySelectorAll("span")].find(
          (entry) => entry.textContent === "The oven is hot",
        );
        await act(async () => preview!.closest("button")!.click());
        expect(text()).toContain("All three trays fit.");
        await press("From Oven");
        expect(navigate).toHaveBeenLastCalledWith("ForkAgentConversation", {
          environmentId,
          threadId,
          agent: `${environmentId}\noven`,
          at: "hot",
        });

        await pick("Just me");
        expect(line()).toBe("Just me · Bakery");
        expect(text()).toContain("Honey, please");
        expect(text()).toContain("2 messages");
        expect(text()).not.toContain("Trays are going in");
        expect(text()).not.toContain("I told the oven.");
        await press("Oven, 2 messages");
        expect(text()).toContain("Trays are going in");
        expect(text()).toContain("Hide 2 messages");

        await pick("Oven");
        expect(line()).toBe("Oven · Bakery");
        expect(text()).not.toContain("Honey, please");
        expect(text()).toContain("All three trays fit.");

        await render({ jumpToMessageId: MessageId.make("m-told") });
        expect(text()).toContain("I told the oven.");
        expect(line()).toBe("");
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
}
