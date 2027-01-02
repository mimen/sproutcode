// fork: comma-drafts. Who a draft goes to and through which app, drawn here for every state of the card.
import type { ForkCommaDraftPlatform } from "@t3tools/contracts/forkCommaDrafts";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { GmailIcon, type Icon, IMessageIcon, SlackIcon } from "../Icons";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { CommaDraftItem } from "./useCommaDraft";

export const COMMA_DRAFT_ICON: Record<ForkCommaDraftPlatform, Icon> = {
  imessage: IMessageIcon,
  gmail: GmailIcon,
  slack: SlackIcon,
};
const APP_NAME = { imessage: "iMessage", gmail: "Gmail", slack: "Slack" } as const;

/** The same destination heads the conversation and its line in the chat. */
export function CommaDraftRecipient({
  item,
  wrap,
  showAddress,
  children,
}: {
  readonly item: CommaDraftItem;
  readonly wrap?: boolean;
  readonly showAddress?: boolean;
  readonly children?: ReactNode;
}) {
  const { platform, recipientName, recipientAddress } = item;
  const name = recipientName.trim() || recipientAddress;
  const Logo = COMMA_DRAFT_ICON[platform];
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 text-start text-sm">
      <span role="img" aria-label={APP_NAME[platform]} className="flex shrink-0">
        <Logo aria-hidden className="size-4" />
      </span>
      <Tooltip>
        <TooltipTrigger
          render={<bdi />}
          className={cn(
            "min-w-0 font-medium tabular-nums",
            wrap ? "wrap-anywhere" : "max-w-[70%] truncate",
          )}
        >
          {name}
          {showAddress && recipientAddress && recipientAddress !== name && (
            <bdi className="ms-2 font-normal text-muted-foreground">{recipientAddress}</bdi>
          )}
        </TooltipTrigger>
        <TooltipPopup>
          {item.forkTitle && <div>{item.forkTitle}</div>}
          <bdi>{recipientAddress || name}</bdi>
        </TooltipPopup>
      </Tooltip>
      {children}
    </span>
  );
}
