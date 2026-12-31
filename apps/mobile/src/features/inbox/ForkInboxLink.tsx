import { useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useForkInboxCount } from "../../state/fork-inbox-list";
import { useForkTaskCount } from "../../state/fork-tasks";
import { FORK_TABS_ELSEWHERE } from "../layout/workspace/forkInboxTabPlatform";
import { useWorkspaceTabsSelector } from "../layout/workspace/WorkspaceTabsContext";

/**
 * fork: inbox. The ways in from Chats. Tasks has no tab anywhere, so its row is always there. The
 * others are where the Inbox has no tab, as bots are found there too.
 */
export function ForkInboxLink() {
  const elsewhere = FORK_TABS_ELSEWHERE.includes("inbox");
  // The Bots tab draws the same list.
  const botsTab = useWorkspaceTabsSelector((state) => state.selectedTab === "bots") === true;
  return (
    <>
      {elsewhere ? <TodayLink /> : null}
      {botsTab ? null : <TasksLink />}
      {elsewhere ? <InboxLink /> : null}
    </>
  );
}

export function TodayLink() {
  const gt = useGT();
  return <PageLink route="ForkInboxToday" label={gt`Today`} icon="sun.max" />;
}

function TasksLink() {
  const gt = useGT();
  return (
    <PageLink
      route="ForkTasks"
      label={gt`Tasks`}
      icon="checkmark.square"
      count={useForkTaskCount()}
      quiet
    />
  );
}

function InboxLink() {
  const gt = useGT();
  return <PageLink route="ForkInbox" label={gt`Inbox`} icon="tray" count={useForkInboxCount()} />;
}

function PageLink({
  label,
  route,
  icon,
  count = 0,
  quiet = false,
}: {
  readonly label: string;
  readonly route: "ForkInbox" | "ForkInboxToday" | "ForkTasks";
  readonly icon: "sun.max" | "tray" | "checkmark.square";
  readonly count?: number;
  /** A plain number, for what does not hold anyone up. */
  readonly quiet?: boolean;
}) {
  const navigation = useNavigation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${label}, ${count}` : label}
      className="min-h-[44px] flex-row items-center gap-3 px-5 active:opacity-60"
      onPress={() => navigation.navigate(route)}
    >
      <SymbolView name={icon} size={20} tintColorClassName="accent-icon" />
      <AppText textRole="body" className="flex-1 font-t3-medium">
        {label}
      </AppText>
      {count > 0 && quiet ? (
        <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
          {String(count)}
        </AppText>
      ) : count > 0 ? (
        <View
          className="h-5 min-w-5 items-center justify-center rounded-full px-1.5"
          style={{ backgroundColor: "#4f39f6" }}
        >
          <AppText textRole="caption" className="font-t3-medium tabular-nums text-white">
            {String(count)}
          </AppText>
        </View>
      ) : null}
      <SymbolView
        name="chevron.right"
        size={14}
        weight="semibold"
        tintColorClassName="accent-icon-muted"
      />
    </Pressable>
  );
}
