// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
// State and actions live in useCommaDraft and useCommaConversation; everything here only draws them.
import {
  commaDraftFailureLine,
  commaDraftMovedLine,
  emailDraftFromAccount,
} from "@t3tools/client-runtime/state/fork-bots";
import { draftRecipient } from "@t3tools/client-runtime/state/fork-draft-people";
import { T, msg, useGT, useMessages } from "gt-react";
import { CircleAlertIcon, InfoIcon, SendIcon, Trash2Icon, Undo2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { ItemActionHint } from "../inbox/ItemAction";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerBanner } from "./ComposerBanner";
import { CommaClosedDraft } from "./CommaClosedDraft";
import {
  COMMA_DRAFT_ICON,
  DraftAppIcon,
  DraftTo,
  EmailDraftThreadLink,
  RecipientChip,
  startsNewChat,
} from "./CommaDraftRecipient";
import { DraftFiles, ForkDraftConversation } from "./ForkDraftConversation";
import { useForkCardRoom } from "./forkCardRoom";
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
  const name = item.recipientName || item.recipientAddress;
  const fromAccount = item.platform === "gmail" ? emailDraftFromAccount(item) : null;
  return (
    <section
      data-v2-item-type={item.type}
      aria-label={m(msg`Draft to ${{ name }}`)}
      className={cn(
        "@container/draft min-w-0",
        !props.onComposer && "rounded-2xl border bg-card shadow-xs",
      )}
    >
      {!props.onComposer && (
        <div className="px-4 pt-3 pb-1">
          {draft.editableEmail || item.platform === "gmail" ? (
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <COMMA_DRAFT_ICON.gmail aria-hidden className="size-4 shrink-0" />
              {fromAccount ? (
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  <span className="shrink-0 text-xs text-muted-foreground">
                    <T context="email sender account">From</T>
                  </span>
                  <bdi className="min-w-0 truncate font-medium text-foreground">{fromAccount}</bdi>
                </span>
              ) : (
                <span className="font-medium">
                  <T>Gmail</T>
                </span>
              )}
              <div className="ms-auto shrink-0">
                <EmailDraftThreadLink item={item} />
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-1.5 text-sm">
              <DraftAppIcon item={item} />
              <span className="leading-7 text-muted-foreground">
                <T context="who a message goes to">To</T>
              </span>
              <DraftTo item={item} />
            </div>
          )}
        </div>
      )}
      <DraftScroll onComposer={!!props.onComposer}>
        {props.onComposer?.above}
        {!startsNewChat(item) && !draft.failed && !draft.skipConversation && (
          <ForkDraftConversation
            environmentId={environmentId}
            item={item}
            isFolded={props.onComposer?.isFolded}
          />
        )}
        {draft.editableEmail && <EmailHeader item={item} draft={draft} />}
        <DraftSubject draft={draft} />
        <DraftNotices item={item} draft={draft} />
      </DraftScroll>
      <WriteMessage {...props} draft={draft} />
    </section>
  );
}

/** What is around the message. The field and its buttons are below it and stay in view. */
function DraftScroll({
  children,
  onComposer,
}: {
  readonly children: ReactNode;
  readonly onComposer: boolean;
}) {
  const [content, setContent] = useState<HTMLElement | null>(null);
  return (
    <ComposerBanner.Scroll
      data-fork-card-scroll
      // Narrow cards also need room for a second line of controls.
      className="max-h-[min(38rem,50dvh-6.75rem,var(--fork-card-room,100dvh))] @max-sm/draft:max-h-[min(38rem,50dvh-8.5rem,var(--fork-card-room,100dvh))]"
      style={useForkCardRoom(content, onComposer)}
    >
      <div ref={setContent}>{children}</div>
    </ComposerBanner.Scroll>
  );
}

const HEAD = "flex items-start gap-3 px-4 py-0.5 focus-within:bg-primary/5";
const HEAD_LABEL = "w-12 shrink-0 text-xs leading-7 text-muted-foreground";
// Only iPhone and iPad browsers have touch-callout, and they zoom the page into a field under 16px.
const FIELD =
  "block field-sizing-content w-full resize-none bg-transparent text-sm outline-none supports-[-webkit-touch-callout:none]:text-base";

/** Who an email goes to, by name. They turn into the field with their addresses once it has focus. */
function Addresses({
  item,
  value,
  children,
}: {
  readonly item: CommaDraftItem;
  readonly value: string;
  /** The field. It is there all the time, so that a press or Tab reaches it. */
  readonly children: ReactNode;
}) {
  const entries = value.split(/[,;\n]/).map((entry) => entry.trim());
  const addresses = [...new Set(entries)].filter((entry) => entry !== "");
  if (addresses.length === 0) return children;
  return (
    <label className="group/address relative flex min-w-0 flex-1 cursor-text flex-wrap items-center gap-1">
      <span className="contents group-focus-within/address:hidden">
        {addresses.map((address) => {
          const name =
            item.recipients?.find((person) => person.address === address)?.name ||
            (address === item.recipientAddress ? item.recipientName : undefined);
          return <RecipientChip key={address} name={name} address={address} />;
        })}
      </span>
      <span className="absolute inset-0 flex opacity-0 group-focus-within/address:static group-focus-within/address:flex-1 group-focus-within/address:opacity-100">
        {children}
      </span>
    </label>
  );
}

function EmailHeader({
  item,
  draft,
}: {
  readonly item: CommaDraftItem;
  readonly draft: CommaDraftControls;
}) {
  const gt = useGT();
  const [ccExpanded, setCcExpanded] = useState(false);
  const showCc = ccExpanded || draft.ccText.trim().length > 0;

  return (
    <>
      <div className={HEAD}>
        <span className={HEAD_LABEL}>
          <T context="who a message goes to">To</T>
        </span>
        <Addresses item={item} value={draft.toText}>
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
            onKeyDown={(event) => {
              draft.onKeyDown(event);
              if (event.key === "Enter") event.preventDefault();
            }}
            className={cn(FIELD, "min-w-0 flex-1 py-0.5 leading-6 wrap-anywhere")}
          />
        </Addresses>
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
      </div>
      {showCc ? (
        <div className={cn(HEAD, "cursor-text")}>
          <span className={HEAD_LABEL}>
            <T context="email carbon copy recipients">Cc</T>
          </span>
          <Addresses item={item} value={draft.ccText}>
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
              onKeyDown={(event) => {
                draft.onKeyDown(event);
                if (event.key === "Enter") event.preventDefault();
              }}
              className={cn(FIELD, "min-w-0 flex-1 py-0.5 leading-6 wrap-anywhere")}
            />
          </Addresses>
        </div>
      ) : null}
    </>
  );
}

function DraftSubject({ draft }: { readonly draft: CommaDraftControls }) {
  const gt = useGT();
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
    </>
  );
}

/** The field for the message, with what can be done with it inside. */
function WriteMessage(props: CommaDraftProps & { readonly draft: CommaDraftControls }) {
  const { item, draft, lead } = props;
  const m = useMessages();
  const mail = item.platform === "gmail";
  // A short message has its buttons beside it, unless they have something to say.
  const side = item.platform === "imessage" && lead !== "off" && !props.unconfirmed;
  const name = draftRecipient(item).short || item.recipientName || item.recipientAddress;
  return (
    <div className="px-3 pt-1.5 pb-2">
      <div
        className={cn(
          "min-w-0 rounded-xl border border-foreground/16 bg-background/65 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/20 focus-within:ring-inset dark:border-white/20 dark:bg-white/4",
          side && "@sm/draft:grid @sm/draft:grid-cols-[minmax(0,1fr)_auto] @sm/draft:items-end",
        )}
      >
        <div className="min-w-0 px-3 py-2.5">
          <textarea
            aria-label={m(msg`Message to ${{ name: item.recipientName || item.recipientAddress }}`)}
            placeholder={m(msg`Message ${{ name }}`)}
            dir="auto"
            rows={1}
            value={draft.text}
            readOnly={draft.disabled}
            onChange={(event) => draft.setText(event.currentTarget.value)}
            onKeyDown={draft.onKeyDown}
            className={cn(
              FIELD,
              "min-w-0 leading-5.5 whitespace-pre-wrap wrap-anywhere",
              !props.onComposer
                ? "max-h-[40dvh]"
                : mail
                  ? "max-h-[5lh] @max-sm/draft:max-h-[3lh]"
                  : "max-h-[min(8rem,13dvh)]",
            )}
          />
          {item.attachments.length > 0 && (
            <div className="mt-1">
              <DraftFiles names={item.attachments} />
            </div>
          )}
        </div>
        <DraftActions {...props} side={side} />
      </div>
    </div>
  );
}

function Notice({
  urgent,
  action,
  children,
}: {
  readonly urgent?: boolean;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  const Glyph = urgent ? CircleAlertIcon : InfoIcon;
  return (
    <div
      role={urgent ? "alert" : "status"}
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 px-4 pt-2 pb-1 text-sm leading-5 wrap-anywhere",
        action && "@sm/draft:grid-cols-[auto_minmax(0,1fr)_auto]",
        urgent ? "font-medium text-destructive-foreground" : "text-muted-foreground",
      )}
    >
      <Glyph aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
      {action && <div className="@max-sm/draft:col-start-2">{action}</div>}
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
      {draft.isBehind ? (
        <Notice
          action={
            <Button size="xs" variant="outline" disabled={draft.disabled} onClick={draft.undo}>
              <T>Use the new version</T>
            </Button>
          }
        >
          <T>This message changed while you were editing. You see your own text.</T>
        </Notice>
      ) : null}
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
  side,
  item,
  onComposer,
  unconfirmed,
  lead = "filled",
  draft,
}: CommaDraftProps & { readonly draft: CommaDraftControls; readonly side: boolean }) {
  const gt = useGT();
  const { disabled } = draft;
  const { short } = draftRecipient(item);
  const recipient = draft.editableEmail ? draft.sendTarget : short;
  return (
    <div
      className={cn(
        "flex items-center justify-end gap-1 px-2 pb-1.5",
        side && "@sm/draft:py-1.5 @sm/draft:ps-0",
        (unconfirmed || lead === "off") &&
          "@max-sm/draft:flex-wrap @max-sm/draft:[&>[role=status]]:order-first @max-sm/draft:[&>[role=status]]:w-full @max-sm/draft:[&>[role=status]]:text-end",
      )}
    >
      {draft.edited && !draft.isBehind ? (
        <Button
          size="sm"
          variant="ghost-muted"
          className="me-auto"
          aria-label={gt`Undo edits`}
          disabled={disabled}
          onClick={draft.undo}
        >
          <Undo2Icon aria-hidden />
          <span className={side ? "hidden" : "@max-md/draft:hidden"}>
            <T>Undo edits</T>
          </span>
        </Button>
      ) : null}
      {onComposer && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`Discard`}
                disabled={disabled}
                onClick={onComposer.onDiscard}
              />
            }
          >
            <Trash2Icon aria-hidden />
          </TooltipTrigger>
          <TooltipPopup>
            <T>Discard</T>
          </TooltipPopup>
        </Tooltip>
      )}
      {unconfirmed ? (
        // In place of Send, so that no second press can send it twice.
        <>
          <span role="status" className="px-1.5 text-sm text-destructive-foreground">
            {gt`Not confirmed`}
          </span>
          <Button variant="outline" disabled={disabled} onClick={unconfirmed.onRelease}>
            {gt`It was not sent`}
          </Button>
        </>
      ) : (
        <>
          <ItemActionHint lead={lead} />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={lead === "filled" ? "default" : "outline"}
                  className="min-w-0 shrink"
                  disabled={!draft.canSend}
                  onClick={draft.send}
                />
              }
            >
              <span className="truncate">
                {draft.failed ? (
                  <T>Try again</T>
                ) : startsNewChat(item) ? (
                  <T>Send in new chat</T>
                ) : (
                  <>
                    <T>Send</T>
                    {recipient && (
                      <span className="sr-only">
                        {" "}
                        <T>to</T> {recipient}
                      </span>
                    )}
                  </>
                )}
              </span>
              <SendIcon aria-hidden className={cn(startsNewChat(item) && "@max-sm/draft:hidden")} />
            </TooltipTrigger>
            <TooltipPopup>{gt`Send (⌘↵)`}</TooltipPopup>
          </Tooltip>
        </>
      )}
    </div>
  );
}
