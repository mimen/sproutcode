import {
  createNativeStackScreen,
  type NativeStackNavigationOptions,
} from "@react-navigation/native-stack";

import { InboxRouteScreen } from "./ForkInboxTab";
import { InboxHistoryScreen } from "./InboxHistoryScreen";
import { InboxItemScreen } from "./InboxItemScreen";
import { InboxPastReportsScreen } from "./InboxReportScreen";
import { TodayScreen } from "./TodayScreen";

/**
 * The pages `Stack.tsx` adds, reached from the Inbox's tab, from Chats on Android, or by link. The
 * Inbox stays under a briefing, and the briefing under a linked request.
 */
export const forkInboxRoutes = (options: NativeStackNavigationOptions) => ({
  ForkInboxToday: createNativeStackScreen({ screen: TodayScreen, linking: "bots/today", options }),
  ForkInbox: createNativeStackScreen({
    screen: InboxRouteScreen,
    linking: "bots/questions",
    options,
  }),
  /** A request, an update or a report. */
  ForkInboxItem: createNativeStackScreen({ screen: InboxItemScreen, options }),
  ForkInboxHistory: createNativeStackScreen({ screen: InboxHistoryScreen, options }),
  ForkInboxPastReports: createNativeStackScreen({ screen: InboxPastReportsScreen, options }),
});
