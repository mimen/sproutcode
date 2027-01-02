// fork: comma-drafts. Who a draft goes to and through which app, drawn here for every state of the card.
import { emailDraftLinkInfo } from "@t3tools/client-runtime/state/fork-bots";
import { draftRecipient, isPerson } from "@t3tools/client-runtime/state/fork-draft-people";
import type { ForkCommaDraftPlatform } from "@t3tools/contracts/forkCommaDrafts";
import { useGT } from "gt-react";
import { ArrowUpRightIcon, ChevronDownIcon, UsersRoundIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { GmailIcon, type Icon, IMessageIcon, SlackIcon } from "../Icons";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Face } from "./ForkDraftConversation";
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

/** Who a draft goes to, in its line in the chat. */
export function CommaDraftRecipient({
  item,
  children,
}: {
  readonly item: CommaDraftItem;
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
  const Logo = COMMA_DRAFT_ICON[platform];
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 text-start text-sm">
      <span role="img" aria-label={APP_NAME[platform]} className="flex shrink-0">
        <Logo aria-hidden className="size-4" />
      </span>
      <Tooltip>
        <TooltipTrigger
          render={<bdi />}
          className="max-w-[70%] min-w-0 truncate font-medium tabular-nums"
        >
          {name}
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

/** The way to a draft in its own app. */
export function DraftExternalLink({
  item,
  children,
}: {
  readonly item: CommaDraftItem;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const link = emailDraftLinkInfo(item);
  if (!link) return null;
  const label =
    link.customLabel ??
    (link.kind === "gmail"
      ? link.isThread
        ? gt`Open thread in Gmail`
        : gt`Open in Gmail`
      : gt`Open in Comma`);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            className="-mx-1 self-center"
            aria-label={label}
            render={<a href={link.url} target="_blank" rel="noopener noreferrer" />}
          />
        }
      >
        {children ?? <ArrowUpRightIcon aria-hidden />}
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

/** Clear labeled link to the Gmail thread (or draft for a new email). */
export function EmailDraftThreadLink({ item }: { readonly item: CommaDraftItem }) {
  const gt = useGT();
  const link = emailDraftLinkInfo(item);
  if (!link) return null;
  const text = link.isThread ? gt`Open thread` : gt`Open in Gmail`;
  const label =
    link.customLabel ??
    (link.kind === "gmail"
      ? link.isThread
        ? gt`Open thread in Gmail`
        : gt`Open in Gmail`
      : gt`Open in Comma`);
  return (
    <Button
      size="xs"
      variant="ghost-muted"
      className="shrink-0 gap-1"
      aria-label={label}
      render={<a href={link.url} target="_blank" rel="noopener noreferrer" />}
    >
      <span>{text}</span>
      <ArrowUpRightIcon aria-hidden className="size-3.5" />
    </Button>
  );
}

/** The app a draft goes out through, which opens the conversation there. A new chat has none yet. */
export function DraftAppIcon({ item }: { readonly item: CommaDraftItem }) {
  const Logo = COMMA_DRAFT_ICON[item.platform];
  return (
    <span className="flex h-7 shrink-0 items-center">
      {startsNewChat(item) || item.url.trim() === "" ? (
        <span role="img" aria-label={APP_NAME[item.platform]}>
          <Logo aria-hidden className="size-4" />
        </span>
      ) : (
        <DraftExternalLink item={item}>
          <Logo aria-hidden className="size-4" />
        </DraftExternalLink>
      )}
    </span>
  );
}

const CHIP =
  "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg bg-foreground/5 py-1 ps-1.5 pe-2.5 text-sm leading-5 font-medium dark:bg-white/8";

/** One person, channel or address. The address shows beside a name only where it has to be checked. */
export function RecipientChip({
  name,
  address,
  showAddress = false,
}: {
  readonly name?: string | undefined;
  readonly address: string;
  readonly showAddress?: boolean;
}) {
  const known = name && name !== address ? name : null;
  const hasFace = known !== null && isPerson(known);
  const isTall = showAddress && known !== null;
  const className = cn(
    CHIP,
    !hasFace && "ps-2.5",
    // A channel's name is long, and on a narrow card it shares its line with the controls.
    (known ?? address).startsWith("#") && "@max-sm:px-1.5 @max-sm:text-xs",
    isTall && "@sm:grid @sm:grid-cols-[auto_1fr] @sm:gap-y-0 @sm:py-1.5 @sm:pe-3",
  );
  const chip = (
    <>
      {hasFace && (
        <span className={cn("shrink-0", isTall && "@sm:row-span-2")}>
          <Face name={known} />
        </span>
      )}
      <bdi className="min-w-0 wrap-anywhere">{known ?? address}</bdi>
      {isTall && (
        <bdi className="text-xs font-normal wrap-anywhere text-muted-foreground tabular-nums @sm:col-start-2">
          {address}
        </bdi>
      )}
    </>
  );
  if (isTall || known === null) return <span className={className}>{chip}</span>;
  return (
    <Tooltip>
      <TooltipTrigger render={<span />} className={className}>
        {chip}
      </TooltipTrigger>
      <TooltipPopup>
        <bdi>{address}</bdi>
      </TooltipPopup>
    </Tooltip>
  );
}

/** Everybody a draft goes to. A group with a name of its own is one, and opens to its members. */
export function DraftTo({
  item,
  showAddress = false,
}: {
  readonly item: CommaDraftItem;
  /** For one that could be taken for somebody else. A new chat always shows them. */
  readonly showAddress?: boolean;
}) {
  const isNew = startsNewChat(item);
  const { recipientName: name, recipientAddress } = item;
  const people = item.recipients?.length ? item.recipients : [{ name, address: recipientAddress }];
  const isNamedGroup =
    draftRecipient(item).isGroup &&
    !isNew &&
    name !== "" &&
    name !== recipientAddress &&
    !name.includes(",");
  if (!isNamedGroup) {
    return (
      <div className="flex max-h-28 min-w-0 flex-1 flex-wrap items-center gap-1.5 overflow-y-auto">
        {people.map((person) => (
          <RecipientChip
            key={person.address}
            name={person.name}
            address={person.address}
            showAddress={showAddress || isNew}
          />
        ))}
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
      <Popover>
        <PopoverTrigger
          render={
            <button
              type="button"
              className={cn(
                CHIP,
                "cursor-pointer ps-2.5 outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              )}
            />
          }
        >
          <UsersRoundIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <bdi className="min-w-0 truncate">{name}</bdi>
          <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverPopup align="start" width="sm" padding="compact">
          <ul className="flex flex-col gap-2">
            {people.map((person) => (
              <li key={person.address} className="flex items-center gap-2 text-sm">
                {person.name && isPerson(person.name) && <Face name={person.name} />}
                <bdi className="min-w-0 wrap-anywhere">{person.name || person.address}</bdi>
                {person.name && person.name !== person.address && (
                  <bdi className="ms-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                    {person.address}
                  </bdi>
                )}
              </li>
            ))}
          </ul>
        </PopoverPopup>
      </Popover>
      <bdi className="line-clamp-2 ps-1 text-xs wrap-anywhere text-muted-foreground">
        {people.map((person) => person.name || person.address).join(", ")}
      </bdi>
    </div>
  );
}
