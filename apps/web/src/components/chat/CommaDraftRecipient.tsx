// fork: comma-drafts. Who a draft goes to and through which app, drawn here for every state of the card.
import { draftRecipient } from "@t3tools/client-runtime/state/fork-draft-people";
import type { ForkCommaDraftPlatform } from "@t3tools/contracts/forkCommaDrafts";
import { T } from "gt-react";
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

/** An empty history alone never means that sending will create a conversation. */
export const startsNewChat = (item: CommaDraftItem) =>
  item.platform === "imessage" && "newConversation" in item && item.newConversation === true;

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
  const { isGroup, line } = draftRecipient(item);
  const people = isGroup
    ? item.recipients?.map((member) => member.name || member.address).join(", ")
    : null;
  const name =
    recipientName.trim() && recipientName !== recipientAddress
      ? recipientName
      : people || recipientAddress;
  const newChat = wrap && startsNewChat(item);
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
            wrap ? "max-h-20 overflow-y-auto wrap-anywhere" : "max-w-[70%] truncate",
          )}
        >
          {newChat ? <T>iMessage or SMS</T> : name}
          {!newChat && wrap && people && people !== name && (
            <bdi className="block text-xs font-normal text-muted-foreground">{people}</bdi>
          )}
          {!newChat && showAddress && !isGroup && recipientAddress && recipientAddress !== name && (
            <bdi className="ms-2 inline-block max-w-full font-normal text-muted-foreground">
              {recipientAddress}
            </bdi>
          )}
        </TooltipTrigger>
        <TooltipPopup>
          {item.forkTitle && <div>{item.forkTitle}</div>}
          <bdi>{line || name}</bdi>
        </TooltipPopup>
      </Tooltip>
      {children}
    </span>
  );
}
