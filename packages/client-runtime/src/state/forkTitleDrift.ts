import type { EnvironmentThreadShell } from "./shell.ts";

/** Whether a row marks its title as out of date. Regenerating it takes the mark away at once. */
export const forkShowsTitleDrift = (
  thread: Pick<EnvironmentThreadShell, "titleDrifted" | "titleRegeneration">,
) => thread.titleDrifted === true && thread.titleRegeneration == null;
