// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
import { useAtomValue } from "@effect/atom-react";
import {
  commaDraftFailureLine,
  commaDraftMovedLine,
} from "@t3tools/client-runtime/state/fork-bots";
import { forkInboxBefore, forkInboxTint } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  ForkCommaDraftAction,
  ForkCommaDraftPlatform,
} from "@t3tools/contracts/forkCommaDrafts";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotDraft } from "@t3tools/contracts/forkBotQuestions";
import { T, msg, useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  ArrowUpRightIcon,
  ClockIcon,
  PencilIcon,
  SendIcon,
  Undo2Icon,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { GmailIcon, type Icon, IMessageIcon, SlackIcon } from "../Icons";
import { commaDraftErrorMessage } from "@t3tools/client-runtime/state/fork-inbox-actions";
import { refreshForkInbox } from "../../state/forkInbox";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { snoozeWakeLabel } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { CommaClosedDraft, type CommaDraftItem, DraftRecipient } from "./CommaClosedDraft";
import {
  type CommaDraftSource,
  commaDraftEdit,
  commaDraftKey,
  editCommaDraft,
  keepCommaDraftOriginal,
  undoCommaDraftEdit,
  useCommaDraftEdits,
} from "./commaDraftEdits";
import {
  DraftFiles,
  firstName,
  ForkDraftConversation,
  type ForkConversationDraft,
} from "./ForkDraftConversation";
import { SnoozeMenu } from "./ForkInboxSnooze";
import { snoozedDraftUntil } from "./ForkInboxSnooze.logic";

export const COMMA_DRAFT_ICON: Record<ForkCommaDraftPlatform, Icon> = {
  imessage: IMessageIcon,
  gmail: GmailIcon,
  slack: SlackIcon,
};

/** What an open draft's last send or its conversation did since it was written. */
function CommaDraftNotes({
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

export interface CommaDraftPage {
  readonly send: (action: ForkCommaDraftAction) => void;
  readonly snooze: (until: string | null) => void;
  readonly discard: () => void;
}

export function CommaDraftCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  /** Takes the card's buttons, for a page that lets the user undo them and moves on by itself. */
  readonly page?: CommaDraftPage | undefined;
  /** Its bot is rewriting it. */
  readonly held?: boolean | undefined;
}) {
  const { item } = props;
  const m = useMessages();
  const act = useAtomCommand(serverEnvironment.actOnCommaDraft, {
    label: "act on comma draft",
    reportFailure: false,
  });
  const canAct = useAtomValue(
    serverEnvironment.actOnCommaDraft.permissionAtom(props.environmentId),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editedInComma, setEditedInComma] = useState(false);
  // Two clicks can land before a render.
  const inFlight = useRef(false);
  const Icon = COMMA_DRAFT_ICON[item.platform];
  const draft = {
    environmentId: props.environmentId,
    threadId: item.threadId,
    turnItemId: item.id,
    conversationId: item.conversationId,
    version: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
    text: item.text,
    recipientAddress: item.recipientAddress,
    platform: item.platform,
    subject: item.subject,
    moved: item.moved,
  };

  const run = async (action: ForkCommaDraftAction) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const result = await act({
      environmentId: props.environmentId,
      input: {
        threadId: item.threadId,
        turnItemId: item.id,
        expected: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
        action,
      },
    }).finally(() => {
      inFlight.current = false;
      setBusy(false);
    });
    if (result._tag === "Success") {
      if (action.type === "save" && result.value.outcome === "saved" && result.value.savedVersion) {
        const { edits, originals } = useCommaDraftEdits.getState();
        const previous = commaDraftEdit(edits, draft);
        const next = { ...draft, text: action.text, version: result.value.savedVersion };
        if (previous.subject !== undefined && !edits.has(commaDraftKey(next)))
          editCommaDraft(next, { subject: previous.subject });
        keepCommaDraftOriginal(next, originals.get(commaDraftKey(draft)) ?? item.text);
      }
      if (action.type === "snooze" && result.value.outcome === "snoozed") {
        void refreshForkInbox(props.environmentId);
      }
      setEditedInComma(result.value.outcome === "changed" && result.value.moved === undefined);
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    setError(
      commaDraftErrorMessage(squashAtomCommandFailure(result)) ??
        m(msg("Could not reach Comma. Try again.")),
    );
  };

  if (item.draftStatus !== "open" || item.forkSettledAs !== undefined) {
    return (
      <CommaClosedDraft
        environmentId={props.environmentId}
        item={item}
        Icon={Icon}
        disabled={busy || !canAct}
        error={error}
        onAction={run}
      />
    );
  }

  return (
    <OpenDraft
      item={item}
      draft={draft}
      Icon={Icon}
      busy={busy || props.held === true}
      canAct={canAct}
      error={error}
      editedInComma={editedInComma}
      onAction={run}
      page={props.page}
    />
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

/** A person by first name, or a channel. A group, number or address stays out of the button. */
function shortRecipient(name: string) {
  if (/^#[\w-]{1,24}$/.test(name)) return name;
  if (name.includes(",")) return null;
  const first = firstName(name);
  return /^\p{L}[\p{L}'’.-]{0,19}$/u.test(first) ? first : null;
}

function OpenDraft(props: {
  readonly item: CommaDraftItem;
  readonly draft: CommaDraftSource & ForkConversationDraft;
  readonly Icon: Icon;
  readonly busy: boolean;
  readonly canAct: boolean;
  readonly error: string | null;
  readonly editedInComma: boolean;
  readonly onAction: (action: ForkCommaDraftAction) => Promise<void>;
  readonly page: CommaDraftPage | undefined;
}) {
  const { item, page } = props;
  const gt = useGT();
  const m = useMessages();
  const now = `${useNowMinute()}Z`;
  const snoozedUntil = snoozedDraftUntil(item, Date.parse(now));
  const draft = props.draft;
  const { edits, originals } = useCommaDraftEdits();
  const edit = commaDraftEdit(edits, draft);
  const original = originals.get(commaDraftKey(draft)) ?? item.text;
  const { text } = edit;
  const subject = edit.subject ?? item.subject ?? "";
  const disabled = props.busy || !props.canAct;
  const failed = item.draftDelivery?.state === "failed";
  const canSend = !disabled && text.trim().length > 0;
  const recipient = shortRecipient(item.recipientName);
  const before = forkInboxBefore(item)?.text ?? null;
  const edited = text !== original || subject !== (item.subject ?? "");

  const send = () => {
    if (!canSend) return;
    const action = {
      type: "send" as const,
      text,
      seenMovedAt: item.moved?.at ?? null,
      ...(item.subject !== undefined && subject !== item.subject ? { subject } : {}),
    };
    if (page) page.send(action);
    else void props.onAction(action);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      send();
    }
  };

  const undo = () => {
    // A page saves nothing on its own, so there the agent's words wait for the send like any edit.
    if (undoCommaDraftEdit(draft, original) && !page)
      void props.onAction({ type: "save", text: original });
  };
  const snooze = (until: string | null) => {
    if (page) page.snooze(until);
    else void props.onAction({ type: "snooze", snoozedUntil: until });
  };
  const discard = () => {
    if (page) page.discard();
    else void props.onAction({ type: "discard" });
  };

  return (
    <section
      data-v2-item-type={item.type}
      aria-label={m(msg`Draft to ${{ name: item.recipientName }}`)}
      className="@container/draft min-w-0 rounded-2xl border border-primary/25 bg-card shadow-sm shadow-primary/8 dark:border-primary/50"
    >
      <div className="flex min-w-0 items-center gap-3 px-4 py-3">
        <DraftRecipient item={item} Icon={props.Icon} />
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
      {/* Comma shows a conversation beside a draft, and sending took this one. */}
      {failed ? null : <ForkDraftConversation draft={draft} />}
      <div className="flex min-w-0 flex-col gap-2 rounded-b-2xl border-t border-primary/10 bg-primary/4 p-3">
        {item.subject !== undefined ? (
          <DraftField label={gt`Subject`}>
            <input
              aria-label={gt`Subject`}
              dir="auto"
              value={subject}
              disabled={disabled}
              onChange={(event) => editCommaDraft(draft, { subject: event.currentTarget.value })}
              onKeyDown={onKeyDown}
              className="block w-full bg-transparent px-3 pt-0.5 pb-1.5 text-base leading-6 font-medium outline-none sm:text-sm sm:leading-5.5"
            />
          </DraftField>
        ) : null}
        <DraftField label={gt`Message`}>
          <span className="relative block">
            {before !== null && text === item.text ? (
              <DraftTint before={before} text={text} />
            ) : null}
            <textarea
              aria-label={m(msg`Message to ${{ name: item.recipientName }}`)}
              dir="auto"
              value={text}
              disabled={disabled}
              onChange={(event) => editCommaDraft(draft, { text: event.currentTarget.value })}
              onBlur={(event) => {
                // On an Inbox page, Send/Dismiss/Snooze can follow immediately; blur-saving bumps draftUpdatedAt first.
                if (page) return;
                if (event.currentTarget.closest("section")?.contains(event.relatedTarget)) return;
                if (text !== item.text && text.trim().length > 0) {
                  void props.onAction({ type: "save", text });
                }
              }}
              onKeyDown={onKeyDown}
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
        <CommaDraftNotes draft={item} />
        {props.error !== null ? (
          <p role="alert" className="text-xs text-destructive">
            {props.error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
          <div className="me-auto flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            {edited ? (
              <Button size="sm" variant="ghost-muted" disabled={disabled} onClick={undo}>
                <Undo2Icon aria-hidden />
                <T>Undo edits</T>
              </Button>
            ) : null}
            {props.editedInComma ? (
              <T>Edited in Comma</T>
            ) : snoozedUntil ? (
              <>
                <ClockIcon aria-hidden className="ms-1 size-3" />
                {snoozeWakeLabel(snoozedUntil, { now }, m)}
                <Button
                  size="xs"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => snooze(null)}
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
              environmentId={draft.environmentId}
              disabled={disabled}
              snooze={snooze}
            />
          )}
          <Button size="sm" variant="outline" disabled={disabled} onClick={discard}>
            <T>Discard</T>
          </Button>
          <Button size="sm" title={m(msg("Send (⌘↵)"))} disabled={!canSend} onClick={send}>
            {failed ? (
              <T>Try again</T>
            ) : recipient ? (
              m(msg`Send to ${{ name: recipient }}`)
            ) : (
              <T>Send</T>
            )}
            <SendIcon aria-hidden />
          </Button>
        </div>
      </div>
    </section>
  );
}
