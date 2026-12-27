// fork: comma-drafts. What a draft card knows and can do, with nothing about how it looks.
import { useAtomValue } from "@effect/atom-react";
import { commaDraftErrorMessage } from "@t3tools/client-runtime/state/fork-inbox-actions";
import { forkInboxBefore } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { msg, useMessages } from "gt-react";
import { type FocusEvent, type KeyboardEvent, useRef, useState } from "react";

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

/** A page that takes the card's buttons, so the user can undo them, and moves on by itself. */
export interface CommaDraftPage {
  readonly send: (action: ForkCommaDraftAction) => void;
  readonly snooze: (until: string | null) => void;
  readonly discard: () => void;
}

export function useCommaDraft(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  readonly page?: CommaDraftPage | undefined;
  readonly held?: boolean | undefined;
}) {
  const { item, page } = props;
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
  };
  const edit = commaDraftEdit(edits, source);
  const { text } = edit;
  const subject = edit.subject ?? item.subject ?? "";
  /** What the agent wrote, which a save has replaced in Comma. */
  const original = originals.get(commaDraftKey(source)) ?? item.text;
  const disabled = busy || !canAct || props.held === true;
  const canSend = !disabled && text.trim().length > 0;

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
        const previous = commaDraftEdit(edits, source);
        const next = { ...source, text: action.text, version: result.value.savedVersion };
        if (previous.subject !== undefined && !edits.has(commaDraftKey(next)))
          editCommaDraft(next, { subject: previous.subject });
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
    const action = {
      type: "send" as const,
      text,
      seenMovedAt: item.moved?.at ?? null,
      ...(item.subject !== undefined && subject !== item.subject ? { subject } : {}),
    };
    if (page) page.send(action);
    else void run(action);
  };

  return {
    text,
    /** Null for a message that has no subject line. */
    subject: item.subject === undefined ? null : subject,
    /** What it said before its agent rewrote it, until the user edits the new words. */
    before: text === item.text ? (forkInboxBefore(item)?.text ?? null) : null,
    edited: text !== original || subject !== (item.subject ?? ""),
    failed: item.draftDelivery?.state === "failed",
    snoozedUntil: snoozedDraftUntil(item, Date.parse(now)),
    now,
    editedInComma,
    error,
    disabled,
    canSend,
    setText: (next: string) => editCommaDraft(source, { text: next }),
    setSubject: (next: string) => editCommaDraft(source, { subject: next }),
    /** For the message field. Moving within the card, or to nothing worth keeping, saves nothing. */
    onBlur: (event: FocusEvent<HTMLElement>) => {
      // On an Inbox page, Send/Dismiss/Snooze can follow immediately; blur-saving bumps draftUpdatedAt first.
      if (page) return;
      if (event.currentTarget.closest("section")?.contains(event.relatedTarget)) return;
      if (text !== item.text && text.trim().length > 0) void run({ type: "save", text });
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        send();
      }
    },
    undo: () => {
      // A page saves nothing on its own, so there the agent's words wait for the send like any edit.
      if (undoCommaDraftEdit(source, original) && !page) void run({ type: "save", text: original });
    },
    send,
    snooze: (until: string | null) => {
      if (page) page.snooze(until);
      else void run({ type: "snooze", snoozedUntil: until });
    },
    discard: () => {
      if (page) page.discard();
      else void run({ type: "discard" });
    },
    restore: () => void run({ type: "restore" }),
  };
}

export type CommaDraftControls = ReturnType<typeof useCommaDraft>;
