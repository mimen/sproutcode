import { ForkTaskScreen } from "./ForkTaskScreen";
import { ForkTasksScreen } from "./ForkTasksScreen";

/** The pages `Stack.tsx` adds, reached from Chats, the command palette or a link. */
export const forkTaskScreens = {
  list: { screen: ForkTasksScreen, linking: "tasks" },
  task: { screen: ForkTaskScreen, linking: "tasks/:environmentId/:taskId" },
} as const;
