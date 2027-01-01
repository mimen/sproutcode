import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import * as Cause from "effect/Cause";
import { msg } from "gt-i18n";

import type { MessageResolver } from "../../i18n/messages.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { threadEnvironment } from "../../state/threads.ts";
import { alert } from "../../ui/uikit.ts";

export const FORK_REGENERATE_TITLE = "forkRegenerateTitle";
export const FORK_TOGGLE_DEPRIORITIZED = "forkToggleBotDeprioritized";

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
    alert(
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
export const forkTitleMenu = (thread: EnvironmentThreadShell, m: MessageResolver) => [
  ...(forkShowsTitleDrift(thread)
    ? [{ id: FORK_REGENERATE_TITLE, title: m(msg("Regenerate title")) }]
    : []),
  ...(thread.botId
    ? [
        {
          id: FORK_TOGGLE_DEPRIORITIZED,
          title: thread.botDeprioritized
            ? m(msg("Restore bot priority"))
            : m(msg("Deprioritize bot")),
        },
      ]
    : []),
];
