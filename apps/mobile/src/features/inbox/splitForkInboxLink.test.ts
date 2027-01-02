import { expect, it } from "vite-plus/test";

import { projectWorkspaceStack } from "../../native/workspace-stack-projection";
import { splitForkInboxLink } from "./splitForkInboxLink";

const home = { key: "home", name: "Home" };
const thread = { key: "thread", name: "Thread" };
const sheet = { key: "sheet", name: "NewTaskSheet" };
const link = { key: "link", name: "ForkInbox", params: { item: "one" } };
const stack = (...routes: (typeof home)[]) => ({
  key: "root",
  type: "stack" as const,
  stale: false as const,
  index: routes.length - 1,
  routeNames: ["Home"],
  routes,
  preloadedRoutes: [],
});
const drawn = (state: ReturnType<typeof stack>) => {
  const { detail, overlays } = projectWorkspaceStack(state, (route) => route.name === sheet.name);
  return [...detail, ...overlays].map((route) => route.key);
};

it("never draws the page of a link where the Inbox has a tab", () => {
  for (const under of [[home], [home, thread], [home, sheet]]) {
    const { link: found, shown } = splitForkInboxLink(stack(...under, link), true);
    expect(found).toBe(link);
    expect(drawn(shown)).toEqual(under.slice(1).map((route) => route.key));
  }
});

it("keeps the page where the Inbox has no tab", () => {
  const { link: found, shown } = splitForkInboxLink(stack(home, link), false);
  expect(found).toBeUndefined();
  expect(drawn(shown)).toEqual(["link"]);
});
