import type {
  ForkFeedbackInput,
  ForkFeedbackReason,
} from "@t3tools/client-runtime/state/fork-item-feedback";
import type { ForkGivenFeedback } from "@t3tools/contracts/forkFeedback";
import { msg, type useMessages } from "gt-react-native";

import type { AppBarMenu, AppBarMenuItem } from "../../components/ui/AppBar.types";

/** Fork: the thumb's menu. Once given, the thumb is filled and the menu has the way back. */
export function itemThumbMenu(input: {
  readonly reasons: readonly ForkFeedbackReason[];
  readonly given: Omit<ForkGivenFeedback, "scope"> | undefined;
  readonly disabled: boolean;
  readonly onGive: (given: ForkFeedbackInput | null) => void;
  /** Asks for the user's own words. */
  readonly onWords: () => void;
  readonly m: ReturnType<typeof useMessages>;
}): AppBarMenu {
  const { reasons, given, disabled, onGive, m } = input;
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
      title: m(msg("In your own words…")),
      icon: "text.bubble",
      disabled,
      ...(given?.words ? { subtitle: given.words } : {}),
      onPress: input.onWords,
    },
  ];
  const shared = { separateBackground: false };
  if (given) {
    const less = given.rating === "less";
    return {
      ...shared,
      title: less ? m(msg("Less like this")) : m(msg("More like this")),
      icon: less ? "hand.thumbsdown.fill" : "hand.thumbsup.fill",
      items: [
        // The menu's own title says what was given.
        ...(less ? [{ id: "reasons", inline: true, items: reasonItems }] : []),
        {
          id: "undo",
          title: m(msg("Undo")),
          icon: "arrow.uturn.backward",
          disabled,
          onPress: () => onGive(null),
        },
      ],
    };
  }
  return {
    ...shared,
    title: m(msg("More or less like this")),
    icon: "hand.thumbsup",
    items: [
      {
        id: "more",
        title: m(msg("More like this")),
        icon: "hand.thumbsup",
        disabled,
        onPress: () => onGive({ rating: "more" }),
      },
      {
        id: "less",
        title: m(msg("Less like this")),
        icon: "hand.thumbsdown",
        items: [
          {
            id: "less:plain",
            title: m(msg("Just less like this")),
            disabled,
            onPress: () => onGive({ rating: "less" }),
          },
          ...reasonItems,
        ],
      },
    ],
  };
}
