import { describe, expect, it } from "vite-plus/test";

import {
  MOBILE_DEFAULT_STORED_LAYOUT,
  type SidebarRowLayout,
  moveSidebarRowToken,
  resolveSidebarRowLayout,
  storedSidebarRowLayout,
} from "./threadRowLayout.ts";

const ids = (layout: SidebarRowLayout) => ({
  top: layout.top.map((token) => token.id),
  middle: layout.middle.map((token) => token.id),
  bottom: layout.bottom.map((token) => token.id),
  hidden: layout.hidden.map((token) => token.id),
});

describe("the fork's row items", () => {
  it("shows compact owners on desktop and phone and honors an explicit choice to hide them", () => {
    for (const defaults of [undefined, MOBILE_DEFAULT_STORED_LAYOUT]) {
      const current = resolveSidebarRowLayout({}, defaults);
      expect(current.bottom[0]).toMatchObject({ id: "owner", form: "compact" });
      const hidden = moveSidebarRowToken(current, "owner", "hidden", 0);
      const saved = storedSidebarRowLayout(hidden, defaults);
      const restored = ids(resolveSidebarRowLayout(saved, defaults));
      expect(restored.hidden).toContain("owner");
      expect([...restored.top, ...restored.middle, ...restored.bottom]).not.toContain("owner");
    }
  });

  it("keeps the pin where it was drawn in a layout saved before it could move", () => {
    const thread = { top: ["projectIcon", "title", "time"], hidden: ["projectName"] };
    expect(ids(resolveSidebarRowLayout(thread)).top).toEqual([
      "projectIcon",
      "pin",
      "title",
      "time",
    ]);
    const hidden = { top: ["title"], hidden: ["pin"] };
    expect(ids(resolveSidebarRowLayout(hidden)).hidden).toContain("pin");
    expect(ids(resolveSidebarRowLayout({})).top.slice(0, 2)).toEqual(["projectIcon", "pin"]);
  });
});
