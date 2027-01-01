import type { ForkBot } from "@t3tools/contracts/forkBots";
import { use } from "react";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { HeaderItemsWidthContext } from "../../native/header-items-width";
import { useNativeColumnLayoutMetrics } from "../../native/native-layout-metrics";
import { ForkBotIcon } from "../threads/forkBotIcon";

/** Whose item it is, and the one date that matters about it. */
export interface InboxPageSource {
  readonly name: string;
  readonly bot: Pick<ForkBot, "icon" | "color"> | null;
  readonly when?: string | undefined;
  readonly tone?: "late" | "soon" | "far" | undefined;
  /** Opens its thread. */
  readonly onPress: () => void;
}

/** Text in a bar grows with the phone's setting, but the bar does not. */
const MAX_SCALE = 1.3;
/** What Android's bar keeps for its own buttons. */
const ANDROID_ITEMS = 176;

/** UIKit's own room around a title, and around each button past the first. Neither is counted. */
const TITLE_GAPS = 24;
const BUTTON_GAP = 16;
const ONE_BUTTON = 120;
const BUTTON = 44;

export function usePageColumnWidth() {
  const window = useWindowDimensions().width;
  return useNativeColumnLayoutMetrics()?.width ?? window;
}

/** The title of an Inbox page: its bot, which leads to the thread, and the time at the far end. */
export function InboxPageHeader(props: {
  readonly source: InboxPageSource;
  readonly columnWidth: number;
}) {
  const { name, bot, when, tone = "far", onPress } = props.source;
  const items = use(HeaderItemsWidthContext) ?? ANDROID_ITEMS;
  const gaps =
    Platform.OS === "ios"
      ? TITLE_GAPS + Math.max(0, (items - ONE_BUTTON) / BUTTON) * BUTTON_GAP
      : 0;
  return (
    <View
      className="flex-row items-center justify-between gap-3 overflow-hidden"
      style={{ width: Math.max(0, props.columnWidth - items - gaps), minHeight: 44 }}
    >
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={name}
        className={cn(
          "min-h-[44px] min-w-0 shrink flex-row items-center gap-1.5 active:opacity-60",
          Platform.OS === "ios" && "pl-1",
        )}
        onPress={onPress}
      >
        <ForkBotIcon bot={bot ? { icon: bot.icon } : null} size={17} />
        <AppText
          textRole="body"
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_SCALE}
          className="shrink"
        >
          {name}
        </AppText>
        <SymbolView
          name="arrow.up.right"
          size={10}
          weight="medium"
          tintColorClassName="accent-foreground-muted"
        />
      </Pressable>
      {when ? (
        <AppText
          textRole="footnote"
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_SCALE}
          className={cn(
            "shrink-0 pr-1 tabular-nums",
            tone === "late"
              ? "text-danger-foreground"
              : tone === "soon"
                ? "text-warning-foreground"
                : "text-foreground-muted",
          )}
        >
          {when}
        </AppText>
      ) : null}
    </View>
  );
}
