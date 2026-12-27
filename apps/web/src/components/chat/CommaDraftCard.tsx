// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
// State and actions live in useCommaDraft and useCommaConversation; everything here only draws them.
import {
  commaDraftFailureLine,
  commaDraftMovedLine,
} from "@t3tools/client-runtime/state/fork-bots";
import { forkInboxTint } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotDraft } from "@t3tools/contracts/forkBotQuestions";
import type { ForkCommaDraftPlatform } from "@t3tools/contracts/forkCommaDrafts";
import { T, msg, useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  ArrowUpRightIcon,
  ClockIcon,
  PencilIcon,
  SendIcon,
  Undo2Icon,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { GmailIcon, type Icon, IMessageIcon, SlackIcon } from "../Icons";
import { snoozeWakeLabel } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { CommaClosedDraft, DraftRecipient } from "./CommaClosedDraft";
import { DraftFiles, firstName, ForkDraftConversation } from "./ForkDraftConversation";
import { SnoozeMenu } from "./ForkInboxSnooze";
import {
  type CommaDraftControls,
  type CommaDraftItem,
  type CommaDraftPage,
  useCommaDraft,
} from "./useCommaDraft";

export const COMMA_DRAFT_ICON: Record<ForkCommaDraftPlatform, Icon> = {
  imessage: IMessageIcon,
  gmail: GmailIcon,
  slack: SlackIcon,
};

export function CommaDraftCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  readonly page?: CommaDraftPage | undefined;
  /** Its bot is rewriting it. */
  readonly held?: boolean | undefined;
}) {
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
      className="@container/draft min-w-0 rounded-2xl border border-primary/25 bg-card shadow-sm shadow-primary/8 dark:border-primary/50"
    >
      <DraftHeader item={item} Icon={Icon} />
      {/* Comma shows a conversation beside a draft, and sending took this one. */}
      {draft.failed ? null : <ForkDraftConversation environmentId={environmentId} item={item} />}
      <div className="flex min-w-0 flex-col gap-2 rounded-b-2xl border-t border-primary/10 bg-primary/4 p-3">
        <DraftFields item={item} draft={draft} />
        <DraftNotes draft={item} />
        {draft.error !== null ? (
          <p role="alert" className="text-xs text-destructive">
            {draft.error}
          </p>
        ) : null}
        <DraftActions environmentId={environmentId} item={item} draft={draft} />
      </div>
    </section>
  );
}

function DraftHeader({ item, Icon }: { item: CommaDraftItem; Icon: Icon }) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-4 py-3">
      <DraftRecipient item={item} Icon={Icon} />
      <Button
        size="xs"
        variant="ghost-muted"
        render={<a href={item.url} target="_blank" rel="noopener noreferrer" />}
      >
        <span className="max-sm:sr-only">
          <T>Open in Comma</T>
        </span>
        <ArrowUpRightIcon aria-hidden />
      </Button>
    </div>
  );
}

/** A labelled box that is plainly a text field. */
function DraftField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="group/field block cursor-text rounded-lg border border-input bg-card shadow-xs/5 ring-ring/24 transition-shadow hover:border-ring/50 has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-inset has-disabled:cursor-default has-disabled:opacity-64 dark:bg-input/32">
      <span className="flex items-center justify-between px-3 pt-1.5 text-xs leading-4 text-muted-foreground">
        {label}
        <PencilIcon
          aria-hidden
          className="size-3 group-has-focus-visible/field:text-info-foreground"
        />
      </span>
      {children}
    </label>
  );
}

const MESSAGE_TEXT =
  "px-3 pt-0.5 pb-2.5 text-base leading-6 whitespace-pre-wrap wrap-anywhere sm:text-sm sm:leading-5.5";

/** The words of the text box again, unseen, with a tint under the new ones. A text box has no marks. */
function DraftTint({ before, text }: { before: string; text: string }) {
  return (
    <span
      aria-hidden
      dir="auto"
      data-draft-tint
      className={cn("pointer-events-none absolute inset-0 block text-transparent", MESSAGE_TEXT)}
    >
      {forkInboxTint(before, text).map(({ at, text: words, fresh }) =>
        fresh ? (
          <mark
            key={at}
            className="rounded-xs bg-info/16 box-decoration-clone py-0.5 text-transparent dark:bg-info/28"
          >
            {words}
          </mark>
        ) : (
          <span key={at}>{words}</span>
        ),
      )}
    </span>
  );
}

function DraftFields({ item, draft }: { item: CommaDraftItem; draft: CommaDraftControls }) {
  const gt = useGT();
  const m = useMessages();
  return (
    <>
      {draft.subject !== null ? (
        <DraftField label={gt`Subject`}>
          <input
            aria-label={gt`Subject`}
            dir="auto"
            value={draft.subject}
            disabled={draft.disabled}
            onChange={(event) => draft.setSubject(event.currentTarget.value)}
            onKeyDown={draft.onKeyDown}
            className="block w-full bg-transparent px-3 pt-0.5 pb-1.5 text-base leading-6 font-medium outline-none sm:text-sm sm:leading-5.5"
          />
        </DraftField>
      ) : null}
      <DraftField label={gt`Message`}>
        <span className="relative block">
          {draft.before !== null ? <DraftTint before={draft.before} text={draft.text} /> : null}
          <textarea
            aria-label={m(msg`Message to ${{ name: item.recipientName }}`)}
            dir="auto"
            value={draft.text}
            disabled={draft.disabled}
            onChange={(event) => draft.setText(event.currentTarget.value)}
            onBlur={draft.onBlur}
            onKeyDown={draft.onKeyDown}
            className={cn(
              "relative block field-sizing-content min-h-14 w-full resize-none bg-transparent outline-none",
              MESSAGE_TEXT,
            )}
          />
        </span>
        {item.attachments.length > 0 ? (
          <span className="block px-3 pb-3">
            <DraftFiles names={item.attachments} />
          </span>
        ) : null}
      </DraftField>
    </>
  );
}

/** What an open draft's last send or its conversation did since it was written. */
function DraftNotes({
  draft,
}: {
  readonly draft: Pick<ForkBotDraft, "draftDelivery" | "moved" | "platform">;
}) {
  const m = useMessages();
  const failure = commaDraftFailureLine(draft, m);
  const moved = commaDraftMovedLine(draft.moved, m);
  return (
    <>
      {failure !== null ? (
        <Tooltip>
          <TooltipTrigger
            render={<p role="status" className="self-start text-xs text-destructive" />}
          >
            {failure}
          </TooltipTrigger>
          {draft.draftDelivery?.reason ? (
            <TooltipPopup>{draft.draftDelivery.reason}</TooltipPopup>
          ) : null}
        </Tooltip>
      ) : null}
      {moved !== null ? (
        <p role="status" className="wrap-anywhere text-xs text-muted-foreground">
          {moved}
        </p>
      ) : null}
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
  draft,
}: {
  environmentId: EnvironmentId;
  item: CommaDraftItem;
  draft: CommaDraftControls;
}) {
  const m = useMessages();
  const { disabled, snoozedUntil } = draft;
  const recipient = shortRecipient(item.recipientName);
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
      <div className="me-auto flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
        {draft.edited ? (
          <Button size="sm" variant="ghost-muted" disabled={disabled} onClick={draft.undo}>
            <Undo2Icon aria-hidden />
            <T>Undo edits</T>
          </Button>
        ) : null}
        {draft.editedInComma ? (
          <T>Edited in Comma</T>
        ) : snoozedUntil ? (
          <>
            <ClockIcon aria-hidden className="ms-1 size-3" />
            {snoozeWakeLabel(snoozedUntil, { now: draft.now }, m)}
            <Button
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => draft.snooze(null)}
            >
              <AlarmClockOffIcon />
              <T>Wake</T>
            </Button>
          </>
        ) : null}
      </div>
      {snoozedUntil ? null : (
        <SnoozeMenu
          size="sm"
          environmentId={environmentId}
          disabled={disabled}
          snooze={draft.snooze}
        />
      )}
      <Button size="sm" variant="outline" disabled={disabled} onClick={draft.discard}>
        <T>Discard</T>
      </Button>
      <Button size="sm" title={m(msg("Send (⌘↵)"))} disabled={!draft.canSend} onClick={draft.send}>
        {draft.failed ? (
          <T>Try again</T>
        ) : recipient ? (
          m(msg`Send to ${{ name: recipient }}`)
        ) : (
          <T>Send</T>
        )}
        <SendIcon aria-hidden />
      </Button>
    </div>
  );
}
