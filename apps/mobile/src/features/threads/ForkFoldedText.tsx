// fork: agent-messages
import { useGT } from "gt-react-native";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Pressable, useWindowDimensions, View, type ViewInstance } from "react-native";
import { withUniwind } from "uniwind";

import { AppText } from "../../components/ui/AppText";
import { resolveNativeMarkdownTypography } from "../../lib/appearancePreferences";
import { themeColorWithAlpha } from "../../lib/mobileTheme";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

/** Set as a style, since the gradient classes draw nothing here on iOS. */
const Fade = withUniwind(
  function FadeView({ color }: { color?: string }) {
    if (!color) return null;
    return (
      <View
        pointerEvents="none"
        className="absolute inset-x-0 bottom-0 h-7"
        style={{
          experimental_backgroundImage: `linear-gradient(to bottom, ${themeColorWithAlpha(color, 0)}, ${color})`,
        }}
      />
    );
  },
  { color: { fromClassName: "colorClassName", styleProperty: "accentColor" } },
);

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
  const controls = tall || props.trailing;
  return (
    // The controls bring their own space below the text.
    <View className={controls ? undefined : "pb-1.5"}>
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
        {folded ? <Fade colorClassName={props.tinted ? "accent-subtle" : "accent-screen"} /> : null}
      </View>
      {controls ? (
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
