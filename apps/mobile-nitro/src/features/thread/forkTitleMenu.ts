import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { msg } from "gt-i18n";

import type { MessageResolver } from "../../i18n/messages.ts";

export const FORK_REGENERATE_TITLE = "forkRegenerateTitle";

/** fork: title-drift. An open thread's title menu starts with a new title when its own is out of date. */
export const forkTitleMenu = (thread: EnvironmentThreadShell, m: MessageResolver) =>
  forkShowsTitleDrift(thread)
    ? [{ id: FORK_REGENERATE_TITLE, title: m(msg("Regenerate title")) }]
    : [];
