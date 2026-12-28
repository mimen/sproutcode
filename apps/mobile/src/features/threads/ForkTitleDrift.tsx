import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { selectedThreadRowColors } from "./thread-list-row-appearance";

export interface ForkDriftRow {
  readonly thread: EnvironmentThreadShell;
  readonly selected?: boolean;
  readonly selectionMode?: boolean;
  readonly preview?: boolean;
  readonly onRegenerateThreadTitle: (thread: EnvironmentThreadShell) => void;
}

/** The title's own color, a little toward the mark's. A selected row keeps its contrast. */
export const forkTitleTint = (row: Pick<ForkDriftRow, "thread" | "selected">) =>
  forkShowsTitleDrift(row.thread) && row.selected !== true
    ? "text-[color-mix(in_oklab,var(--color-foreground)_60%,var(--color-warning-foreground))]"
    : undefined;

/** fork: title-drift. Says the title no longer fits the work, and writes a new one when pressed. */
export function ForkTitleDrift({ row }: { readonly row: ForkDriftRow }) {
  const gt = useGT();
  if (!forkShowsTitleDrift(row.thread)) return null;
  return (
    <Pressable
      className="-m-2.5 p-2.5"
      accessibilityRole="button"
      accessibilityLabel={gt`Title is out of date. Regenerate title`}
      disabled={row.selectionMode === true || row.preview === true}
      onPress={() => row.onRegenerateThreadTitle(row.thread)}
      onLongPress={() => undefined}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <SymbolView
        name="arrow.clockwise"
        size={12}
        tintColorClassName={
          row.selected ? selectedThreadRowColors.iconTintClassName : "accent-warning-foreground"
        }
        type="monochrome"
        weight="semibold"
      />
    </Pressable>
  );
}

/** A one-line row's title keeps its own width while marked, so the mark can sit right after it. */
export const forkSlimTitle = (row: ForkDriftRow) =>
  forkShowsTitleDrift(row.thread) ? "min-w-0 shrink" : "min-w-0 flex-1";

/** The mark on a one-line row, and the room that keeps what follows at the row's end. */
export function ForkSlimTitleDrift({ row }: { readonly row: ForkDriftRow }) {
  return forkShowsTitleDrift(row.thread) ? (
    <>
      <ForkTitleDrift row={row} />
      <View className="flex-1" />
    </>
  ) : null;
}
