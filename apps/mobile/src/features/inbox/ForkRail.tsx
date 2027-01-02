import { useState } from "react";
import { View } from "react-native";
import { Path, Svg } from "react-native-svg";

import { useControlTheme } from "../../components/ui/useControlTheme";
import { THREAD_LIST_GROUP_RAIL_LIGHT_OPACITY } from "../threads/thread-list-row-appearance";

/** The measures of the line beside a group of threads. */
const ELBOW = 8;
const RADIUS = 4;

/** Where the rows beside it begin. */
export const FORK_RAIL_WIDTH = ELBOW;

/**
 * The guide line of a whole list of equally high rows, with a curve into the middle of each. It is one
 * path: iOS draws a half open sheet a little smaller, and there two views on the same points come out
 * a fraction of a pixel apart. `left` is the middle of the icon it hangs from.
 */
export function ForkRail({ rows, left }: { readonly rows: number; readonly left: number }) {
  const { colorScheme, colors } = useControlTheme();
  const [height, setHeight] = useState(0);
  // Half a point above the middle, where a border at the bottom of the row's upper half would be.
  const bends = Array.from(
    { length: rows },
    (_, row) => ((row + 0.5) * height) / rows - 0.5 - RADIUS,
  );
  const curve = `a${RADIUS} ${RADIUS} 0 0 0 ${RADIUS} ${RADIUS}H${ELBOW}`;
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ position: "absolute", left, top: 0, bottom: 0, width: ELBOW }}
      onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
    >
      {height > 0 ? (
        <Svg width={ELBOW} height={height}>
          <Path
            d={`M.5 0V${bends.at(-1)}${bends.map((bend) => `M.5 ${bend}${curve}`).join("")}`}
            fill="none"
            stroke={colors["--color-foreground"]}
            strokeOpacity={colorScheme === "dark" ? 0.2 : THREAD_LIST_GROUP_RAIL_LIGHT_OPACITY.idle}
          />
        </Svg>
      ) : null}
    </View>
  );
}
