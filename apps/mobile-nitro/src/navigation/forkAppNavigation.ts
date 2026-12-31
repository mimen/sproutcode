import type { NavigationContainer } from "nitro-ui-navigation";
import type { ComponentRef } from "react";

import type { TabRoutes } from "../routes.ts";
import type { AppLink } from "./appLinks.ts";

type Container = ComponentRef<typeof NavigationContainer>;
type Stack = NonNullable<ReturnType<Container["getRootState"]>>;
type Route = Stack["routes"][number];
type Page = { readonly name: string; readonly params?: object };

interface Navigation {
  readonly hasTab: (tab: keyof TabRoutes) => boolean;
  readonly stackOf: (tab: keyof TabRoutes) => Stack | undefined;
  readonly topOf: (stack: Stack) => Route | undefined;
  readonly routeParams: (route: Route) => Readonly<Record<string, unknown>>;
  readonly showDetailInTab: (
    tab: keyof TabRoutes,
    primary: Page,
    followUps: readonly Page[],
    isOpen: (route: Route) => boolean,
  ) => void;
  readonly pushInTab: (
    tab: keyof TabRoutes,
    screens: readonly Page[],
    isOpen: (route: Route) => boolean,
  ) => void;
}

export function openForkAppLink(
  link: AppLink,
  container: Pick<Container, "navigate" | "dispatch">,
  navigation: Navigation,
): boolean {
  if (link.kind !== "today" && link.kind !== "inbox" && link.kind !== "tasks") return false;
  const { hasTab, stackOf, topOf, routeParams, showDetailInTab, pushInTab } = navigation;
  const tab = hasTab("Chats") ? "Chats" : "SettingsTab";
  if (link.kind === "today") {
    showDetailInTab(
      tab,
      { name: "ForkToday", params: { view: link.view } },
      [],
      (route) => route.name === "ForkToday" && routeParams(route).view === link.view,
    );
    return true;
  }
  if (link.kind === "tasks") {
    const { task } = link;
    showDetailInTab(
      tab,
      { name: "ForkTasks" },
      task ? [{ name: "ForkTask", params: task }] : [],
      (route) => {
        if (!task) return route.name === "ForkTasks";
        const { environmentId, taskId } = routeParams(route);
        return (
          route.name === "ForkTask" &&
          environmentId === task.environmentId &&
          taskId === task.taskId
        );
      },
    );
    return true;
  }
  const { item } = link;
  const stack = stackOf(tab);
  const top = stack && topOf(stack);
  if (item && top?.name === "ForkInboxItem" && !routeParams(top).past) {
    // An answer taken back opens on the page that moved on from it.
    container.navigate("Tabs", { screen: tab });
    container.dispatch({ type: "SET_PARAMS", payload: { params: { item } }, source: top.key });
    return true;
  }
  const page = { name: "ForkInboxItem", params: { item } };
  if (item && top?.name === "ForkInbox") {
    pushInTab(tab, [page], () => false);
  } else {
    showDetailInTab(tab, { name: "ForkInbox" }, item ? [page] : [], (route) =>
      item ? routeParams(route).item === item : route.name === "ForkInbox",
    );
  }
  return true;
}
