import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import { msg } from "gt-i18n";

import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import * as Actions from "./threadListActions.ts";

// Room for a thumb without moving what is beside it.
const TOUCH_LAYOUT = { padding: 10, margin: -10 } as const;

/** fork: title-drift. Says the title no longer fits the work, and writes a new one when pressed. */
export function ForkTitleDrift(props: {
  readonly thread: EnvironmentThreadShell;
  readonly color: string;
  readonly disabled: boolean;
}) {
  const m = useMessages();
  const { thread } = props;
  if (!forkShowsTitleDrift(thread)) return null;
  return (
    <Pressable
      accessibilityTitle={m(msg("Title is out of date. Regenerate title"))}
      disabled={props.disabled}
      onPress={() => void Actions.regenerateThreadTitle(thread)}
      layout={TOUCH_LAYOUT}
    >
      <Icon name="arrow.clockwise" size={12} color={props.color} />
    </Pressable>
  );
}
