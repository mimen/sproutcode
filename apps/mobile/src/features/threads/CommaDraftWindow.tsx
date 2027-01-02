// fork: comma-drafts. The small parts a draft and its conversation are drawn with.
import { personFace } from "@t3tools/client-runtime/state/fork-draft-people";
import { View } from "react-native";

import { PierreEntryIcon } from "../../components/PierreEntryIcon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

/** A field without a box of its own, since the window is the box. */
export const DRAFT_FIELD = "min-h-0 rounded-none border-0 bg-transparent px-0 leading-6";

const TONES = [
  ["bg-adaptive-violet-500-a12-a16", "text-adaptive-violet-700-300"],
  ["bg-adaptive-amber-500-a12-a16", "text-adaptive-amber-700-300"],
  ["bg-adaptive-emerald-500-a12-a16", "text-adaptive-emerald-600-400"],
  ["bg-adaptive-rose-500-a12-a16", "text-adaptive-rose-700-300"],
] as const;

export function Face({ name }: { readonly name: string }) {
  const { initials, tone } = personFace(name, TONES.length);
  const [back, ink] = TONES[tone]!;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn("size-[22px] items-center justify-center rounded-full", back)}
    >
      <AppText
        allowFontScaling={false}
        className={cn("font-t3-medium uppercase", ink)}
        style={{ fontSize: 10, lineHeight: 13 }}
      >
        {initials}
      </AppText>
    </View>
  );
}

/** The files a message carries, by name. */
export function DraftFiles({ names }: { readonly names: readonly string[] }) {
  if (names.length === 0) return null;
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {[...new Set(names)].map((name) => (
        <View
          key={name}
          className="min-h-8 max-w-full flex-row items-center gap-1.5 rounded-lg border border-border px-2 py-1"
        >
          <PierreEntryIcon path={name} kind="file" size={14} />
          <AppText className="shrink text-sm leading-5 text-foreground">{name}</AppText>
        </View>
      ))}
    </View>
  );
}

/** What the last send, Comma or the conversation did to the draft since it was written. */
export function DraftNotice(props: { readonly urgent?: boolean; readonly children: string }) {
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      {...(props.urgent ? { accessibilityRole: "alert" as const } : {})}
      className="flex-row items-start gap-2 px-4 pb-3"
    >
      <View className="h-5 justify-center">
        <SymbolView
          name={props.urgent ? "exclamationmark.circle" : "info.circle"}
          size={16}
          tintColorClassName={props.urgent ? "accent-danger-foreground" : "accent-foreground-muted"}
        />
      </View>
      <AppText
        className={cn(
          "min-w-0 flex-1 text-sm leading-5",
          props.urgent ? "font-t3-medium text-danger-foreground" : "text-foreground-muted",
        )}
      >
        {props.children}
      </AppText>
    </View>
  );
}
