import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { createSidebarSortingStrategy } from "./Sidebar.drag";
import { listsInNeedsYou } from "./Sidebar.forkNeedsYou.logic";
import {
  resolveSidebarDropTarget,
  sidebarListItemId,
  sidebarMarkerId,
  type SidebarListItem,
  type SidebarListMarker,
  type SidebarSection,
} from "./Sidebar.logic";

describe("Needs you while dragging", () => {
  const marker = (name: SidebarListMarker): SidebarListItem => ({ kind: "marker", marker: name });
  const row = (key: string, section: SidebarSection): SidebarListItem => ({
    kind: "thread",
    key,
    section,
  });
  const items = [
    marker("needs-header"),
    row("waiting", "needs"),
    marker("pinned-header"),
    row("pinned", "pinned"),
    marker("pinned-divider"),
    marker("active-placeholder"),
    row("active", "active"),
    row("other", "active"),
    marker("settled-header"),
    marker("settled-placeholder"),
  ];

  it("takes no drops and stays out of the pinned order", () => {
    expect(resolveSidebarDropTarget(items, "active", "waiting")).toBeNull();
    expect(resolveSidebarDropTarget(items, "active", "needs-header")).toBeNull();
    expect(resolveSidebarDropTarget(items, "active", "pinned")).toMatchObject({
      section: "pinned",
      pinnedOrder: ["active", "pinned"],
    });
  });

  it("holds its place while a row moves to Pinned", () => {
    let top = 0;
    const rects = items.map((item) => {
      const height = item.kind === "thread" ? (item.section === "needs" ? 54 : 82) : 32;
      const rect = { top, height, bottom: top + height, left: 0, right: 260, width: 260 };
      top += height + 1;
      return rect;
    });
    const strategy = createSidebarSortingStrategy({
      items,
      settledOrder: [],
      settledExpanded: false,
    });
    const activeIndex = items.findIndex((item) => sidebarListItemId(item) === "active");
    const args = {
      activeIndex,
      overIndex: items.findIndex((item) => sidebarListItemId(item) === "pinned"),
      activeNodeRect: rects[activeIndex]!,
      rects,
    };
    const transform = (id: string) =>
      strategy({ ...args, index: items.findIndex((item) => sidebarListItemId(item) === id) });
    expect(transform(sidebarMarkerId("needs-header"))).toMatchObject({ y: 0, scaleY: 1 });
    expect(transform("waiting")).toMatchObject({ y: 0, scaleY: 1 });
    expect(transform("pinned")?.y).toBeGreaterThan(0);
  });
});

it("keeps a row in the section its rename began in when it starts or stops waiting", () => {
  const thread = (waiting: boolean) => ({
    environmentId: EnvironmentId.make("local"),
    id: ThreadId.make("renamed"),
    hasPendingApprovals: waiting,
    hasPendingUserInput: false,
    runtime: null,
  });
  const held = (section: SidebarSection) => listsInNeedsYou({ key: "local:renamed", section });
  expect(listsInNeedsYou(null)(thread(true))).toBe(true);
  expect(held("needs")(thread(false))).toBe(true);
  expect(held("active")(thread(true))).toBe(false);
});
