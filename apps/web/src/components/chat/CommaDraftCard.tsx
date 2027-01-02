// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
// State and actions live in useCommaDraft and useCommaConversation; everything here only draws them.
import {
  commaDraftFailureLine,
  commaDraftMovedLine,
} from "@t3tools/client-runtime/state/fork-bots";
import { shortRecipient } from "@t3tools/client-runtime/state/fork-draft-people";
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
import { type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { snoozeWakeLabel } from "../Sidebar.snooze";
import { ItemActionHint } from "../inbox/ItemAction";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerBanner } from "./ComposerBanner";
import { CommaClosedDraft, DRAFT_SHEET } from "./CommaClosedDraft";
import { COMMA_DRAFT_ICON, CommaDraftRecipient } from "./CommaDraftRecipient";
import { DraftFiles, ForkDraftConversation } from "./ForkDraftConversation";
import { useForkCardRoom } from "./forkCardRoom";
import { SnoozeMenu } from "./ForkInboxSnooze";
import {
  type CommaDraftControls,
  type CommaDraftItem,
  type CommaDraftProps,
  useCommaDraft,
} from "./useCommaDraft";

/** A small compose window, always live, on the sheet that holds the conversation it answers. */
export function CommaDraftCard(props: CommaDraftProps) {
  const { environmentId, item } = props;
  const m = useMessages();
  const draft = useCommaDraft(props);
  if (item.draftStatus !== "open" || item.forkSettledAs !== undefined) {
    return <CommaClosedDraft environmentId={environmentId} item={item} draft={draft} />;
  }
  const label = m(msg`Draft to ${{ name: item.recipientName }}`);
  const hasConversation = !draft.failed && !draft.skipConversation;
  if (props.onComposer)
    return (
      <section
        data-v2-item-type={item.type}
        aria-label={label}
        className="@container/draft min-w-0"
      >
        <DraftScroll>
          {props.onComposer.above}
          {hasConversation && (
            <ForkDraftConversation flat environmentId={environmentId} item={item} />
          )}
          <DraftHeader item={item} draft={draft} />
          <DraftFields item={item} draft={draft} />
          <DraftNotices item={item} draft={draft} />
        </DraftScroll>
        <DraftActions {...props} draft={draft} />
      </section>
    );
  return (
    <section
      data-v2-item-type={item.type}
      aria-label={label}
      // On its own page it is as wide as everything else there.
      className={cn("@container/draft min-w-0", !props.onSend && "max-w-[36rem]")}
    >
      {/* Comma shows a conversation beside a draft, and sending took this one. */}
      {hasConversation && <ForkDraftConversation environmentId={environmentId} item={item} />}
      <div
        className={cn(
          // A page has other cards, and the box right below, which cuts off a deep shadow.
          props.onSend ? "relative rounded-2xl border bg-card shadow-xs" : DRAFT_SHEET,
          "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] has-[textarea:focus-visible]:after:ring-2 has-[textarea:focus-visible]:after:ring-ring/40 has-[textarea:focus-visible]:after:ring-inset",
        )}
      >
        <DraftHeader item={item} draft={draft} />
        <DraftFields item={item} draft={draft} />
        <DraftNotices item={item} draft={draft} />
        <DraftActions {...props} draft={draft} />
      </div>
    </section>
  );
}

/** All of the message but its buttons, which stay in view however long it is. */
function DraftScroll({ children }: { readonly children: ReactNode }) {
  const [content, setContent] = useState<HTMLElement | null>(null);
  return (
    <ComposerBanner.Scroll
      data-fork-card-scroll
      // With the header and the buttons, half of the window.
      className="max-h-[min(38rem,50dvh-5.5rem,var(--fork-card-room,100dvh))]"
      style={useForkCardRoom(content, true)}
    >
      <div ref={setContent}>{children}</div>
    </ComposerBanner.Scroll>
  );
}

const HEAD =
  "flex min-h-11 items-start gap-3 border-b border-foreground/6 px-4 py-2 dark:border-white/8";
const HEAD_LABEL = "w-12 shrink-0 text-sm leading-7 text-muted-foreground";
// Only iPhone and iPad browsers have touch-callout, and they zoom the page into a field under 16px.
const FIELD =
  "block field-sizing-content w-full resize-none bg-transparent text-sm outline-none supports-[-webkit-touch-callout:none]:text-base";

function DraftExternalLink({ draft }: { readonly draft: CommaDraftControls }) {
  const gt = useGT();
  if (!draft.linkInfo) return null;
  const label =
    draft.linkInfo.customLabel ??
    (draft.linkInfo.kind === "gmail" ? gt`Open in Gmail` : gt`Open in Comma`);
  return (
    <span className="mt-0.5 -mr-1.5 -ml-2 shrink-0">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={label}
              render={<a href={draft.linkInfo.url} target="_blank" rel="noopener noreferrer" />}
            />
          }
        >
          <ArrowUpRightIcon aria-hidden />
        </TooltipTrigger>
        <TooltipPopup>{label}</TooltipPopup>
      </Tooltip>
    </span>
  );
}

function DraftHeader({
  item,
  draft,
}: {
  readonly item: CommaDraftItem;
  readonly draft: CommaDraftControls;
}) {
  const gt = useGT();
  const [ccExpanded, setCcExpanded] = useState(false);
  const showCc = ccExpanded || draft.ccText.trim().length > 0;
  const ServiceIcon = COMMA_DRAFT_ICON[item.platform];
  if (draft.editableEmail) {
    return (
      <>
        {item.fromAccount ? (
          <div className={HEAD}>
            <span className={HEAD_LABEL}>
              <T context="email sender account">From</T>
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-2 text-sm leading-7 text-muted-foreground">
              <ServiceIcon aria-hidden className="size-4 shrink-0" />
              <bdi className="min-w-0 truncate">{item.fromAccount}</bdi>
            </span>
          </div>
        ) : null}
        <div className={HEAD}>
          <span className={HEAD_LABEL}>
            <T context="who a message goes to">To</T>
          </span>
          <textarea
            aria-label={gt({ context: "who a message goes to" })`To`}
            dir="auto"
            rows={1}
            placeholder={gt`name@example.com`}
            value={draft.toText}
            readOnly={draft.disabled}
            onChange={(event) =>
              draft.setToText(event.currentTarget.value.replace(/\s*\n\s*/g, ", "))
            }
            onBlur={draft.onBlur}
            onKeyDown={(event) => {
              draft.onKeyDown(event);
              if (event.key === "Enter") event.preventDefault();
            }}
            className={cn(FIELD, "min-w-0 flex-1 py-0.5 leading-6 wrap-anywhere")}
          />
          {!showCc && !draft.disabled ? (
            <Button
              size="xs"
              variant="ghost-muted"
              type="button"
              className="mt-0.5 shrink-0"
              onClick={() => setCcExpanded(true)}
            >
              <T>+ Cc</T>
            </Button>
          ) : null}
          <DraftExternalLink draft={draft} />
        </div>
        {showCc ? (
          <label className={cn(HEAD, "cursor-text")}>
            <span className={HEAD_LABEL}>
              <T context="email carbon copy recipients">Cc</T>
            </span>
            <textarea
              aria-label={gt({ context: "email carbon copy recipients" })`Cc`}
              dir="auto"
              rows={1}
              placeholder={gt`Optional`}
              value={draft.ccText}
              readOnly={draft.disabled}
              onChange={(event) =>
                draft.setCcText(event.currentTarget.value.replace(/\s*\n\s*/g, ", "))
              }
              onBlur={draft.onBlur}
              onKeyDown={(event) => {
                draft.onKeyDown(event);
                if (event.key === "Enter") event.preventDefault();
              }}
              className={cn(FIELD, "min-w-0 flex-1 py-0.5 leading-6 wrap-anywhere")}
            />
          </label>
        ) : null}
      </>
    );
  }
  const address = item.recipientAddress === item.recipientName ? "" : item.recipientAddress;
  return (
    <div className={HEAD}>
      <span className={HEAD_LABEL}>
        <T context="who a message goes to">To</T>
      </span>
      <CommaDraftRecipient item={item} wrap>
        {address !== "" ? (
          <bdi className="min-w-0 text-sm leading-7 wrap-anywhere text-muted-foreground tabular-nums @max-md/draft:pl-1.5">
            {address}
          </bdi>
        ) : null}
      </CommaDraftRecipient>
      <DraftExternalLink draft={draft} />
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
            onBlur={draft.onBlur}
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
  const recipientError =
    draft.recipientValidation && !draft.recipientValidation.ok
      ? draft.recipientValidation.reason === "empty_to"
        ? m(msg("Add at least one recipient in To."))
        : m(
            msg`Check recipient address: ${{
              address: draft.recipientValidation.invalid.join(", "),
            }}`,
          )
      : null;
  return (
    <>
      {moved !== null ? <Notice>{moved}</Notice> : null}
      {draft.editedInComma ? (
        <Notice>
          <T>Edited in Comma</T>
        </Notice>
      ) : null}
      {recipientError !== null ? <Notice urgent>{recipientError}</Notice> : null}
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

function DraftActions({
  environmentId,
  item,
  onSend,
  onComposer,
  lead = "filled",
  draft,
}: CommaDraftProps & { readonly draft: CommaDraftControls }) {
  const gt = useGT();
  const m = useMessages();
  const { disabled, snoozedUntil } = draft;
  const recipient = draft.editableEmail ? draft.sendTarget : shortRecipient(item.recipientName);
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
      {onSend && !onComposer ? null : (
        <Button
          size="sm-touch"
          variant="ghost-muted"
          disabled={disabled}
          onClick={onComposer?.onDiscard ?? draft.discard}
        >
          <T>Discard</T>
        </Button>
      )}
      <ItemActionHint lead={lead} />
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant={lead === "quiet" ? "outline" : "default"}
              disabled={!draft.canSend}
              onClick={draft.send}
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
          <SendIcon aria-hidden />
        </TooltipTrigger>
        <TooltipPopup>{m(msg("Send (⌘↵)"))}</TooltipPopup>
      </Tooltip>
    </div>
  );
}
