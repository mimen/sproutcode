// fork: comma-drafts. What a draft card knows and can do, with nothing about how it looks.
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { useAtomValue } from "@effect/atom-react";
import {
  emailAddressListsEqual,
  emailDraftLinkInfo,
  emailDraftSendTarget,
  formatEmailAddressList,
  isEditableEmailDraft,
  shouldSkipCommaConversation,
  validateEmailDraftRecipients,
} from "@t3tools/client-runtime/state/fork-bots";
import { commaDraftErrorMessage } from "@t3tools/client-runtime/state/fork-inbox-actions";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { msg, useMessages } from "gt-react";
import { type FocusEvent, type KeyboardEvent, type ReactNode, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { refreshForkInbox } from "../../state/forkInbox";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  commaDraftEdit,
  commaDraftKey,
  editCommaDraft,
  keepCommaDraftOriginal,
  undoCommaDraftEdit,
  useCommaDraftEdits,
} from "./commaDraftEdits";
import { snoozedDraftUntil } from "./ForkInboxSnooze.logic";

export type CommaDraftItem = Extract<OrchestrationV2TurnItem, { readonly type: "comma_draft" }>;

export interface CommaDraftProps {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  /** Takes the send, for a page that lets the user undo it and has its own snooze and dismiss. */
  readonly onSend?: ((action: ForkCommaDraftAction) => void) | undefined;
  /** The other thread that shows it, where this card is. */
  readonly answeredIn?: ThreadId | undefined;
  /** Something was done to it, for a page that has to read it again. */
  readonly onActed?: (() => void) | undefined;
  /** Flat on a thread's composer, where it scrolls between a header and its buttons. */
  readonly onComposer?:
    | {
        /** What is said about it, above the message. */
        readonly above: ReactNode;
        readonly onDiscard: () => void;
      }
    | undefined;
  /** How its send button stands beside a reply box on the same page. */
  readonly lead?: ForkItemLead | undefined;
  /** Its bot is rewriting it. */
  readonly held?: boolean | undefined;
}

export function useCommaDraft(props: CommaDraftProps) {
  const { item, onSend } = props;
  const m = useMessages();
  const now = `${useNowMinute()}Z`;
  const act = useAtomCommand(serverEnvironment.actOnCommaDraft, {
    label: "act on comma draft",
    reportFailure: false,
  });
  const canAct = useAtomValue(
    serverEnvironment.actOnCommaDraft.permissionAtom(props.environmentId),
  );
  const { edits, originals } = useCommaDraftEdits();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editedInComma, setEditedInComma] = useState(false);
  // Two clicks can land before a render.
  const inFlight = useRef(false);
  const source = {
    environmentId: props.environmentId,
    threadId: item.threadId,
    turnItemId: item.id,
    version: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
    text: item.text,
    recipientAddress: item.recipientAddress,
    platform: item.platform,
    subject: item.subject,
    to: item.to,
    cc: item.cc,
  };
  const editableEmail = isEditableEmailDraft(item);
  const edit = commaDraftEdit(edits, source);
  const { text } = edit;
  const subject = edit.subject ?? item.subject ?? "";
  const toText = edit.toText ?? formatEmailAddressList(item.to);
  const ccText = edit.ccText ?? formatEmailAddressList(item.cc);
  const recipientValidation = editableEmail ? validateEmailDraftRecipients(toText, ccText) : null;
  const linkInfo = emailDraftLinkInfo(item);
  const skipConversation = shouldSkipCommaConversation(item);
  /** What the agent wrote, which a save has replaced in Comma. */
  const original = originals.get(commaDraftKey(source)) ?? item.text;
  const disabled = busy || !canAct || props.held === true;
  const recipientsChanged =
    editableEmail &&
    recipientValidation !== null &&
    (!emailAddressListsEqual(recipientValidation.to, item.to) ||
      !emailAddressListsEqual(recipientValidation.cc, item.cc));
  const canSend =
    !disabled &&
    props.lead !== "off" &&
    text.trim().length > 0 &&
    (!editableEmail || recipientValidation?.ok === true);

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
        ...(props.answeredIn ? { forkAnsweredIn: props.answeredIn } : {}),
      },
    }).finally(() => {
      inFlight.current = false;
      setBusy(false);
    });
    props.onActed?.();
    if (result._tag === "Success") {
      if (action.type === "save" && result.value.outcome === "saved" && result.value.savedVersion) {
        const { edits, originals } = useCommaDraftEdits.getState();
        const previous = commaDraftEdit(edits, source);
        const next = {
          ...source,
          text: action.text,
          ...(action.subject !== undefined ? { subject: action.subject } : {}),
          ...(action.to !== undefined ? { to: action.to } : {}),
          ...(action.cc !== undefined ? { cc: action.cc } : {}),
          version: result.value.savedVersion,
        };
        if (
          (previous.subject !== undefined ||
            previous.toText !== undefined ||
            previous.ccText !== undefined) &&
          !edits.has(commaDraftKey(next))
        ) {
          editCommaDraft(next, {
            ...(previous.subject !== undefined ? { subject: previous.subject } : {}),
            ...(previous.toText !== undefined ? { toText: previous.toText } : {}),
            ...(previous.ccText !== undefined ? { ccText: previous.ccText } : {}),
          });
        }
        keepCommaDraftOriginal(next, originals.get(commaDraftKey(source)) ?? item.text);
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

  const send = () => {
    if (!canSend) return;
    const action: ForkCommaDraftAction = {
      type: "send" as const,
      text,
      seenMovedAt: item.moved?.at ?? null,
      ...(item.subject !== undefined && subject !== item.subject ? { subject } : {}),
      ...(editableEmail && recipientValidation?.ok
        ? { to: [...recipientValidation.to], cc: [...recipientValidation.cc] }
        : {}),
    };
    if (onSend) onSend(action);
    else void run(action);
  };

  const buildSaveAction = (): ForkCommaDraftAction | null => {
    if (text.trim().length === 0) return null;
    if (editableEmail) {
      if (!recipientValidation?.ok) return null;
      const changed = text !== item.text || subject !== (item.subject ?? "") || recipientsChanged;
      if (!changed) return null;
      return {
        type: "save",
        text,
        ...(item.subject !== undefined ? { subject } : {}),
        to: [...recipientValidation.to],
        cc: [...recipientValidation.cc],
      };
    }
    return text !== item.text ? { type: "save", text } : null;
  };

  return {
    text,
    /** Null for a message that has no subject line. */
    subject: item.subject === undefined ? null : subject,
    editableEmail,
    toText,
    ccText,
    recipientValidation,
    sendTarget:
      editableEmail && recipientValidation ? emailDraftSendTarget(recipientValidation.to) : null,
    linkInfo,
    skipConversation,
    edited: text !== original || subject !== (item.subject ?? "") || recipientsChanged,
    failed: item.draftDelivery?.state === "failed",
    snoozedUntil: snoozedDraftUntil(item, Date.parse(now)),
    now,
    editedInComma,
    error,
    disabled,
    canSend,
    setText: (next: string) => editCommaDraft(source, { text: next }),
    setSubject: (next: string) => editCommaDraft(source, { subject: next }),
    setToText: (next: string) => editCommaDraft(source, { toText: next }),
    setCcText: (next: string) => editCommaDraft(source, { ccText: next }),
    /** For editable fields. Moving within the card, or to nothing worth keeping, saves nothing. */
    onBlur: (event: FocusEvent<HTMLElement>) => {
      // On an Inbox page, Send/Dismiss/Snooze can follow immediately; blur-saving bumps draftUpdatedAt first.
      if (onSend) return;
      if (event.currentTarget.closest("section")?.contains(event.relatedTarget)) return;
      const saveAction = buildSaveAction();
      if (saveAction !== null) void run(saveAction);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        send();
      }
    },
    undo: () => {
      // A page saves nothing on its own, so there the agent's words wait for the send like any edit.
      if (undoCommaDraftEdit(source, original) && !onSend)
        void run({
          type: "save",
          text: original,
          ...(item.subject !== undefined ? { subject: item.subject } : {}),
          ...(editableEmail ? { to: [...(item.to ?? [])], cc: [...(item.cc ?? [])] } : {}),
        });
    },
    send,
    snooze: (until: string | null) => void run({ type: "snooze", snoozedUntil: until }),
    discard: () => void run({ type: "discard" }),
    restore: () => void run({ type: "restore" }),
  };
}

export type CommaDraftControls = ReturnType<typeof useCommaDraft>;
