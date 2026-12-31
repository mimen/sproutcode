import { msg } from "gt-i18n";
import type { createStackNavigator } from "nitro-ui-navigation";

import { TaskScreen } from "../features/tasks/TaskScreen.tsx";
import { TasksScreen } from "../features/tasks/TasksScreen.tsx";
import type { MessageResolver } from "../i18n/messages.ts";
import type { DetailRoutes } from "../routes.ts";

/** The Tasks page and one task, for each stack that shows detail screens. */
export function forkTaskScreens(
  DetailStack: ReturnType<typeof createStackNavigator<DetailRoutes>>,
  m: MessageResolver,
) {
  return (
    <>
      <DetailStack.Screen
        name="ForkTasks"
        component={TasksScreen}
        options={{ title: m(msg("Tasks")) }}
      />
      <DetailStack.Screen
        name="ForkTask"
        component={TaskScreen}
        options={{ title: m(msg("Tasks")) }}
      />
    </>
  );
}
