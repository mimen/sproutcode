import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import { flattenThemeColor, themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import { msg } from "gt-i18n";
import { View } from "nitro-ui-renderer";
import type { ReactNode } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import type { Theme } from "../../ui/theme.ts";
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

const TITLE_LAYOUT = { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 } as const;
const SPACER_LAYOUT = { flex: 1 } as const;
const SLIM_TITLE_LAYOUT = { flexShrink: 1 } as const;

/** The title's own color, a little toward the mark's. A selected row keeps its contrast. */
export const forkTitleColor = (
  thread: EnvironmentThreadShell,
  color: string,
  theme: Theme,
  selected: string | null,
) =>
  forkShowsTitleDrift(thread) && selected === null
    ? flattenThemeColor(themeColorWithAlpha(theme.warningForeground, 0.4), color)
    : color;

export const forkTitleMark = (
  thread: EnvironmentThreadShell,
  color: string,
  context: { readonly selectionMode?: boolean },
) =>
  forkShowsTitleDrift(thread) ? (
    <ForkTitleDrift thread={thread} color={color} disabled={context.selectionMode === true} />
  ) : undefined;

/** A card's title with the mark right after it. */
export const ForkDriftedTitle = (props: {
  readonly mark: ReactNode;
  readonly children: ReactNode;
}) => (
  <View layout={TITLE_LAYOUT}>
    {props.children}
    {props.mark}
  </View>
);

/** A one-line row's title keeps its own width while marked, so the mark can sit right after it. */
export const forkSlimTitleLayout = <Layout,>(thread: EnvironmentThreadShell, layout: Layout) =>
  forkShowsTitleDrift(thread) ? SLIM_TITLE_LAYOUT : layout;

/** The mark on a one-line row, and the room that keeps what follows at the row's end. */
export const ForkSlimTitleDrift = (props: Parameters<typeof ForkTitleDrift>[0]) =>
  forkShowsTitleDrift(props.thread) ? (
    <>
      <ForkTitleDrift {...props} />
      <View layout={SPACER_LAYOUT} />
    </>
  ) : null;
