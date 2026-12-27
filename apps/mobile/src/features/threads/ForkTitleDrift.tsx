import { useGT } from "gt-react-native";
import { Pressable } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";

/** fork: title-drift. Says the title no longer fits the work, and writes a new one when pressed. */
export function ForkTitleDrift(props: {
  readonly iconTintClassName: string;
  readonly disabled: boolean;
  readonly onRegenerate: () => void;
}) {
  const gt = useGT();
  return (
    <Pressable
      className="-m-2.5 p-2.5"
      accessibilityRole="button"
      accessibilityLabel={gt`Title is out of date. Regenerate title`}
      disabled={props.disabled}
      onPress={props.onRegenerate}
      onLongPress={() => undefined}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <SymbolView
        name="arrow.clockwise"
        size={12}
        tintColorClassName={props.iconTintClassName}
        type="monochrome"
        weight="semibold"
      />
    </Pressable>
  );
}
