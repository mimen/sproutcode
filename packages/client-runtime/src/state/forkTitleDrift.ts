import { type M, msg } from "gt-i18n";

import type { EnvironmentThreadShell } from "./shell.ts";

/** Whether a row marks its title as out of date. Regenerating it takes the mark away at once. */
export const forkShowsTitleDrift = (
  thread: Pick<EnvironmentThreadShell, "titleDrifted" | "titleRegeneration">,
) => thread.titleDrifted === true && thread.titleRegeneration == null;

/** The line an open thread's phone header shows in place of its project. */
export const forkTitleDriftLine = (
  thread: Parameters<typeof forkShowsTitleDrift>[0],
  resolve: M,
): string | null => (forkShowsTitleDrift(thread) ? resolve(msg("Title is out of date")) : null);
