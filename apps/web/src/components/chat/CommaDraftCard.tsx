// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
// State and actions live in useCommaDraft and useCommaConversation; everything here only draws them.
import {
  commaDraftFailureLine,
  commaDraftMovedLine,
} from "@t3tools/client-runtime/state/fork-bots";
import { draftRecipient } from "@t3tools/client-runtime/state/fork-draft-people";
import { T, msg, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CircleAlertIcon,
  InfoIcon,
  PencilIcon,
  SendIcon,
  Undo2Icon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { ItemActionHint } from "../inbox/ItemAction";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerBanner } from "./ComposerBanner";
import { CommaClosedDraft } from "./CommaClosedDraft";
import { COMMA_DRAFT_ICON, CommaDraftRecipient, startsNewChat } from "./CommaDraftRecipient";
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
          {draft.editableEmail ? (
            <div className="flex items-center gap-2 text-sm font-medium">
              <COMMA_DRAFT_ICON.gmail aria-hidden className="size-4" />
              <T>Gmail</T>
            </div>
          ) : (
            <CommaDraftRecipient item={item} wrap />
          )}
        </div>
      )}
      <DraftScroll onComposer={!!props.onComposer}>
        {props.onComposer?.above}
        {startsNewChat(item) ? (
          <NewChatRecipients item={item} />
        ) : (
          !draft.failed &&
          !draft.skipConversation && (
            <ForkDraftConversation environmentId={environmentId} item={item} />
          )
        )}
        {draft.editableEmail && <EmailHeader item={item} draft={draft} />}
        <DraftFields item={item} draft={draft} />
        <DraftNotices item={item} draft={draft} />
      </DraftScroll>
      <DraftActions {...props} draft={draft} />
    </section>
  );
}

/** All of the message but its buttons, which stay in view however long it is. */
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

function DraftExternalLink({ draft }: { readonly draft: CommaDraftControls }) {
  const gt = useGT();
  if (!draft.linkInfo) return null;
  const label =
    draft.linkInfo.customLabel ??
    (draft.linkInfo.kind === "gmail" ? gt`Open in Gmail` : gt`Open in Comma`);
  return (
    <span className="-my-1 -mr-1.5 flex shrink-0 self-center">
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

function NewChatRecipients({ item }: { readonly item: CommaDraftItem }) {
  const recipients = item.recipients?.length
    ? item.recipients
    : [{ name: item.recipientName, address: item.recipientAddress }];
  return (
    <ul className="grid grid-cols-[fit-content(45%)_minmax(0,1fr)] gap-x-3 gap-y-1 px-4 pb-2 text-sm wrap-anywhere">
      {recipients.map(({ name, address }) => (
        <li key={address} className="col-span-full grid grid-cols-subgrid">
          {name && name !== address ? (
            <>
              <bdi className="font-medium">{name}</bdi>
              <bdi className="text-muted-foreground tabular-nums">{address}</bdi>
            </>
          ) : (
            <bdi className="col-span-full tabular-nums">{address}</bdi>
          )}
        </li>
      ))}
    </ul>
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
      {item.fromAccount ? (
        <div className={HEAD}>
          <span className={HEAD_LABEL}>
            <T context="email sender account">From</T>
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm leading-7 text-muted-foreground">
            <bdi className="min-w-0 wrap-anywhere">{item.fromAccount}</bdi>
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

function DraftFields({
  item,
  draft,
}: {
  readonly item: CommaDraftItem;
  readonly draft: CommaDraftControls;
}) {
  const gt = useGT();
  const m = useMessages();
  const bubbles = item.platform === "imessage";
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
      <div className="px-4 py-1">
        <div
          className={cn(
            bubbles
              ? "ml-auto grid w-fit min-w-[min(12rem,100%)] max-w-[82%] rounded-2xl rounded-br-md bg-primary/6 px-3 py-2 ring-1 ring-primary/25 ring-inset focus-within:ring-2 focus-within:ring-ring/60 dark:bg-primary/12 @max-sm/draft:max-w-[94%]"
              : "border-t border-foreground/8 pt-2 focus-within:border-ring dark:border-white/10",
          )}
        >
          <div className="mb-0.5 flex items-center justify-between gap-3">
            <span className="flex items-center gap-1 text-xs font-medium text-info-foreground">
              <PencilIcon aria-hidden className="size-3" />
              <T>Draft</T>
            </span>
            {!startsNewChat(item) && !draft.editableEmail && <DraftExternalLink draft={draft} />}
          </div>
          <textarea
            aria-label={m(msg`Message to ${{ name: item.recipientName || item.recipientAddress }}`)}
            dir="auto"
            rows={1}
            value={draft.text}
            readOnly={draft.disabled}
            onChange={(event) => draft.setText(event.currentTarget.value)}
            onKeyDown={draft.onKeyDown}
            className={cn(FIELD, "min-w-0 leading-5.5 whitespace-pre-wrap wrap-anywhere")}
          />
          {item.attachments.length > 0 && (
            <div className="mt-1">
              <DraftFiles names={item.attachments} />
            </div>
          )}
        </div>
      </div>
    </>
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
  item,
  onComposer,
  unconfirmed,
  lead = "filled",
  draft,
}: CommaDraftProps & { readonly draft: CommaDraftControls }) {
  const gt = useGT();
  const { disabled } = draft;
  const { isGroup, short } = draftRecipient(item);
  const recipient = draft.editableEmail ? draft.sendTarget : short;
  const namedGroup = isGroup && recipient && !recipient.includes(",") ? recipient : null;
  return (
    <div
      className={cn(
        "flex items-center justify-end gap-1 px-4 pt-1 pb-2",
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
          <span className="@max-md/draft:hidden">
            <T>Undo edits</T>
          </span>
        </Button>
      ) : null}
      {onComposer && (
        <Button
          size="sm-touch"
          variant="ghost-muted"
          disabled={disabled}
          onClick={onComposer.onDiscard}
        >
          <T>Discard</T>
        </Button>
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
                  size={namedGroup ? "sm-touch" : "default"}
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
                ) : namedGroup ? (
                  gt`Send to ${{ name: namedGroup }}`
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
              <SendIcon aria-hidden className={cn(namedGroup && "@max-sm/draft:hidden")} />
            </TooltipTrigger>
            <TooltipPopup>{gt`Send (⌘↵)`}</TooltipPopup>
          </Tooltip>
        </>
      )}
    </div>
  );
}
