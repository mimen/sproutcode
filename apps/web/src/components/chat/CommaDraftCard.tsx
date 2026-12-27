// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
// State and actions live in useCommaDraft and useCommaConversation; everything here only draws them.
import {
  commaDraftFailureLine,
  commaDraftMovedLine,
} from "@t3tools/client-runtime/state/fork-bots";
import type { ForkCommaDraftPlatform } from "@t3tools/contracts/forkCommaDrafts";
import { T, msg, useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  ArrowUpRightIcon,
  CircleAlertIcon,
  ClockIcon,
  InfoIcon,
  SendIcon,
  Undo2Icon,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { GmailIcon, type Icon, IMessageIcon, SlackIcon } from "../Icons";
import { snoozeWakeLabel } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { CommaClosedDraft, DRAFT_SHEET, DraftRecipient } from "./CommaClosedDraft";
import { DraftFiles, firstName, ForkDraftConversation, isPerson } from "./ForkDraftConversation";
import { SnoozeMenu } from "./ForkInboxSnooze";
import {
  type CommaDraftControls,
  type CommaDraftItem,
  type CommaDraftProps,
  useCommaDraft,
} from "./useCommaDraft";

export const COMMA_DRAFT_ICON: Record<ForkCommaDraftPlatform, Icon> = {
  imessage: IMessageIcon,
  gmail: GmailIcon,
  slack: SlackIcon,
};

/** A small compose window, always live, on the sheet that holds the conversation it answers. */
export function CommaDraftCard(props: CommaDraftProps) {
  const { environmentId, item } = props;
  const m = useMessages();
  const draft = useCommaDraft(props);
  const Icon = COMMA_DRAFT_ICON[item.platform];
  if (item.draftStatus !== "open" || item.forkSettledAs !== undefined) {
    return <CommaClosedDraft environmentId={environmentId} item={item} Icon={Icon} draft={draft} />;
  }
  return (
    <section
      data-v2-item-type={item.type}
      aria-label={m(msg`Draft to ${{ name: item.recipientName }}`)}
      className="@container/draft max-w-[36rem] min-w-0"
    >
      {/* Comma shows a conversation beside a draft, and sending took this one. */}
      {draft.failed ? null : <ForkDraftConversation environmentId={environmentId} item={item} />}
      <div
        className={cn(
          DRAFT_SHEET,
          "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] has-[textarea:focus-visible]:after:ring-2 has-[textarea:focus-visible]:after:ring-ring/40 has-[textarea:focus-visible]:after:ring-inset",
        )}
      >
        <DraftHeader item={item} Icon={Icon} />
        <DraftFields item={item} draft={draft} />
        <DraftNotices item={item} draft={draft} />
        <DraftActions {...props} draft={draft} />
      </div>
    </section>
  );
}

const HEAD =
  "flex min-h-11 items-start gap-3 border-b border-foreground/6 px-4 py-2 dark:border-white/8";
const HEAD_LABEL = "w-12 shrink-0 text-sm leading-7 text-muted-foreground";
// Only iPhone and iPad browsers have touch-callout, and they zoom the page into a field under 16px.
const FIELD =
  "block field-sizing-content w-full resize-none bg-transparent text-sm outline-none supports-[-webkit-touch-callout:none]:text-base";

function DraftHeader({ item, Icon }: { readonly item: CommaDraftItem; readonly Icon: Icon }) {
  const gt = useGT();
  const address = item.recipientAddress === item.recipientName ? "" : item.recipientAddress;
  return (
    <div className={HEAD}>
      <span className={HEAD_LABEL}>
        <T context="who a message goes to">To</T>
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
        <DraftRecipient name={item.recipientName} Icon={Icon} />
        {address !== "" ? (
          <bdi className="min-w-0 text-sm leading-7 wrap-anywhere text-muted-foreground tabular-nums @max-md/draft:pl-1.5">
            {address}
          </bdi>
        ) : null}
      </span>
      {isPerson(item.recipientName) ? <Icon className="mt-1.5 size-4 shrink-0" /> : null}
      <span className="mt-0.5 -mr-1.5 -ml-2 shrink-0">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Open in Comma`}
                render={<a href={item.url} target="_blank" rel="noopener noreferrer" />}
              />
            }
          >
            <ArrowUpRightIcon aria-hidden />
          </TooltipTrigger>
          <TooltipPopup>
            <T>Open in Comma</T>
          </TooltipPopup>
        </Tooltip>
      </span>
    </div>
  );
}

function DraftFields({
  item,
  draft,
}: {
  readonly item: CommaDraftItem;
  readonly draft: CommaDraftControls;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <>
      {draft.subject !== null ? (
        <label className={cn(HEAD, "cursor-text")}>
          <span className={HEAD_LABEL}>
            <T>Subject</T>
          </span>
          <textarea
            aria-label={gt`Subject`}
            dir="auto"
            rows={1}
            value={draft.subject}
            readOnly={draft.disabled}
            // It wraps like text, but a subject is one line.
            onChange={(event) =>
              draft.setSubject(event.currentTarget.value.replace(/\s*\n\s*/g, " "))
            }
            onKeyDown={(event) => {
              draft.onKeyDown(event);
              if (event.key === "Enter") event.preventDefault();
            }}
            className={cn(FIELD, "min-w-0 flex-1 py-0.5 leading-6 font-medium wrap-anywhere")}
          />
        </label>
      ) : null}
      <textarea
        aria-label={m(msg`Message to ${{ name: item.recipientName }}`)}
        dir="auto"
        value={draft.text}
        // Not disabled: a save that starts as the user comes back would take the focus away.
        readOnly={draft.disabled}
        onChange={(event) => draft.setText(event.currentTarget.value)}
        onBlur={draft.onBlur}
        onKeyDown={draft.onKeyDown}
        className={cn(
          FIELD,
          "min-h-20 px-4 pt-3.5 pb-4 leading-5.5 whitespace-pre-wrap wrap-anywhere",
        )}
      />
      {item.attachments.length > 0 ? (
        <div className="px-4 pb-4">
          <DraftFiles names={item.attachments} />
        </div>
      ) : null}
    </>
  );
}

function Notice({ urgent, children }: { readonly urgent?: boolean; readonly children: ReactNode }) {
  const Glyph = urgent ? CircleAlertIcon : InfoIcon;
  return (
    <div
      role={urgent ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 px-4 pb-3 text-sm leading-5 wrap-anywhere",
        urgent ? "font-medium text-destructive-foreground" : "text-muted-foreground",
      )}
    >
      <Glyph aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </div>
  );
}

/** What the last send, Comma or the conversation did to the draft since it was written. */
function DraftNotices({
  item,
  draft,
}: {
  readonly item: CommaDraftItem;
  readonly draft: CommaDraftControls;
}) {
  const m = useMessages();
  const failure = commaDraftFailureLine(item, m);
  const moved = commaDraftMovedLine(item.moved, m);
  return (
    <>
      {moved !== null ? <Notice>{moved}</Notice> : null}
      {draft.editedInComma ? (
        <Notice>
          <T>Edited in Comma</T>
        </Notice>
      ) : null}
      {failure !== null ? (
        <Notice urgent>
          <Tooltip>
            <TooltipTrigger render={<span />}>{failure}</TooltipTrigger>
            {item.draftDelivery?.reason ? (
              <TooltipPopup>{item.draftDelivery.reason}</TooltipPopup>
            ) : null}
          </Tooltip>
        </Notice>
      ) : null}
      {draft.error !== null ? <Notice urgent>{draft.error}</Notice> : null}
    </>
  );
}

/** A person by first name, or a channel. A group, number or address stays out of the button. */
function shortRecipient(name: string) {
  if (/^#[\w-]{1,24}$/.test(name)) return name;
  if (name.includes(",")) return null;
  const first = firstName(name);
  return /^\p{L}[\p{L}'’.-]{0,19}$/u.test(first) ? first : null;
}

function DraftActions({
  environmentId,
  item,
  onSend,
  draft,
}: CommaDraftProps & { readonly draft: CommaDraftControls }) {
  const gt = useGT();
  const m = useMessages();
  const { disabled, snoozedUntil } = draft;
  const recipient = shortRecipient(item.recipientName);
  const snooze = { environmentId, disabled, snooze: draft.snooze, size: "sm" as const };
  return (
    <div className="flex items-center gap-1 border-t border-foreground/6 p-2 dark:border-white/8">
      {/* A page with its own send has its own snooze and dismiss too. */}
      {onSend ? null : snoozedUntil ? (
        <span className="flex shrink-0 items-center gap-1.5 pl-2 text-sm text-muted-foreground tabular-nums">
          <ClockIcon aria-hidden className="size-3.5" />
          {snoozeWakeLabel(snoozedUntil, { now: draft.now }, m)}
          <Button
            size="sm"
            variant="ghost-muted"
            aria-label={gt({ context: "verb, end a snooze now" })`Wake`}
            disabled={disabled}
            onClick={() => draft.snooze(null)}
          >
            <AlarmClockOffIcon aria-hidden />
            <span className="@max-md/draft:hidden">
              <T context="verb, end a snooze now">Wake</T>
            </span>
          </Button>
        </span>
      ) : (
        <>
          <span className="contents @max-md/draft:hidden">
            <SnoozeMenu {...snooze} />
          </span>
          <span className="hidden @max-md/draft:contents">
            <SnoozeMenu {...snooze} compact />
          </span>
        </>
      )}
      {draft.edited ? (
        <Button
          size="sm"
          variant="ghost-muted"
          aria-label={gt`Undo edits`}
          disabled={disabled}
          onClick={draft.undo}
        >
          <Undo2Icon aria-hidden />
          <span className="@max-md/draft:hidden">
            <T>Undo edits</T>
          </span>
        </Button>
      ) : null}
      <span className="flex-1" />
      {onSend ? null : (
        <Button size="sm-touch" variant="ghost-muted" disabled={disabled} onClick={draft.discard}>
          <T>Discard</T>
        </Button>
      )}
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              disabled={!draft.canSend}
              onClick={draft.send}
              className="ml-1 inline-flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-lg bg-foreground pr-2.5 pl-3 text-sm font-medium text-background shadow-sm outline-none hover:bg-foreground/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-64"
            />
          }
        >
          <span className="truncate">
            {draft.failed ? (
              <T>Try again</T>
            ) : recipient ? (
              m(msg`Send to ${{ name: recipient }}`)
            ) : (
              <T>Send</T>
            )}
          </span>
          <SendIcon aria-hidden className="size-3.5 shrink-0 opacity-80" />
        </TooltipTrigger>
        <TooltipPopup>{m(msg("Send (⌘↵)"))}</TooltipPopup>
      </Tooltip>
    </div>
  );
}
