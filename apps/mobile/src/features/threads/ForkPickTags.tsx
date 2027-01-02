import type { pickedTags } from "@t3tools/client-runtime/state/fork-answering";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";

/** One row of them, which the card above has to leave free. */
export const PICK_TAGS_HEIGHT = 44;

/** What goes out with the words in the box under it: the answer that is picked. */
export function ForkPickTags(props: {
  readonly tags: ReturnType<typeof pickedTags>;
  readonly disabled: boolean;
  /** Lets go of it. What was typed stays. */
  readonly onClear: (value: string) => void;
}) {
  const gt = useGT();
  if (props.tags.length === 0) return null;
  return (
    <View className="flex-row flex-wrap gap-x-2 px-3">
      {props.tags.map(({ value, label }) => (
        <Pressable
          key={value}
          accessibilityRole="button"
          accessibilityLabel={gt`Clear ${{ answer: label }}`}
          disabled={props.disabled}
          className="min-h-[44px] max-w-full shrink justify-center active:opacity-60"
          onPress={() => props.onClear(value)}
        >
          <View className="flex-row items-center gap-1.5 rounded-lg bg-primary/10 py-1 pl-2.5 pr-2">
            <AppText
              textRole="footnote"
              numberOfLines={1}
              className="shrink font-t3-medium text-adaptive-indigo-600-300"
            >
              {label}
            </AppText>
            <SymbolView
              name="xmark"
              size={10}
              weight="semibold"
              tintColorClassName="accent-adaptive-indigo-600-300"
            />
          </View>
        </Pressable>
      ))}
    </View>
  );
}
