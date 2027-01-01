// fork: agent-messages. What the filter does to the list, and a timeline that has none.
import type { LegendListRef } from "@legendapp/list/react";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { type ComponentProps, createRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { SideThreadsOpenContext } from "~/hooks/useSideThreadTrigger";
import { deriveTimelineEntriesFromVisibleTurnItems } from "~/session-logic";
import { ENVIRONMENT_ID, type FakeThread } from "../../../test/fakeEnvironment";
import { agentThread, CATALOG } from "../../../test/forkAgentThread";
import { render } from "../../../test/render";
import { ForkAgentViewContext, setForkAgentFilter, useForkAgentView } from "./forkAgentView";
import { MessagesTimeline } from "./MessagesTimeline";

const row = (id: string) =>
  document.querySelector<HTMLElement>(`[data-timeline-row-id="${CSS.escape(id)}"]`);
const scroller = () => document.querySelector<HTMLElement>(".messages-timeline-scroll")!;
const kinds = (kind: string) =>
  document.querySelectorAll<HTMLElement>(`[data-timeline-row-kind="${kind}"]`);
const isInView = (element: HTMLElement | null) => {
  if (!element) return false;
  const { top, bottom } = element.getBoundingClientRect();
  const view = scroller().getBoundingClientRect();
  return bottom > view.top && top < view.bottom;
};

/** The device's own choice, put back when the test ends. */
const startWith = (show: "everything" | "me"): Disposable => {
  setForkAgentFilter("", { show });
  return { [Symbol.dispose]: () => setForkAgentFilter("", { show: "everything" }) };
};

type TimelineProps = ComponentProps<typeof MessagesTimeline>;
const KEY = `${ENVIRONMENT_ID}:timeline-alone`;

const entriesOf = (thread: FakeThread): TimelineProps["timelineEntries"] =>
  deriveTimelineEntriesFromVisibleTurnItems({
    optimisticMessages: [],
    visibleTurnItems: thread.items.map((item, position): OrchestrationV2ProjectedTurnItem => ({
      position,
      visibility: "local",
      sourceThreadId: thread.id,
      sourceItemId: item.id,
      item,
    })),
  });

function timelineProps(listRef: TimelineProps["listRef"]): Omit<TimelineProps, "timelineEntries"> {
  const ignore = () => {};
  return {
    isWorking: false,
    listRef,
    latestRun: null,
    turnDiffSummaries: [],
    runs: [],
    routeThreadKey: KEY,
    onOpenThread: ignore,
    supportsConversationRollback: false,
    onRevertToTurnCount: ignore,
    isRevertingCheckpoint: false,
    onImageExpand: ignore,
    activeThreadEnvironmentId: ENVIRONMENT_ID,
    markdownCwd: undefined,
    resolvedTheme: "light",
    timestampFormat: "locale",
    workspaceRoot: undefined,
    anchorMessageId: null,
    onAnchorReady: ignore,
    onAnchorSizeChanged: ignore,
    contentInsetEndAdjustment: 0,
    emptyPlaceholderInset: 0,
    liveFollowEnabled: true,
    onIsAtEndChange: ignore,
  };
}

function box() {
  const container = document.createElement("div");
  container.style.cssText = "height: 700px; width: 900px; display: flex; flex-direction: column;";
  return container;
}

function FilteredTimeline(props: Partial<TimelineProps> & Pick<TimelineProps, "timelineEntries">) {
  const view = useForkAgentView(KEY, null);
  const [listRef] = useState(() => createRef<LegendListRef | null>());
  return (
    <ForkAgentViewContext value={view}>
      <MessagesTimeline {...timelineProps(listRef)} {...props} />
    </ForkAgentViewContext>
  );
}

it("opens the stretch that hides what find is at", async () => {
  using _choice = startWith("me");
  const entries = entriesOf(CATALOG);
  await using screen = await render(<FilteredTimeline timelineEntries={entries} />, {
    container: box(),
  });
  await vi.waitFor(() => expect(kinds("fork-agent-stretch")).not.toHaveLength(0));
  expect(row("message-stock-count")).toBeNull();
  await screen.rerender(
    <FilteredTimeline
      timelineEntries={entries}
      liveFollowEnabled={false}
      findOpen
      findExpanded
      findQuery="rain barrel"
      activeFindMatch={{ entryId: "message-stock-count", runId: null, occurrence: 0 }}
    />,
  );
  await vi.waitFor(() => expect(isInView(row("message-stock-count"))).toBe(true));
});

it("loads earlier turns until the filter has something to show, one page at a time", async () => {
  const PAGES = 9;
  // Only the first page has a word of the user's.
  const turns = Array.from({ length: PAGES }, (_, index) =>
    index === 0
      ? [{ user: "The very first question" }, { reply: "The very first answer" }]
      : [
          { from: "print" as const, id: `update-${index}`, text: `Update ${index}` },
          { reply: `Noted ${index}` },
        ],
  );
  const whole = agentThread("paged", "Paged", turns);
  const loads: number[] = [];
  function Paged() {
    const [first, setFirst] = useState(PAGES - 1);
    const [isLoading, setIsLoading] = useState(false);
    const shown = new Set(whole.runs.slice(first).map((run) => run.id));
    const items = whole.items.filter((item) => item.runId !== null && shown.has(item.runId));
    return (
      <FilteredTimeline
        timelineEntries={entriesOf({ ...whole, items })}
        historyControls={{
          hasMoreHistory: first > 0,
          loading: isLoading,
          error: null,
          onLoadEarlier: () => {
            loads.push(first);
            setIsLoading(true);
            setTimeout(() => {
              setFirst(first - 1);
              setIsLoading(false);
            }, 20);
          },
        }}
      />
    );
  }
  using _choice = startWith("me");
  await using _screen = await render(<Paged />, { container: box() });
  await vi.waitFor(() => expect(scroller().textContent).toContain("The very first answer"), 10_000);
  expect(loads).toEqual(Array.from({ length: PAGES - 1 }, (_, index) => PAGES - 1 - index));
  expect(kinds("fork-agent-stretch")[0]!.textContent).toContain(`${PAGES - 1} messages`);
});

it("draws them in a timeline that has no filter and opens no threads", async () => {
  using _choice = startWith("me");
  await using _screen = await render(
    <SideThreadsOpenContext value={false}>
      <MessagesTimeline {...timelineProps(createRef())} timelineEntries={entriesOf(CATALOG)} />
    </SideThreadsOpenContext>,
    { container: box() },
  );
  await vi.waitFor(() => expect(row("message-stock-count")).not.toBeNull());
  const line = row("message-stock-count")!;
  expect([...line.querySelectorAll("button")].map((button) => button.ariaLabel)).toEqual([
    null,
    "Open message",
    null,
  ]);
});
