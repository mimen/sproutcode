// fork: comma-drafts. A draft that is no longer open: one row, and for a sent one its conversation.
import {
  commaDraftClosedLabel,
  emailDraftFromAccount,
  emailDraftLinkInfo,
  formatEmailAddressList,
} from "@t3tools/client-runtime/state/fork-bots";
import { draftRecipient } from "@t3tools/client-runtime/state/fork-draft-people";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { forkCommaDraftState } from "@t3tools/contracts/forkCommaDrafts";
import { T, msg, part, plural, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, CheckCircle2Icon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { CommaDraftRecipient } from "./CommaDraftRecipient";
import { ConversationMessages, DRAFT_COLUMNS } from "./ForkDraftConversation";
import { REQUEST_LINE } from "./ForkRequestLine";
import { commaDraftSentAt, useSentConversation } from "./useCommaConversation";
import type { CommaDraftControls, CommaDraftItem } from "./useCommaDraft";

/** The window a draft is written in, and the row it leaves behind. */
export const DRAFT_SHEET =
  "relative rounded-2xl bg-card shadow-xl ring-1 shadow-black/6 ring-foreground/7 dark:bg-linear-to-b dark:from-foreground/4 dark:to-foreground/4 dark:shadow-black/40 dark:ring-white/10";

function useClosedLabel(item: CommaDraftItem) {
  const m = useMessages();
  const now = Date.parse(`${useNowMinute()}Z`);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  if (item.draftStatus === "open") return item.forkSettledAs;
  const time = formatDayAwareTimestamp(
    new Date(commaDraftSentAt(item)).toISOString(),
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
}: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
}) {
  const gt = useGT();
  const [all, setAll] = useState(false);
  const { before, sent } = useSentConversation(environmentId, item);
  const bubbles = item.platform === "imessage";
  const earlier = all ? 0 : Math.max(0, before.length - 2);
  return (
    <>
      {before.length > 0 ? (
        <ol className="border-t border-border/70 bg-foreground/3 py-1.5">
          {earlier > 0 ? (
            <li className={cn(DRAFT_COLUMNS, "py-0.5")}>
              <span className="col-start-2 -ml-2">
                <Button size="xs" variant="ghost-muted" onClick={() => setAll(true)}>
                  {gt`${plural(earlier, {
                    one: part`${{ count: earlier }} earlier message`,
                    other: part`${{ count: earlier }} earlier messages`,
                  })}`}
                  <ChevronDownIcon aria-hidden />
                </Button>
              </span>
            </li>
          ) : null}
          <ConversationMessages bubbles={bubbles} messages={before.slice(earlier)} todayIsPlain />
        </ol>
      ) : null}
      <ol className="border-t border-border/70 py-2.5">
        {(() => {
          const fromAccount = item.platform === "gmail" ? emailDraftFromAccount(item) : null;
          return fromAccount ||
            (item.to && item.to.length > 0) ||
            (item.cc && item.cc.length > 0) ? (
            <li className="space-y-0.5 px-4 pb-2 text-xs text-muted-foreground">
              {fromAccount ? (
                <div className="truncate">
                  <T context="email sender account">From</T>: {fromAccount}
                </div>
              ) : null}
              {item.to && item.to.length > 0 ? (
                <div className="wrap-anywhere">
                  <T context="who a message goes to">To</T>: {formatEmailAddressList(item.to)}
                </div>
              ) : null}
              {item.cc && item.cc.length > 0 ? (
                <div className="wrap-anywhere">
                  <T context="email carbon copy recipients">Cc</T>:{" "}
                  {formatEmailAddressList(item.cc)}
                </div>
              ) : null}
            </li>
          ) : null;
        })()}
        <ConversationMessages
          bubbles={bubbles}
          messages={[sent]}
          after={before.at(-1)}
          subject={item.subject}
          todayIsPlain
        />
      </ol>
    </>
  );
}

export function CommaClosedDraft(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  readonly draft: Pick<CommaDraftControls, "disabled" | "error" | "restore">;
}) {
  const { item, draft } = props;
  const [viewing, setViewing] = useState(false);
  const sent = item.draftStatus === "sent";
  const state = forkCommaDraftState(item);
  const arrived = state === "sent" || state === "delivered";
  const label = useClosedLabel(item);
  const open = sent && viewing;
  const linkInfo = emailDraftLinkInfo(item);
  const Chevron = viewing ? ChevronUpIcon : ChevronDownIcon;
  return (
    <section
      data-v2-item-type={item.type}
      className={cn("@container/draft overflow-clip", REQUEST_LINE)}
    >
      <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 py-2 pr-2 pl-2.5">
        <span className="flex min-w-0 flex-1 basis-48 items-center gap-2">
          <CommaDraftRecipient item={item}>
            <span dir="auto" className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
              {open ? draftRecipient(item).line : item.subject || item.text}
            </span>
          </CommaDraftRecipient>
        </span>
        <span className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
          <span
            role="status"
            className={cn(
              "flex min-w-0 items-center gap-1.5 px-1 text-sm wrap-anywhere tabular-nums",
              arrived ? "text-success-foreground" : "text-muted-foreground",
            )}
          >
            {arrived ? <CheckCircle2Icon aria-hidden className="size-3.5 shrink-0" /> : null}
            {label}
          </span>
          {state === "unknown" && linkInfo !== null ? (
            <Button
              size="xs"
              variant="ghost-muted"
              render={<a href={linkInfo.url} target="_blank" rel="noopener noreferrer" />}
            >
              {linkInfo.kind === "gmail" ? <T>Check in Gmail</T> : <T>Check in Comma</T>}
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
              <Chevron aria-hidden />
            </Button>
          ) : item.draftStatus === "open" ? null : (
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={draft.disabled}
              onClick={draft.restore}
            >
              {state === "replied" ? <T>Reopen draft</T> : <T>Restore</T>}
            </Button>
          )}
        </span>
      </div>
      {draft.error !== null ? (
        <p role="alert" className="px-4 pb-3 text-sm text-destructive-foreground">
          {draft.error}
        </p>
      ) : null}
      {open ? <SentConversation environmentId={props.environmentId} item={item} /> : null}
    </section>
  );
}
