import { View } from "react-native";

import { useControlTheme } from "../../components/ui/useControlTheme";
import { THREAD_LIST_GROUP_RAIL_LIGHT_OPACITY } from "../threads/thread-list-row-appearance";

/** The measures of the line beside a group of threads. */
const ELBOW = 8;
const RADIUS = 4;

/** Where the rows beside it begin. */
export const FORK_RAIL_WIDTH = ELBOW;

/**
 * The guide line of a whole list of equally high rows: one line down, and an elbow into the middle of
 * each. All of it is one see-through layer, so no stroke shows through another. `left` is the middle of
 * the icon it hangs from.
 */
export function ForkRail({ rows, left }: { readonly rows: number; readonly left: number }) {
  const { colorScheme } = useControlTheme();
  const height = 100 / rows;
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      needsOffscreenAlphaCompositing
      style={{
        position: "absolute",
        left,
        top: 0,
        bottom: 0,
        width: ELBOW,
        opacity: colorScheme === "dark" ? 0.2 : THREAD_LIST_GROUP_RAIL_LIGHT_OPACITY.idle,
      }}
    >
      {rows > 1 ? (
        <View
          className="border-foreground"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            // Into the straight part of the last elbow.
            height: `${height * (rows - 1) + height / 4}%`,
            borderLeftWidth: 1,
          }}
        />
      ) : null}
      {Array.from({ length: rows }, (_, row) => (
        <View
          key={row}
          className="border-foreground"
          style={{
            position: "absolute",
            left: 0,
            top: `${height * row}%`,
            width: ELBOW,
            height: `${height / 2}%`,
            borderLeftWidth: 1,
            borderBottomWidth: 1,
            borderBottomLeftRadius: RADIUS,
          }}
        />
      ))}
    </View>
  );
}
