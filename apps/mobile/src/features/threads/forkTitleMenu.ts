import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { msg } from "gt-react-native";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import type { MessageResolver } from "../../i18n/messages";

/** fork: title-drift. An open thread's title menu starts with a new title when its own is out of date. */
export const forkTitleMenu = (
  thread: EnvironmentThreadShell,
  regenerate: (thread: EnvironmentThreadShell) => unknown,
  m: MessageResolver,
): AppBarMenuItem[] =>
  forkShowsTitleDrift(thread)
    ? [
        {
          id: "regenerate-title",
          title: m(msg("Regenerate title")),
          icon: "arrow.clockwise",
          onPress: () => void regenerate(thread),
        },
      ]
    : [];
