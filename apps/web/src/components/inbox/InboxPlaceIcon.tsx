import {
  type ForkInboxPlace,
  forkInboxPlaceColor,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import {
  BanknoteIcon,
  CalendarDaysIcon,
  CreditCardIcon,
  EyeIcon,
  InboxIcon,
  KeyRoundIcon,
  NewspaperIcon,
  PaletteIcon,
  SendIcon,
  SignpostIcon,
  UsersIcon,
} from "lucide-react";
import type { ComponentType, CSSProperties } from "react";

import { COMMA_DRAFT_ICON } from "../chat/CommaDraftRecipient";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { InstagramIcon } from "./InstagramIcon";

const ICONS: Record<
  ForkInboxPlace,
  ComponentType<{ className?: string; style?: CSSProperties }>
> = {
  inbox: InboxIcon,
  decisions: SignpostIcon,
  payments: CreditCardIcon,
  money: BanknoteIcon,
  access: KeyRoundIcon,
  scheduling: CalendarDaysIcon,
  updates: NewspaperIcon,
  drafts: SendIcon,
  ...COMMA_DRAFT_ICON,
  instagram: InstagramIcon,
  mass: UsersIcon,
  reviews: EyeIcon,
  "pull-requests": PullRequestGlyph.pullRequest,
  content: PaletteIcon,
};

/** A kind's color from the shared table. Inline, since a sidebar row sets the color of its icons. */
export const kindTone = (shades: readonly [string, string] | undefined): CSSProperties =>
  shades ? { color: `light-dark(${shades[0]}, ${shades[1]})` } : {};

export function InboxPlaceIcon(props: {
  place: ForkInboxPlace;
  className?: string;
  /** In the color of its kind, as on its rows. A folder holds several kinds and has none. */
  colored?: boolean;
}) {
  const Icon = ICONS[props.place];
  return (
    <Icon
      aria-hidden
      {...(props.className ? { className: props.className } : {})}
      {...(props.colored ? { style: kindTone(forkInboxPlaceColor(props.place)) } : {})}
    />
  );
}
