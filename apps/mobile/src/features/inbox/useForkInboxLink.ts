import type { ParamListBase, StackNavigationState } from "@react-navigation/native";
import { forkInboxPlace } from "@t3tools/client-runtime/state/fork-inbox-folders";
import { useEffect } from "react";

import { resetRootStack, type RootStackNavigation } from "../../lib/root-stack-reset";
import { inboxView } from "../../state/fork-inbox-view";
import { useEnabledNavigationTabs } from "../layout/workspace/navigation-tabs";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import { splitForkInboxLink } from "./splitForkInboxLink";

/**
 * fork: inbox. Opens the Inbox's tab for a link to it, and gives the stack to draw meanwhile. The page
 * of the link is never drawn: UIKit ignores a pop while the push still runs, and would leave it on Chats.
 */
export function useForkInboxLink(
  state: StackNavigationState<ParamListBase>,
  navigation: RootStackNavigation & {
    readonly navigate: (name: string, params?: object) => void;
  },
) {
  const hasTab = useEnabledNavigationTabs().includes("inbox");
  const selectTab = useSelectWorkspaceTab();
  const { link, shown } = splitForkInboxLink(state, hasTab);
  const open = () => {
    if (!link) return;
    const { item, place } = (link.params ?? {}) as {
      readonly item?: string;
      readonly place?: string;
    };
    // An item opens in the whole Inbox, wherever it is filed.
    inboxView.place(forkInboxPlace(item ? undefined : place));
    // A link goes to the tab itself, so a sheet or a chat that is open gives way, as for Settings.
    resetRootStack(navigation, (current) => ({
      ...current,
      index: 0,
      routes: current.routes.filter((route) => route.name === "Home").slice(0, 1),
    }));
    selectTab("inbox");
    if (item) navigation.navigate("ForkInboxItem", { item });
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a link lands in the router's state, and only then can it be handed to the tab
  useEffect(() => {
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each link
    open();
  }, [link?.key]);
  return shown;
}
