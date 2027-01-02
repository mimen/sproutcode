import type {
  ForkFeedbackInput,
  ForkFeedbackReason,
} from "@t3tools/client-runtime/state/fork-item-feedback";
import { FORK_FEEDBACK_WORDS_MAX, type ForkGivenFeedback } from "@t3tools/contracts/forkFeedback";
import { useGT } from "gt-react-native";
import { Platform } from "react-native";

import type { AppBarMenu, AppBarMenuItem } from "../../components/ui/AppBar.types";
import * as Dialog from "../../components/ui/Dialog";

/** UIKit fills the right of the bar from the screen edge inward. */
export const inBarOrder = (menus: readonly AppBarMenu[]): readonly AppBarMenu[] =>
  Platform.OS === "ios" ? [...menus].reverse() : menus;

/**
 * Fork: more or less like this, in the bar of every item. It is about being sent the item, so it
 * answers nothing. Once given, the thumb is filled and its menu has the way back.
 */
export function useItemThumb(props: {
  /** Undefined where the item takes none, or its server doesn't. */
  readonly reasons: readonly ForkFeedbackReason[] | undefined;
  readonly given: Omit<ForkGivenFeedback, "scope"> | undefined;
  readonly disabled: boolean;
  readonly onGive: (given: ForkFeedbackInput | null) => void;
}): { readonly menus: readonly AppBarMenu[]; readonly version: string } {
  const gt = useGT();
  const { reasons, given, disabled, onGive } = props;
  if (!reasons) return { menus: [], version: "" };
  const less = given?.rating === "less";
  const reasonItems: AppBarMenuItem[] = [
    ...reasons.map(({ value, label, scope }) => ({
      id: `less:${value}`,
      title: label,
      disabled,
      selected: given?.reason === value,
      onPress: () =>
        onGive({
          rating: "less",
          reason: value,
          ...(scope ? { scope } : {}),
          ...(given?.words ? { words: given.words } : {}),
        }),
    })),
    {
      id: "less:words",
      title: gt`In your own words…`,
      icon: "text.bubble",
      disabled,
      ...(given?.words ? { subtitle: given.words } : {}),
      onPress: () =>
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
        }),
    },
  ];
  const items: AppBarMenuItem[] = given
    ? [
        ...(less
          ? [{ id: "reasons", title: gt`Less like this`, inline: true, items: reasonItems }]
          : []),
        {
          id: "undo",
          title: less ? gt`Undo` : gt`Undo “More like this”`,
          icon: "arrow.uturn.backward",
          disabled,
          onPress: () => onGive(null),
        },
      ]
    : [
        {
          id: "more",
          title: gt`More like this`,
          icon: "hand.thumbsup",
          disabled,
          onPress: () => onGive({ rating: "more" }),
        },
        {
          id: "less",
          title: gt`Less like this`,
          icon: "hand.thumbsdown",
          items: [
            {
              id: "less:plain",
              title: gt`Just less like this`,
              disabled,
              onPress: () => onGive({ rating: "less" }),
            },
            ...reasonItems,
          ],
        },
      ];
  return {
    menus: [
      {
        title: given
          ? less
            ? gt`Less like this`
            : gt`More like this`
          : gt`More or less like this`,
        icon: given ? (less ? "hand.thumbsdown.fill" : "hand.thumbsup.fill") : "hand.thumbsup",
        separateBackground: false,
        items,
      },
    ],
    // The bar keeps the menu it was given, and what was said changes under it.
    version: JSON.stringify([given, disabled, reasons.map(({ value }) => value)]),
  };
}
