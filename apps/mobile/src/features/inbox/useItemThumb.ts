import type {
  ForkFeedbackInput,
  ForkFeedbackReason,
} from "@t3tools/client-runtime/state/fork-item-feedback";
import { FORK_FEEDBACK_WORDS_MAX, type ForkGivenFeedback } from "@t3tools/contracts/forkFeedback";
import { useGT, useMessages } from "gt-react-native";
import { Platform } from "react-native";

import type { AppBarMenu } from "../../components/ui/AppBar.types";
import * as Dialog from "../../components/ui/Dialog";
import { itemThumbMenu } from "./itemThumbMenu";

/** UIKit fills the right of the bar from the screen edge inward. */
export const inBarOrder = (menus: readonly AppBarMenu[]): readonly AppBarMenu[] =>
  Platform.OS === "ios" ? [...menus].reverse() : menus;

/**
 * Fork: more or less like this, in the bar of every item. It is about being sent the item, so it
 * answers nothing.
 */
export function useItemThumb(props: {
  /** Undefined where the item takes none, or its server doesn't. */
  readonly reasons: readonly ForkFeedbackReason[] | undefined;
  readonly given: Omit<ForkGivenFeedback, "scope"> | undefined;
  readonly disabled: boolean;
  readonly onGive: (given: ForkFeedbackInput | null) => void;
}): { readonly menus: readonly AppBarMenu[]; readonly version: string } {
  const gt = useGT();
  const m = useMessages();
  const { reasons, given, disabled, onGive } = props;
  if (!reasons) return { menus: [], version: "" };
  const onWords = () =>
    void Dialog.prompt({
      title: gt`Less like this`,
      placeholder: gt`In your own words`,
      initialValue: given?.words ?? "",
      confirmText: gt({ context: "verb, confirm button" })`Save`,
      onConfirm: (typed) => {
        const words = typed.trim().slice(0, FORK_FEEDBACK_WORDS_MAX);
        onGive({
          rating: "less",
          ...(given?.reason ? { reason: given.reason } : {}),
          ...(words ? { words } : {}),
        });
      },
    });
  return {
    menus: [itemThumbMenu({ reasons, given, disabled, onGive, onWords, m })],
    // The bar keeps the menu it was given, and what was said changes under it.
    version: JSON.stringify([given, disabled, reasons.map(({ value }) => value)]),
  };
}
