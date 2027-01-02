import "~/index.css";

import { placeForkInbox } from "@t3tools/client-runtime/state/fork-inbox-updates";
import { createForkInboxPlaces } from "@t3tools/client-runtime/state/fork-inbox-filter";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { mSource } from "gt-react";
import type { MouseEvent } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { dismissContextMenu } from "../../contextMenuFallback";
import { readLocalApi } from "../../localApi";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { buildInboxEntryMenuItems, type InboxEntryMenuActionId } from "./inboxEntryMenu";
import { InboxFoot } from "./InboxFoot";
import { InboxList } from "./InboxList";

const ENV_ID = EnvironmentId.make("environment-local");
const NOW_MS = Date.parse("2026-12-22T20:00:00.000Z");

const emptyDeprioritized = {
  open: [],
  bots: [],
  snoozed: [],
  waiting: [],
  updates: [],
  briefings: [],
};

const makeEntry = (key: string, overrides?: Partial<ForkInboxEntry>): ForkInboxEntry => ({
  environmentId: ENV_ID,
  key,
  threadId: ThreadId.make(`thread:${key}`),
  botId: "scheduler",
  type: "question",
  version: "1",
  title: `Question ${key}`,
  category: "decision",
  createdAt: "2026-12-22T19:00:00.000Z",
  ...overrides,
});

const unpicked = {
  actions: { snoozeTogether: () => {}, dismissTogether: () => {}, acknowledgeTogether: () => {} },
  onLeft: () => {},
};

const bots = {
  of: () => undefined,
  name: () => "Scheduler",
} as never;

const places = createForkInboxPlaces({
  shells: [],
  bots: new Map(),
  projects: [],
  projectGrouping: {
    sidebarProjectGroupingMode: "repository",
    sidebarProjectGroupingOverrides: {},
  },
  machines: [],
  m: mSource,
});

const PRESETS = [
  {
    id: "in-1-hour",
    label: "In 1 hour",
    whenLabel: "5:00 PM",
    snoozedUntil: "2026-12-23T01:00:00.000Z",
  },
  {
    id: "tomorrow",
    label: "Tomorrow",
    whenLabel: "9:00 AM",
    snoozedUntil: "2026-12-23T17:00:00.000Z",
  },
] as const;

const openContextMenuGuard = (): Disposable => ({ [Symbol.dispose]: dismissContextMenu });

function makeContextMenuHandler(
  onAction: (entry: ForkInboxEntry, action: InboxEntryMenuActionId) => void,
) {
  return (entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    event.stopPropagation();
    const items = buildInboxEntryMenuItems({
      canOperate: true,
      canTriage: true,
      item: {
        ...(entry.snoozedUntil ? { snoozedDetail: "Tomorrow 9:00 AM" } : {}),
        canSnooze: true,
        snoozePresets: PRESETS,
        canTakeBack: Boolean(entry.startedThreadId),
        canStartThread: !entry.startedThreadId,
        canShowIn: false,
        canDismiss: true,
      },
      thread: {
        loaded: true,
        isBotThread: !entry.startedThreadId,
        isHandedOff: Boolean(entry.startedThreadId),
        canPopout: false,
        isPoppedOut: false,
        isPinned: false,
        isSettled: false,
        isRunning: false,
        hasCompletedRun: true,
        branch: null,
        hasPath: true,
        supports: { pinning: true, settlement: true },
      },
    });
    void settlePromise(() =>
      api.contextMenu.show(items, { x: event.clientX, y: event.clientY }, "mouse", {
        minWidth: 176,
      }),
    ).then((clicked) => {
      if (clicked._tag === "Success" && clicked.value !== null) {
        onAction(entry, clicked.value);
      }
    });
  };
}

it("moves the underline with the active Inbox filter", async () => {
  await using screen = await render(
    <ToggleGroup defaultValue={["all"]}>
      <ToggleGroupItem value="all">All</ToggleGroupItem>
      <ToggleGroupItem value="quick">Quick</ToggleGroupItem>
    </ToggleGroup>,
  );
  const all = screen.getByRole("button", { name: "All" });
  const quick = screen.getByRole("button", { name: "Quick" });
  const underlined = (element: Element) => {
    const line = getComputedStyle(element, "::before");
    return (
      line.backgroundColor === getComputedStyle(element).color &&
      line.bottom === "0px" &&
      parseFloat(line.height) > 0 &&
      parseFloat(line.height) < element.clientHeight / 2
    );
  };
  expect(underlined(all.element())).toBe(true);
  expect(underlined(quick.element())).toBe(false);
  await quick.click();
  expect(underlined(quick.element())).toBe(true);
  expect(underlined(all.element())).toBe(false);
});

it("keeps a bot's updates under its name when grouped by bot", async () => {
  const open = [
    makeEntry("hold", { title: "Hold the rooftop", botId: "tickets" }),
    makeEntry("plot", { title: "Approve the stage plot", botId: "stage" }),
  ];
  const told = (id: string, botId: string, request?: string) => ({
    environmentId: ENV_ID,
    threadId: ThreadId.make(request ? `thread:${request}` : `bot:${botId}`),
    botId,
    id,
    text: id,
    at: "2026-12-22T18:00:00.000Z",
    ...(request ? { request } : {}),
  });
  const updates = [
    told("The rooftop sold out", "tickets", "hold"),
    told("Refunds fell", "tickets"),
    told("The payout arrived", "deposits"),
  ];
  const list = (grouping: "bot" | "kind") => (
    <div className="flex h-120 w-86 flex-col">
      <InboxList
        mixed
        inbox={{
          open,
          bots: [],
          snoozed: [],
          waiting: [],
          updates,
          toRead: [],
          briefings: [],
          deprioritized: {
            open: [],
            bots: [],
            snoozed: [],
            waiting: [],
            updates: [],
            briefings: [],
          },
          more: 0,
          nowMs: NOW_MS,
          reach: { pending: false, unreached: [] },
        }}
        bots={{ of: () => undefined, name: (key: string) => key.split("\n")[1]! } as never}
        search=""
        grouping={grouping}
        sort="due"
        places={places}
        filters={[]}
        selected={null}
        settled={null}
        onSelect={() => {}}
        placed={placeForkInbox({ open, updates }, NOW_MS)}
        onUpdate={() => {}}
        {...unpicked}
      />
    </div>
  );
  await using screen = await render(list("bot"));
  await expect.element(screen.getByText("Refunds fell")).toBeVisible();
  const text = () => screen.getByTestId("inbox-list").element().textContent;
  const order = (...words: string[]) => words.map((word) => text().indexOf(word));
  const at = order(
    "tickets2",
    "Hold the rooftop",
    "The rooftop sold out",
    "Refunds fell",
    "stage1",
    "Approve the stage plot",
    "deposits1",
    "The payout arrived",
  );
  expect(at).not.toContain(-1);
  expect(at).toEqual(at.toSorted((a, b) => a - b));
  expect(text()).not.toContain("Good to know");
  await screen.rerender(list("kind"));
  await expect.element(screen.getByText("Good to know")).toBeVisible();
});

describe("InboxList right-click menu", () => {
  it("shows Snooze presets plus thread actions on open rows and dispatches the chosen action", async () => {
    using _menu = openContextMenuGuard();
    const openEntry = makeEntry("q1", { title: "Approve weekly calendar holds" });
    const onAction = vi.fn();

    await using screen = await render(
      <div className="flex h-120 w-86 flex-col">
        <InboxList
          mixed
          inbox={{
            open: [openEntry],
            bots: [],
            snoozed: [],
            waiting: [],
            updates: [],
            toRead: [],
            briefings: [],
            deprioritized: emptyDeprioritized,
            more: 0,
            nowMs: NOW_MS,
            reach: { pending: false, unreached: [] },
          }}
          bots={bots}
          search=""
          grouping="priority"
          sort="due"
          places={places}
          filters={[]}
          selected={null}
          settled={null}
          onSelect={() => {}}
          placed={placeForkInbox({ open: [openEntry], updates: [] }, NOW_MS)}
          onUpdate={() => {}}
          {...unpicked}
          onEntryContextMenu={makeContextMenuHandler(onAction)}
        />
      </div>,
    );

    const row = screen.getByRole("button", { name: /Approve weekly calendar holds/i });
    await userEvent.click(row, { button: "right" });

    const snoozeItem = page.getByRole("menuitem", { name: /^Snooze$/i });
    await expect.element(snoozeItem).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Start thread$/i })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Dismiss$/i })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Open thread$/i })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Pin thread$/i })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Settle thread$/i })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Copy link$/i })).toBeVisible();

    await userEvent.hover(snoozeItem);
    await expect.element(page.getByRole("menuitem", { name: /Custom/i })).toBeVisible();

    const submenu = page.getByRole("menu", { name: /Snooze/i });
    await userEvent.click(submenu.getByRole("menuitem").first());

    await expect.poll(() => onAction.mock.calls.length).toBe(1);
    expect(onAction).toHaveBeenCalledWith(openEntry, "snooze:in-1-hour");
  });

  it("offers Wake on snoozed rows and Archive thread on handed-off waiting rows", async () => {
    using _menu = openContextMenuGuard();
    const snoozedEntry = makeEntry("q2", {
      title: "Review holiday schedule",
      snoozedUntil: "2026-12-23T17:00:00.000Z",
    });
    const waitingEntry = makeEntry("q3", {
      title: "Draft vendor counteroffer",
      startedThreadId: ThreadId.make("user-thread-3"),
    });
    const onAction = vi.fn();

    await using screen = await render(
      <div className="flex h-120 w-86 flex-col">
        <InboxFoot
          news={false}
          inbox={{
            open: [],
            bots: [],
            snoozed: [snoozedEntry],
            waiting: [waitingEntry],
            updates: [],
            toRead: [],
            briefings: [],
            deprioritized: emptyDeprioritized,
            more: 0,
            nowMs: NOW_MS,
            reach: { pending: false, unreached: [] },
          }}
          bots={bots}
          selected={null}
          quiet={[]}
          asked={[]}
          onUpdate={() => {}}
          onReadQuiet={() => {}}
          onSelect={() => {}}
          onWake={() => {}}
          onTakeBack={() => {}}
          onEntryContextMenu={makeContextMenuHandler(onAction)}
          history={false}
          onHistory={() => {}}
        />
      </div>,
    );

    await userEvent.click(screen.getByRole("button", { name: "More", exact: true }));
    await userEvent.click(screen.getByRole("button", { name: /Snoozed/i }));
    await userEvent.click(page.getByRole("button", { name: /Review holiday schedule/i }), {
      button: "right",
    });
    const wakeItem = page.getByRole("menuitem", { name: /^Wake/i });
    await expect.element(wakeItem).toBeVisible();
    await userEvent.click(wakeItem);
    await expect.poll(() => onAction.mock.calls.length).toBe(1);
    expect(onAction).toHaveBeenCalledWith(snoozedEntry, "wake");

    await userEvent.click(screen.getByRole("button", { name: /Waiting on others/i }));
    await userEvent.click(page.getByRole("button", { name: /Draft vendor counteroffer/i }), {
      button: "right",
    });
    const archiveItem = page.getByRole("menuitem", { name: /^Archive thread$/i });
    await expect.element(archiveItem).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Take back$/i })).toBeVisible();
    await userEvent.click(archiveItem);
    await expect.poll(() => onAction.mock.calls.length).toBe(2);
    expect(onAction).toHaveBeenLastCalledWith(waitingEntry, "archive");
  });

  it("shows a collapsed Deprioritized section with count and expands its entries on click", async () => {
    const mutedEntry = makeEntry("q-muted", {
      title: "Low-priority newsletter digest",
      botId: "newsletter",
    });
    const onSelect = vi.fn();

    await using screen = await render(
      <div className="flex h-120 w-86 flex-col">
        <InboxFoot
          news={false}
          inbox={{
            open: [],
            bots: [],
            snoozed: [],
            waiting: [],
            updates: [],
            toRead: [],
            briefings: [],
            deprioritized: {
              ...emptyDeprioritized,
              open: [mutedEntry],
            },
            more: 0,
            nowMs: NOW_MS,
            reach: { pending: false, unreached: [] },
          }}
          bots={bots}
          selected={null}
          quiet={[]}
          asked={[]}
          onUpdate={() => {}}
          onReadQuiet={() => {}}
          onSelect={onSelect}
          onWake={() => {}}
          onTakeBack={() => {}}
          history={false}
          onHistory={() => {}}
        />
      </div>,
    );

    const toggle = screen.getByRole("button", { name: /Deprioritized/i });
    await expect.element(toggle).toBeVisible();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Low-priority newsletter digest").query()).toBeNull();

    await userEvent.click(toggle);
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    const row = screen.getByRole("button", { name: /Low-priority newsletter digest/i });
    await expect.element(row).toBeVisible();
    await userEvent.click(row);
    expect(onSelect).toHaveBeenCalledWith(mutedEntry);
  });
});
