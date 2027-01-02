// fork: inbox. Over the last line of a text that goes on, so that nobody takes it for the end.
import { useId } from "react";
import type { ColorValue } from "react-native";
import { View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

/** Drawn like the fade of a folded message. The classes for a gradient show nothing here. */
export function ForkTextFade(props: {
  readonly testID: string;
  /** What is behind the text. */
  readonly color: ColorValue;
  readonly height: number;
  /** Where the text ends, above the lower edge of what it is in. */
  readonly bottom?: number;
  /** The text goes on above and not below. */
  readonly isTop?: boolean;
}) {
  const id = `fork-text-fade-${useId().replaceAll(":", "")}`;
  return (
    <View
      testID={props.testID}
      pointerEvents="none"
      className="absolute inset-x-0"
      style={{
        height: props.height,
        ...(props.isTop ? { top: 0 } : { bottom: props.bottom ?? 0 }),
      }}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset={0} stopColor={props.color} stopOpacity={props.isTop ? 1 : 0} />
            <Stop offset={1} stopColor={props.color} stopOpacity={props.isTop ? 0 : 1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
