import type { ForkInboxPlace } from "@t3tools/client-runtime/state/fork-inbox-folders";
import {
  BanknoteIcon,
  CalendarDaysIcon,
  CreditCardIcon,
  EyeIcon,
  InboxIcon,
  InstagramIcon,
  KeyRoundIcon,
  NewspaperIcon,
  PaletteIcon,
  SendIcon,
  SignpostIcon,
  UsersIcon,
} from "lucide-react";
import type { ComponentType } from "react";

import { COMMA_DRAFT_ICON } from "../chat/CommaDraftRecipient";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";

const ICONS: Record<ForkInboxPlace, ComponentType<{ className?: string }>> = {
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

export function InboxPlaceIcon(props: { place: ForkInboxPlace; className?: string }) {
  const Icon = ICONS[props.place];
  return <Icon aria-hidden {...(props.className ? { className: props.className } : {})} />;
}
