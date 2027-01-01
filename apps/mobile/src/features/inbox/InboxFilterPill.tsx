import { GlassView } from "expo-glass-effect";
import type { ReactNode } from "react";
import { View } from "react-native";
import { withUniwind } from "uniwind";

import { useControlTheme } from "../../components/ui/useControlTheme";
import { cn } from "../../lib/cn";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../native/native-glass";

const PILL = "min-h-8 flex-row items-center gap-1.5 rounded-full px-3";
const Glass = withUniwind(GlassView, { style: { fromClassName: "className" } });

export function InboxFilterPill(props: {
  readonly selected?: boolean;
  readonly children: ReactNode;
}) {
  const { colorScheme } = useControlTheme();
  if (props.selected || !NATIVE_LIQUID_GLASS_SUPPORTED)
    return (
      <View className={cn(PILL, props.selected ? "bg-foreground/10" : "bg-subtle")}>
        {props.children}
      </View>
    );
  return (
    <Glass isInteractive colorScheme={colorScheme} className={PILL}>
      {props.children}
    </Glass>
  );
}
