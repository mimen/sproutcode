// fork: comma-drafts. What a draft card knows and can do, with nothing about how it looks.
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { useAtomValue } from "@effect/atom-react";
import {
  emailDraftSendTarget,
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
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  commaDraftEdit,
  commaDraftSource,
  dropCommaDraftEdit,
  editCommaDraft,
  useCommaDraftEdits,
} from "./commaDraftEdits";

export type CommaDraftItem = Extract<OrchestrationV2TurnItem, { readonly type: "comma_draft" }>;

export interface CommaDraftProps {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  /** Takes the send of an open one, which the user can undo for a moment. */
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
        /** The conversation starts as its last message, where there is no room for more. */
        readonly isFolded?: boolean;
        readonly onDiscard: () => void;
      }
    | undefined;
  /** How its send button stands beside a reply box on the same page. */
  readonly lead?: ForkItemLead | undefined;
  /** Nobody can tell whether it went out. Nothing sends it until the user says that it did not. */
  readonly unconfirmed?: { readonly onRelease: () => void } | undefined;
  /** Its bot is rewriting it. */
  readonly held?: boolean | undefined;
}

export function useCommaDraft(props: CommaDraftProps) {
  const { item, onSend } = props;
  const m = useMessages();
  const act = useAtomCommand(serverEnvironment.actOnCommaDraft, {
    label: "act on comma draft",
    reportFailure: false,
  });
  const canAct = useAtomValue(
    serverEnvironment.actOnCommaDraft.permissionAtom(props.environmentId),
  );
  const edits = useCommaDraftEdits((state) => state.edits);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editedInComma, setEditedInComma] = useState(false);
  // Two clicks can land before a render.
  const inFlight = useRef(false);
  const source = commaDraftSource(props.environmentId, item);
  const editableEmail = isEditableEmailDraft(item);
  const edit = commaDraftEdit(edits, source);
  const { text, subject, toText, ccText } = edit;
  const recipientValidation = editableEmail ? validateEmailDraftRecipients(toText, ccText) : null;
  const skipConversation = shouldSkipCommaConversation(item);
  const disabled = busy || !canAct || props.held === true;
  const canSend =
    !disabled &&
    props.lead !== "off" &&
    !props.unconfirmed &&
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
    if (!canSend || !onSend) return;
    onSend({
      type: "send",
      text,
      seenMovedAt: item.moved?.at ?? null,
      ...(item.subject !== undefined && subject !== item.subject ? { subject } : {}),
      ...(editableEmail && recipientValidation?.ok
        ? { to: [...recipientValidation.to], cc: [...recipientValidation.cc] }
        : {}),
    });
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
    skipConversation,
    edited: edit.isEdited,
    isBehind: edit.isBehind,
    failed: item.draftDelivery?.state === "failed",
    editedInComma,
    error,
    disabled,
    canSend,
    setText: (next: string) => editCommaDraft(source, { text: next }),
    setSubject: (next: string) => editCommaDraft(source, { subject: next }),
    setToText: (next: string) => editCommaDraft(source, { toText: next }),
    setCcText: (next: string) => editCommaDraft(source, { ccText: next }),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        send();
      }
    },
    undo: () => dropCommaDraftEdit(source),
    send,
    restore: () => void run({ type: "restore" }),
  };
}

export type CommaDraftControls = ReturnType<typeof useCommaDraft>;
