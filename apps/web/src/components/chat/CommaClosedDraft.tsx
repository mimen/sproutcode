// fork: comma-drafts. A draft that is no longer open: one row, and for a sent one its conversation.
import { commaDraftClosedLabel } from "@t3tools/client-runtime/state/fork-bots";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  forkCommaDraftState,
  type ForkCommaDraftAction,
  type ForkCommaDraftMessage,
} from "@t3tools/contracts/forkCommaDrafts";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { T, msg, part, plural, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
} from "lucide-react";
import { useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import type { Icon } from "../Icons";
import { Button } from "../ui/button";
import { commaConversationKey, useCommaConversations } from "./commaDraftEdits";
import { ConversationMessages } from "./ForkDraftConversation";

export type CommaDraftItem = Extract<OrchestrationV2TurnItem, { readonly type: "comma_draft" }>;

/** Who a draft goes to: the app's logo, the person and their address. */
export function DraftRecipient({ item, Icon }: { item: CommaDraftItem; Icon: Icon }) {
  return (
    <>
      <Icon className="size-6 shrink-0" />
      <div className="flex min-w-0 flex-1 basis-40 flex-col">
        <p dir="auto" className="text-sm leading-5 font-medium wrap-anywhere">
          {item.recipientName}
        </p>
        {item.recipientAddress !== "" && item.recipientAddress !== item.recipientName ? (
          <p className="text-xs leading-4 wrap-anywhere text-muted-foreground tabular-nums">
            {item.recipientAddress}
          </p>
        ) : null}
      </div>
    </>
  );
}

function useClosedLabel(item: CommaDraftItem, sentAt: number) {
  const m = useMessages();
  const now = Date.parse(`${useNowMinute()}Z`);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  if (item.draftStatus === "open") return item.forkSettledAs;
  const time = formatDayAwareTimestamp(
    new Date(sentAt).toISOString(),
    timestampFormat,
    now,
    undefined,
    m,
  );
  // The row names the person already, so only what happened is left to say.
  switch (forkCommaDraftState(item)) {
    case "sending":
      return m(msg("Sending…"));
    case "sent":
      return m(msg`Sent ${{ time }}`);
    case "delivered":
      return m(msg`Delivered ${{ time }}`);
    case "discarded":
      return m(msg("Discarded"));
    default:
      return commaDraftClosedLabel(item, m);
  }
}

/** What came before a sent message, as far as this app has seen it, and the message itself last. */
function SentConversation({
  environmentId,
  item,
  sentAt,
  arrived,
}: {
  environmentId: EnvironmentId;
  item: CommaDraftItem;
  sentAt: number;
  arrived: boolean;
}) {
  const gt = useGT();
  const [all, setAll] = useState(false);
  const history = useCommaConversations((state) =>
    state.conversations.get(commaConversationKey(environmentId, item.conversationId)),
  );
  const chat = item.platform !== "gmail";
  const sent: ForkCommaDraftMessage = {
    id: item.id,
    text: item.text,
    sender: "",
    isFromMe: true,
    sentAt,
    attachments: item.attachments,
  };
  // Another draft in this conversation may have read it again since, with this message in it.
  const before = (history?.messages ?? []).filter(
    (message) =>
      message.sentAt < sentAt && !(message.isFromMe && message.text.trim() === item.text.trim()),
  );
  const earlier = all ? 0 : Math.max(0, before.length - 2);
  const list = cn("flex flex-col px-4", chat && "gap-1.5");
  return (
    <>
      {before.length > 0 ? (
        <div className="border-t border-border/70 pt-1.5 pb-1">
          {earlier > 0 ? (
            <div className="px-2">
              <Button size="xs" variant="ghost-muted" onClick={() => setAll(true)}>
                <ChevronRightIcon aria-hidden />
                {gt`${plural(earlier, {
                  one: part`${{ count: earlier }} earlier message`,
                  other: part`${{ count: earlier }} earlier messages`,
                })}`}
              </Button>
            </div>
          ) : null}
          <ol className={list}>
            <ConversationMessages chat={chat} messages={before.slice(earlier)} />
          </ol>
        </div>
      ) : null}
      <ol
        className={cn(
          list,
          "rounded-b-2xl border-t py-1.5",
          chat && "py-3",
          arrived ? "border-success/20 bg-success/5" : "border-border/70",
        )}
      >
        <ConversationMessages
          chat={chat}
          messages={[sent]}
          after={before.at(-1)}
          subject={item.subject}
        />
      </ol>
    </>
  );
}

export function CommaClosedDraft(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  readonly Icon: Icon;
  /** Nothing can be pressed now. */
  readonly disabled: boolean;
  readonly error: string | null;
  readonly onAction: (action: ForkCommaDraftAction) => Promise<void>;
}) {
  const { item, Icon } = props;
  const [viewing, setViewing] = useState(false);
  const sent = item.draftStatus === "sent";
  const state = forkCommaDraftState(item);
  const arrived = state === "sent" || state === "delivered";
  const sentAt =
    item.draftDelivery?.at ?? DateTime.toEpochMillis(item.completedAt ?? item.updatedAt);
  const label = useClosedLabel(item, sentAt);
  const open = sent && viewing;

  const actions = (
    <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
      <span
        role="status"
        className={cn(
          "flex min-w-0 items-center gap-1.5 px-1 text-xs wrap-anywhere tabular-nums",
          arrived ? "text-success-foreground" : "text-muted-foreground",
        )}
      >
        {arrived ? <CheckCircle2Icon aria-hidden className="size-3.5 shrink-0" /> : null}
        {label}
      </span>
      {state === "unknown" ? (
        <Button
          size="xs"
          variant="ghost-muted"
          render={<a href={item.url} target="_blank" rel="noopener noreferrer" />}
        >
          <T>Check in Comma</T>
          <ArrowUpRightIcon aria-hidden />
        </Button>
      ) : null}
      {sent ? (
        <Button
          size="xs"
          variant="ghost-muted"
          aria-expanded={viewing}
          onClick={() => setViewing(!viewing)}
        >
          {viewing ? <T>Hide</T> : <T>View message</T>}
          {viewing ? <ChevronUpIcon aria-hidden /> : <ChevronDownIcon aria-hidden />}
        </Button>
      ) : item.draftStatus === "open" ? null : (
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={props.disabled}
          onClick={() => void props.onAction({ type: "restore" })}
        >
          {state === "replied" ? <T>Reopen draft</T> : <T>Restore</T>}
        </Button>
      )}
    </div>
  );

  return (
    <section
      data-v2-item-type={item.type}
      className={cn("@container/draft min-w-0 border bg-card", open ? "rounded-2xl" : "rounded-xl")}
    >
      {open ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pr-2 pl-4">
          <DraftRecipient item={item} Icon={Icon} />
          {actions}
        </div>
      ) : (
        <div className="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1 py-1.5 pr-2 pl-3.5">
          <Icon className="size-4 shrink-0" />
          <p className="min-w-0 flex-1 basis-40 truncate text-sm text-muted-foreground">
            <bdi className="me-2.5 font-medium text-foreground">{item.recipientName}</bdi>
            <bdi>{item.subject || item.text}</bdi>
          </p>
          {actions}
        </div>
      )}
      {props.error !== null ? (
        <p role="alert" className="px-4 pb-2 text-xs text-destructive">
          {props.error}
        </p>
      ) : null}
      {open ? (
        <SentConversation
          environmentId={props.environmentId}
          item={item}
          sentAt={sentAt}
          arrived={arrived}
        />
      ) : null}
    </section>
  );
}
