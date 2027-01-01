// fork: agent-messages
import { useGT } from "gt-react-native";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Pressable, useWindowDimensions, View, type ViewInstance } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { resolveNativeMarkdownTypography } from "../../lib/appearancePreferences";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

/** What an agent wrote, cut to some lines, with the rest one tap away when there is much more. */
export function ForkFoldedText(props: {
  readonly lines: number;
  readonly open: boolean;
  readonly onToggle: () => void;
  /** Whether the text, whose last line fades out, stands on the tint of a sent message. */
  readonly tinted: boolean;
  readonly children: ReactNode;
  /** Beside Show more. */
  readonly trailing?: ReactNode;
}) {
  const gt = useGT();
  const { fontScale } = useWindowDimensions();
  const { appearance } = useAppearancePreferences();
  const line = resolveNativeMarkdownTypography(appearance.baseFontSize).lineHeight * fontScale;
  const height = Math.round(props.lines * line);
  const content = useRef<ViewInstance>(null);
  const [full, setFull] = useState<number | null>(null);
  // Folding away a line or two would cost more than it saves.
  const tall = full !== null && full > height + line * 2;
  const folded = tall && !props.open;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the fold depends on the drawn height, read before paint so the row doesn't change size after it
  useLayoutEffect(() => {
    const drawn = content.current?.getBoundingClientRect().height;
    if (drawn) setFull(drawn);
  }, []);
  return (
    <View>
      {/* Scroll, not hidden: it clips the box without squeezing the text inside it. */}
      <View style={folded || full === null ? { maxHeight: height, overflow: "scroll" } : undefined}>
        <View
          ref={content}
          onLayout={({ nativeEvent }) => {
            if (nativeEvent.layout.height > 0) setFull(nativeEvent.layout.height);
          }}
        >
          {props.children}
        </View>
        {folded ? (
          <View
            pointerEvents="none"
            className={cn(
              "absolute inset-x-0 bottom-0 h-7 bg-linear-to-b",
              props.tinted ? "from-subtle/0 to-subtle" : "from-screen/0 to-screen",
            )}
          />
        ) : null}
      </View>
      {tall || props.trailing ? (
        <View className="min-h-9 flex-row items-center justify-between">
          {tall ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: props.open }}
              hitSlop={{ top: 4, bottom: 6, left: 8, right: 24 }}
              className="min-h-9 justify-center active:opacity-60"
              onPress={props.onToggle}
            >
              <AppText textRole="footnote" className="font-t3-medium text-foreground-muted">
                {props.open ? gt`Show less` : gt`Show more`}
              </AppText>
            </Pressable>
          ) : (
            <View />
          )}
          {props.trailing}
        </View>
      ) : null}
    </View>
  );
}
