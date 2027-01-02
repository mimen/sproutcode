// fork: comma-drafts. What an open draft knows and can do on the phone, with nothing about how it looks.
import { useAtomValue } from "@effect/atom-react";
import {
  commaDraftFailureLine,
  commaDraftMovedLine,
  emailDraftSendTarget,
  isEditableEmailDraft,
  validateEmailDraftRecipients,
} from "@t3tools/client-runtime/state/fork-bots";
import {
  type ForkDraftFields,
  forkDraftEdit,
  forkDraftSource,
} from "@t3tools/client-runtime/state/fork-draft-edits";
import { draftRecipient } from "@t3tools/client-runtime/state/fork-draft-people";
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { msg, useMessages } from "gt-react-native";

import { draftEdits } from "../../state/fork-draft-edits";

export type CommaDraftItem = Extract<OrchestrationV2TurnItem, { readonly type: "comma_draft" }>;

export function useOpenDraft(input: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  readonly disabled: boolean;
  readonly lead: ForkItemLead;
}) {
  const { item, disabled } = input;
  const m = useMessages();
  const source = forkDraftSource(input.environmentId, item);
  const edit = forkDraftEdit(useAtomValue(draftEdits.editsAtom), source);
  const { text, subject, toText, ccText } = edit;
  const isEmail = isEditableEmailDraft(item);
  const checked = isEmail ? validateEmailDraftRecipients(toText, ccText) : null;
  const failure = commaDraftFailureLine(item, m);
  const moved = commaDraftMovedLine(item.moved, m);
  const addressError =
    checked && !checked.ok
      ? checked.reason === "empty_to"
        ? m(msg("Add at least one recipient in To."))
        : m(msg`Check recipient address: ${{ address: checked.invalid.join(", ") }}`)
      : null;
  const canSend =
    !disabled && input.lead !== "off" && text.trim().length > 0 && (checked === null || checked.ok);
  return {
    text,
    subject,
    toText,
    ccText,
    isEmail,
    isEdited: edit.isEdited,
    isBehind: edit.isBehind,
    failed: failure !== null,
    canSend,
    sendTarget: checked ? emailDraftSendTarget(checked.to) : draftRecipient(item).short,
    notices: [
      ...(moved === null ? [] : [{ text: moved, urgent: false }]),
      ...(addressError === null ? [] : [{ text: addressError, urgent: true }]),
      ...(failure === null ? [] : [{ text: failure, urgent: true }]),
    ],
    change: (change: Partial<ForkDraftFields>) => {
      if (!disabled) draftEdits.edit(source, change);
    },
    /** Back to what the agent wrote. */
    undo: () => draftEdits.drop(source),
    /** The message as it is on screen. */
    action: (): ForkCommaDraftAction => ({
      type: "send",
      text,
      seenMovedAt: item.moved?.at ?? null,
      ...(item.subject !== undefined && subject !== item.subject ? { subject } : {}),
      ...(checked?.ok ? { to: [...checked.to], cc: [...checked.cc] } : {}),
    }),
  };
}

export type OpenDraftControls = ReturnType<typeof useOpenDraft>;
