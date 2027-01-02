import { forkInboxPlace } from "@t3tools/client-runtime/state/fork-inbox-folders";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { Toolbar } from "../../components/ui/Toolbar";
import { useContentTopInset } from "../../components/ui/useBarInset";
import { inboxView } from "../../state/fork-inbox-view";
import { useEnabledNavigationTabs } from "../layout/workspace/navigation-tabs";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { usePageKeyboardHeight } from "../keyboard/usePageKeyboardHeight";
import { InboxList } from "./InboxList";
import { InboxListTools } from "./InboxListTools";
import { useInboxNavigation } from "./useInboxNavigation";

/** fork: inbox. The Inbox as a workspace tab, whose bar and search the workspace draws. */
export function ForkInboxTab() {
  const workspace = useWorkspaceTabControls()!;
  const isSearching = useWorkspaceTabsSelector(
    (state) => state.tabs.inbox.searchMode !== "resting",
  );
  const search = useWorkspaceTabsSelector((state) =>
    state.tabs.inbox.searchMode === "resting" ? "" : state.tabs.inbox.query,
  );
  // Only the search types in the list. Any other keyboard belongs to the item that was just
  // answered, and the line with Undo must not stand on it and drop as it leaves.
  const keyboard = usePageKeyboardHeight();
  const { bottomClearance } = workspace;
  const [resting, setResting] = useState(bottomClearance);
  if (keyboard === 0 && resting !== bottomClearance) setResting(bottomClearance);
  const topInset = useContentTopInset();
  const { navigation, openEntry, openReport, openThread, showInChat } = useInboxNavigation();
  const [initialScrollOffset] = useState(() => workspace.getScrollOffset("inbox"));
  return (
    <InboxList
      search={search ?? ""}
      topInset={topInset}
      bottomInset={isSearching ? bottomClearance : resting}
      initialScrollOffset={initialScrollOffset}
      onScrollOffset={(offset) => workspace.recordScrollOffset("inbox", offset)}
      onOpen={openEntry}
      onOpenReport={openReport}
      onShowInChat={showInChat}
      onOpenThread={openThread}
      onHistory={() => navigation.navigate("ForkInboxHistory")}
    />
  );
}

/** Which place is open, and what can be done to its list. */
export function ForkInboxTabTitle() {
  return <InboxListTools />;
}

/** The day's briefing, beside the search of the Inbox. */
export function useForkTodayButton(tab: string) {
  const gt = useGT();
  const navigation = useNavigation();
  return tab === "inbox" ? (
    <Toolbar.Button
      accessibilityLabel={gt`Today`}
      icon="sun.max"
      onPress={() => navigation.navigate("ForkInboxToday")}
    />
  ) : null;
}

/** The Inbox as a page: how Android reaches it from Chats, and where a link to it leads. */
export function InboxRouteScreen({
  route,
}: StaticScreenProps<{ readonly item?: string; readonly place?: string } | undefined>) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { navigation, openEntry, openReport, openThread, showInChat } = useInboxNavigation();
  const hasTab = useEnabledNavigationTabs().includes("inbox");
  const selectTab = useSelectWorkspaceTab();
  const [search, setSearch] = useState("");
  const item = route.params?.item;
  const place = route.params?.place;
  const settle = () => {
    // An item opens in the whole Inbox, wherever it is filed.
    inboxView.place(forkInboxPlace(item ? undefined : place));
    // Where the Inbox has a tab, a link opens that rather than a second one over it.
    if (hasTab) selectTab("inbox");
    if (item) openEntry(item);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a link lands on this route, and only then can it hand over to the tab and the entry it names
  useEffect(() => {
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each link: a second one can reach this page while it is open
    settle();
  }, [item, place]);
  return (
    <>
      <AppBar
        title={gt`Inbox`}
        onBack={() => navigation.goBack()}
        actions={[
          {
            accessibilityLabel: gt`Today`,
            icon: "sun.max",
            separateBackground: false,
            onPress: () => navigation.navigate("ForkInboxToday"),
          },
        ]}
        search={{
          value: search,
          onChangeText: setSearch,
          placeholder: gt`Search the Inbox`,
          mode: Platform.OS === "android" ? "collapsible" : "inline",
          compactToolbar: false,
        }}
      />
      <ScreenContent>
        <InboxList
          tools
          search={search}
          topInset={0}
          bottomInset={insets.bottom + 16}
          onOpen={openEntry}
          onOpenReport={openReport}
          onShowInChat={showInChat}
          onOpenThread={openThread}
          onHistory={() => navigation.navigate("ForkInboxHistory")}
        />
      </ScreenContent>
    </>
  );
}
