// fork: comma-drafts. Who a draft goes to and through which app, drawn here for every state of the card.
import { draftRecipient } from "@t3tools/client-runtime/state/fork-draft-people";
import type { ForkCommaDraftPlatform } from "@t3tools/contracts/forkCommaDrafts";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { GmailIcon, type Icon, IMessageIcon, SlackIcon } from "../Icons";
import { Face } from "./ForkDraftConversation";
import type { CommaDraftItem } from "./useCommaDraft";

export const COMMA_DRAFT_ICON: Record<ForkCommaDraftPlatform, Icon> = {
  imessage: IMessageIcon,
  gmail: GmailIcon,
  slack: SlackIcon,
};
const APP_NAME = { imessage: "iMessage", gmail: "Gmail", slack: "Slack" } as const;

/**
 * The person as a chip, what the caller says about them, and the app's logo at the end. A channel,
 * group or number has no initials, so there the logo is in the chip. It shows once either way.
 */
export function CommaDraftRecipient(props: {
  readonly item: CommaDraftItem;
  /** Goes to a second line where there is no room, instead of being cut off. */
  readonly wrap?: boolean;
  readonly children?: ReactNode;
}) {
  const { platform, recipientName: name } = props.item;
  const Logo = COMMA_DRAFT_ICON[platform];
  const logo = (
    <span role="img" aria-label={APP_NAME[platform]} className="flex shrink-0">
      <Logo aria-hidden className="size-4" />
    </span>
  );
  const person = draftRecipient(props.item).isPerson;
  return (
    <>
      <span className={cn("flex min-w-0 flex-1 items-center gap-x-2", props.wrap && "flex-wrap")}>
        <span className="inline-flex min-h-7 max-w-full min-w-0 items-center gap-1.5 rounded-lg bg-foreground/5 py-0.5 pr-2.5 pl-1.5 text-sm font-medium dark:bg-white/8">
          {person ? <Face name={name} /> : logo}
          <bdi className="min-w-0 wrap-anywhere">{name}</bdi>
        </span>
        {props.children}
      </span>
      {person ? <span className="flex h-7 shrink-0 items-center">{logo}</span> : null}
    </>
  );
}
