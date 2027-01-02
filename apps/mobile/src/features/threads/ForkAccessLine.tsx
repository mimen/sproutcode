// fork: access-card. An open password, code or sign-in where its agent asked for it: one line, which
// opens it on the composer.
import { accessIcon } from "@t3tools/client-runtime/fork-access-card";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import type { ForkQuestions, ForkRequestItem } from "../../state/use-fork-questions";
import { AccessLogo } from "./ForkAccessFrame";

export function ForkAccessLine(props: {
  readonly open: ForkRequestItem;
  readonly questions: ForkQuestions;
}) {
  const { open, questions } = props;
  const gt = useGT();
  const isOnComposer = questions.current?.key === open.key && !questions.isShelved;
  const title = open.entry.title;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected: isOnComposer }}
      className="mb-3 min-h-[44px] flex-row items-center gap-2.5 rounded-xl border border-border px-3 py-2 active:opacity-60"
      onPress={() => questions.onOpen(open)}
    >
      {open.secret ? <AccessLogo icon={accessIcon(open.secret)} size={16} /> : null}
      <AppText numberOfLines={1} className="min-w-0 flex-1 font-t3-medium">
        {title}
      </AppText>
      {isOnComposer ? null : (
        <View className="flex-row items-center gap-1">
          <AppText textRole="footnote" className="text-primary-text">{gt`Open`}</AppText>
          <SymbolView name="chevron.right" size={12} tintColorClassName="accent-foreground-muted" />
        </View>
      )}
    </Pressable>
  );
}
