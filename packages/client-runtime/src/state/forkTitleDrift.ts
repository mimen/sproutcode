import { type M, msg } from "gt-i18n";

import { forkBotWaitingLine } from "./forkBotsSection.ts";
import type { EnvironmentThreadShell } from "./shell.ts";

/** Whether a row marks its title as out of date. Regenerating it takes the mark away at once. */
export const forkShowsTitleDrift = (
  thread: Pick<EnvironmentThreadShell, "titleDrifted" | "titleRegeneration">,
) => thread.titleDrifted === true && thread.titleRegeneration == null;

/** The line an open thread's phone header shows in place of its project, or null. */
export const forkHeaderLine = (
  thread: Parameters<typeof forkBotWaitingLine>[0] & Parameters<typeof forkShowsTitleDrift>[0],
  resolve: M,
): string | null =>
  forkBotWaitingLine(thread, resolve) ??
  (forkShowsTitleDrift(thread) ? resolve(msg("Title is out of date")) : null);
