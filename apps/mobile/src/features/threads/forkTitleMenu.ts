import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import * as Cause from "effect/Cause";
import { msg } from "gt-react-native";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import * as Dialog from "../../components/ui/Dialog";
import type { MessageResolver } from "../../i18n/messages";
import { appAtomRegistry } from "../../state/atom-registry";
import { threadEnvironment } from "../../state/threads";

/** Toggles a bot thread's deprioritized state with a native alert on failure. */
export async function toggleForkBotDeprioritized(
  thread: EnvironmentThreadShell,
  m: MessageResolver,
): Promise<boolean> {
  if (!thread.botId) return false;
  const deprioritized = !thread.botDeprioritized;
  const result = await runAtomCommand(
    appAtomRegistry,
    threadEnvironment.setBotDeprioritized,
    {
      environmentId: thread.environmentId,
      input: { threadId: thread.id, deprioritized },
    },
    { reportFailure: false },
  );
  if (result._tag === "Failure") {
    const error = Cause.squash(result.cause);
    Dialog.alert(
      deprioritized
        ? m(msg("Could not deprioritize bot"))
        : m(msg("Could not restore bot priority")),
      error instanceof Error
        ? (errorDisplayMessage(error, m) ?? error.message)
        : m(msg("An error occurred.")),
    );
    return false;
  }
  return true;
}

/** fork: title-drift & bots. Fork-owned entries for an open thread's title menu. */
export const forkTitleMenu = (
  thread: EnvironmentThreadShell,
  regenerate: (thread: EnvironmentThreadShell) => unknown,
  m: MessageResolver,
): AppBarMenuItem[] => [
  ...(forkShowsTitleDrift(thread)
    ? [
        {
          id: "regenerate-title",
          title: m(msg("Regenerate title")),
          icon: "arrow.clockwise",
          onPress: () => void regenerate(thread),
        },
      ]
    : []),
  ...(thread.botId
    ? [
        {
          id: thread.botDeprioritized ? "reprioritize-bot" : "deprioritize-bot",
          title: thread.botDeprioritized
            ? m(msg("Restore bot priority"))
            : m(msg("Deprioritize bot")),
          icon: thread.botDeprioritized ? "bell" : "bell.slash",
          onPress: () => void toggleForkBotDeprioritized(thread, m),
        },
      ]
    : []),
];
