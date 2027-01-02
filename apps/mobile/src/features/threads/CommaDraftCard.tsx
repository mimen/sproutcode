// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { forkCommaDraftState, type ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { T, msg, useGT, useMessages } from "gt-react-native";
import { type ComponentRef, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  commaDraftEdits,
  commaDraftBusy,
  commaDraftEdit,
  commaDraftAfterAction,
  commaDraftClosedLabel,
  commaDraftFailureLine,
  commaDraftFields,
  commaDraftMovedLine,
  commaDraftOriginal,
  emailAddressListsEqual,
  emailDraftLinkInfo,
  emailDraftSendTarget,
  formatEmailAddressList,
  isEditableEmailDraft,
  isForkCommaDraftSnoozed,
  shouldSkipCommaConversation,
  validateEmailDraftRecipients,
} from "@t3tools/client-runtime/state/fork-bots";
import { commaDraftErrorMessage } from "@t3tools/client-runtime/state/fork-inbox-actions";
import { draftRecipient } from "@t3tools/client-runtime/state/fork-draft-people";
import { cn } from "../../lib/cn";
import { refreshForkWaiting } from "../../state/fork-inbox";
import { appAtomRegistry } from "../../state/atom-registry";
import { Linking, Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useCardTyping } from "../../state/fork-card-typing";
import { scopedThreadKey } from "../../lib/scopedEntities";

import { CommaConversation } from "./CommaConversation";
import {
  DRAFT_FIELD,
  DraftActions,
  DraftFiles,
  DraftLine,
  DraftNotice,
  DraftRecipient,
} from "./CommaDraftWindow";
import { CommaServiceIcon } from "./CommaServiceIcon";
import { useThreadListNow } from "./use-thread-list-now";

type CommaDraftItem = Extract<OrchestrationV2TurnItem, { readonly type: "comma_draft" }>;

/** The Inbox gives a draft a page, whose bar holds everything but the message and its Send. */
interface DraftPage {
  readonly onSend: (action: ForkCommaDraftAction) => void;
  /** Its bot is rewriting it. */
  readonly held?: boolean;
  /** How its send button stands beside the page's reply box. */
  readonly lead?: ForkItemLead;
}

export function CommaDraftCard(props: {
  readonly threadId: ThreadId;
  readonly environmentId: EnvironmentId;
  readonly projectedItem: OrchestrationV2ProjectedTurnItem;
  readonly page?: DraftPage;
}) {
  const { item } = props.projectedItem;
  if (item.type !== "comma_draft") return null;
  const local =
    props.projectedItem.visibility === "local" &&
    props.projectedItem.sourceThreadId === props.threadId &&
    item.threadId === props.threadId;
  return (
    <CommaDraft environmentId={props.environmentId} item={item} local={local} page={props.page} />
  );
}

function CommaDraft(props: {
  readonly local: boolean;
  readonly page: DraftPage | undefined;
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
}) {
  const { item } = props;
  const m = useMessages();
  const act = useAtomCommand(serverEnvironment.actOnCommaDraft, {
    label: "act on comma draft",
    reportFailure: false,
  });
  const permitted = useAtomValue(
    serverEnvironment.actOnCommaDraft.permissionAtom(props.environmentId),
  );
  const canAct = permitted && props.local;
  const busyAtom = commaDraftBusy(props.environmentId, item);
  const edits = commaDraftEdits(props.environmentId, item);
  const busy = useAtomValue(busyAtom);
  const [error, setError] = useState<string | null>(null);
  const [editedInComma, setEditedInComma] = useState(false);
  const [viewing, setViewing] = useState(false);
  // Both surfaces can be mounted at once, so share the guard before dispatch.
  const run = async (action: ForkCommaDraftAction) => {
    if (!canAct || appAtomRegistry.get(busyAtom)) return;
    appAtomRegistry.set(busyAtom, true);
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
      appAtomRegistry.set(busyAtom, false);
    });
    if (result._tag === "Success") {
      appAtomRegistry.update(edits, (edit) =>
        commaDraftAfterAction(item, action, result.value, edit),
      );
      refreshForkWaiting(props.environmentId);
      setEditedInComma(result.value.outcome === "changed" && result.value.moved === undefined);
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    setError(
      commaDraftErrorMessage(squashAtomCommandFailure(result)) ??
        m(msg("Could not reach Comma. Try again.")),
    );
  };

  if (item.draftStatus !== "open") {
    const sent = item.draftStatus === "sent";
    const state = forkCommaDraftState(item);
    const unnamed = state === "unknown" || state === "replied" || state === "replaced";
    const closedLink = emailDraftLinkInfo(item);
    return (
      <View className="mb-3 gap-2 px-1">
        <View className="min-h-[44px] flex-row items-center gap-2">
          <CommaServiceIcon platform={item.platform} size={14} />
          <View className="flex-1">
            <Text className="font-sans text-sm text-foreground-muted" numberOfLines={2}>
              {commaDraftClosedLabel(item, m)}
            </Text>
            {unnamed ? (
              <Text className="font-sans text-xs text-foreground-muted" numberOfLines={1}>
                {item.recipientName}
              </Text>
            ) : null}
          </View>
          {state === "unknown" && closedLink !== null ? (
            <Pressable
              accessibilityRole="link"
              className="min-h-[44px] min-w-[44px] items-center justify-center"
              onPress={() => void Linking.openURL(closedLink.url)}
            >
              <Text className="font-sans text-sm text-primary-text">
                {closedLink.kind === "gmail" ? <T>Check in Gmail</T> : <T>Check in Comma</T>}
              </Text>
            </Pressable>
          ) : null}
          {sent ? (
            <Pressable
              accessibilityRole="button"
              className="min-h-[44px] min-w-[44px] items-center justify-center"
              onPress={() => setViewing((open) => !open)}
            >
              <Text className="font-sans text-sm text-primary-text">
                {viewing ? <T>Hide</T> : <T>View</T>}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              className="min-h-[44px] min-w-[44px] items-center justify-center"
              disabled={busy || !canAct}
              onPress={() => void run({ type: "restore" })}
            >
              <Text className="font-sans text-sm text-primary-text">
                {state === "replied" ? <T>Reopen draft</T> : <T>Restore</T>}
              </Text>
            </Pressable>
          )}
        </View>
        {sent && viewing ? (
          <View className="gap-1 pl-6">
            {item.fromAccount ? (
              <Text selectable className="font-sans text-xs text-foreground-muted">
                {m(msg`From: ${{ account: item.fromAccount }}`)}
              </Text>
            ) : null}
            {item.to && item.to.length > 0 ? (
              <Text selectable className="font-sans text-xs text-foreground-muted">
                {m(msg`To: ${{ recipients: formatEmailAddressList(item.to) }}`)}
              </Text>
            ) : null}
            {item.cc && item.cc.length > 0 ? (
              <Text selectable className="font-sans text-xs text-foreground-muted">
                {m(msg`Cc: ${{ recipients: formatEmailAddressList(item.cc) }}`)}
              </Text>
            ) : null}
            {item.subject ? (
              <Text selectable className="font-t3-medium text-sm text-foreground">
                {item.subject}
              </Text>
            ) : null}
            <Text selectable className="font-sans text-sm text-foreground-muted">
              {item.text}
            </Text>
          </View>
        ) : null}
        {error !== null ? (
          <Text accessibilityRole="alert" className="font-sans text-sm text-danger-foreground">
            {error}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <OpenDraft
      key={JSON.stringify([
        props.environmentId,
        item.threadId,
        item.id,
        item.draftId,
        item.draftUpdatedAt,
        item.conversationId,
      ])}
      environmentId={props.environmentId}
      page={props.page}
      edits={edits}
      item={item}
      busy={busy || props.page?.held === true}
      canAct={canAct}
      error={error}
      editedInComma={editedInComma}
      onAction={run}
    />
  );
}

function OpenDraft(props: {
  readonly page: DraftPage | undefined;
  readonly environmentId: EnvironmentId;
  readonly edits: ReturnType<typeof commaDraftEdits>;
  readonly item: CommaDraftItem;
  readonly busy: boolean;
  readonly canAct: boolean;
  readonly error: string | null;
  readonly editedInComma: boolean;
  readonly onAction: (action: ForkCommaDraftAction) => Promise<void>;
}) {
  const { item, page } = props;
  const m = useMessages();
  const gt = useGT();
  const edit = useAtomValue(props.edits);
  const mine = props.canAct ? edit : null;
  const fields = commaDraftFields(item, mine);
  const { text, subject } = fields;
  const editableEmail = isEditableEmailDraft(item);
  const toText = fields.toText ?? formatEmailAddressList(item.to);
  const ccText = fields.ccText ?? formatEmailAddressList(item.cc);
  const [ccExpanded, setCcExpanded] = useState(false);
  const showCc = ccExpanded || ccText.trim().length > 0;
  const recipientValidation = editableEmail ? validateEmailDraftRecipients(toText, ccText) : null;
  const linkInfo = emailDraftLinkInfo(item);
  const skipConversation = shouldSkipCommaConversation(item);
  const original = commaDraftOriginal(item, mine);
  const latest = () => commaDraftFields(item, appAtomRegistry.get(props.edits));
  const update = (change: {
    readonly text?: string;
    readonly subject?: string;
    readonly toText?: string;
    readonly ccText?: string;
  }) => {
    if (!props.canAct) return;
    appAtomRegistry.update(props.edits, (edit) => commaDraftEdit(item, change, edit));
  };
  const disabled = props.busy || !props.canAct;
  const sent = useRef(false);
  const buildSaveAction = (): ForkCommaDraftAction | null => {
    const current = latest();
    if (current.text.trim().length === 0) return null;
    if (editableEmail) {
      const checked = validateEmailDraftRecipients(
        current.toText ?? formatEmailAddressList(item.to),
        current.ccText ?? formatEmailAddressList(item.cc),
      );
      if (!checked.ok) return null;
      const changed =
        current.text !== item.text ||
        current.subject !== (item.subject ?? "") ||
        !emailAddressListsEqual(checked.to, item.to) ||
        !emailAddressListsEqual(checked.cc, item.cc);
      if (!changed) return null;
      return {
        type: "save",
        text: current.text,
        ...(item.subject !== undefined ? { subject: current.subject } : {}),
        to: [...checked.to],
        cc: [...checked.cc],
      };
    }
    return current.text !== item.text ? { type: "save", text: current.text } : null;
  };
  const keepEdit = useEffectEvent(() => {
    if (!page || sent.current || !props.canAct) return;
    const action = buildSaveAction();
    if (action !== null) void props.onAction(action);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaving a page without sending saves the edited text to Comma, as leaving the field does in a thread
  useEffect(() => () => keepEdit(), []);
  const actionsRef = useRef<ComponentRef<typeof View>>(null);
  const typing = useCardTyping(
    scopedThreadKey(props.environmentId, item.threadId),
    item.id,
    actionsRef,
  );
  const now = Date.parse(useThreadListNow([{ snoozedUntil: item.forkSnoozedUntil ?? null }]));
  const failure = commaDraftFailureLine(item, m);
  const moved = commaDraftMovedLine(item.moved, m);
  const recipient = editableEmail
    ? recipientValidation
      ? emailDraftSendTarget(recipientValidation.to)
      : null
    : draftRecipient(item).short;
  const recipientsChanged =
    editableEmail &&
    recipientValidation !== null &&
    (!emailAddressListsEqual(recipientValidation.to, item.to) ||
      !emailAddressListsEqual(recipientValidation.cc, item.cc));
  const isEdited = text !== original.text || subject !== original.subject || recipientsChanged;
  const recipientError =
    recipientValidation && !recipientValidation.ok
      ? recipientValidation.reason === "empty_to"
        ? m(msg("Add at least one recipient in To."))
        : m(
            msg`Check recipient address: ${{
              address: recipientValidation.invalid.join(", "),
            }}`,
          )
      : null;
  const canSend =
    !disabled &&
    page?.lead !== "off" &&
    text.trim().length > 0 &&
    (!editableEmail || recipientValidation?.ok === true);
  const undo = () => {
    update(original);
    // A page saves nothing by itself, so there the agent's words wait for the send like any edit.
    if (!page && (original.text !== item.text || recipientsChanged)) {
      void props.onAction({
        type: "save",
        text: original.text,
        ...(item.subject !== undefined ? { subject: original.subject } : {}),
        ...(editableEmail ? { to: [...(item.to ?? [])], cc: [...(item.cc ?? [])] } : {}),
      });
    }
  };
  const send = () => {
    if (!canSend) return;
    const action: ForkCommaDraftAction = {
      type: "send",
      text,
      seenMovedAt: item.moved?.at ?? null,
      ...(item.subject !== undefined && subject !== item.subject ? { subject } : {}),
      ...(editableEmail && recipientValidation?.ok
        ? { to: [...recipientValidation.to], cc: [...recipientValidation.cc] }
        : {}),
    };
    if (page) {
      sent.current = true;
      page.onSend(action);
    } else void props.onAction(action);
  };
  const saveOnBlur = () => {
    typing.stop();
    // On a page Send can follow at once, and a save would make it one for an older version.
    if (disabled || page) return;
    const action = buildSaveAction();
    if (action !== null) void props.onAction(action);
  };

  return (
    <View className={cn("w-full", !page && "mb-3 max-w-[576px]")}>
      {/* Comma shows a conversation beside a draft, and a failed send already took this one. */}
      {props.canAct && failure === null && !skipConversation ? (
        <CommaConversation environmentId={props.environmentId} item={item} />
      ) : null}
      <View className="rounded-[20px] border border-border bg-card shadow-lg">
        {editableEmail ? (
          <>
            {item.fromAccount ? (
              <DraftLine label={gt({ context: "email sender account" })`From`}>
                <View className="flex-row items-center gap-2 py-1">
                  <CommaServiceIcon platform={item.platform} size={17} />
                  <Text
                    numberOfLines={1}
                    className="min-w-0 flex-1 font-sans text-sm text-foreground-muted"
                  >
                    {item.fromAccount}
                  </Text>
                </View>
              </DraftLine>
            ) : null}
            <DraftLine
              label={gt({ context: "who a message goes to" })`To`}
              end={
                <View className="flex-row items-center">
                  {!showCc && !disabled ? (
                    <Pressable
                      accessibilityRole="button"
                      className="min-h-[44px] items-center justify-center px-2 active:opacity-60"
                      onPress={() => setCcExpanded(true)}
                    >
                      <Text className="font-t3-medium text-sm text-foreground-muted">
                        <T>+ Cc</T>
                      </Text>
                    </Pressable>
                  ) : null}
                  {linkInfo ? (
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel={
                        linkInfo.customLabel ??
                        (linkInfo.kind === "gmail" ? gt`Open in Gmail` : gt`Open in Comma`)
                      }
                      className="-my-1.5 -mr-3 min-h-[44px] min-w-[44px] flex-row items-center justify-center px-3 active:opacity-60"
                      onPress={() => void Linking.openURL(linkInfo.url)}
                    >
                      <SymbolView
                        name="arrow.up.right"
                        size={14}
                        weight="medium"
                        tintColorClassName="accent-foreground-muted"
                      />
                    </Pressable>
                  ) : null}
                </View>
              }
            >
              <TextInput
                accessibilityLabel={gt({ context: "who a message goes to" })`To`}
                value={toText}
                placeholder={gt`name@example.com`}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                submitBehavior="blurAndSubmit"
                onChangeText={(next) => update({ toText: next.replace(/\s*\n\s*/g, ", ") })}
                editable={!disabled}
                className={cn(DRAFT_FIELD, "py-1")}
                onFocus={typing.start}
                onBlur={saveOnBlur}
              />
            </DraftLine>
            {showCc ? (
              <DraftLine label={gt({ context: "email carbon copy recipients" })`Cc`}>
                <TextInput
                  accessibilityLabel={gt({ context: "email carbon copy recipients" })`Cc`}
                  value={ccText}
                  placeholder={gt`Optional`}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  multiline
                  submitBehavior="blurAndSubmit"
                  onChangeText={(next) => update({ ccText: next.replace(/\s*\n\s*/g, ", ") })}
                  editable={!disabled}
                  className={cn(DRAFT_FIELD, "py-1")}
                  onFocus={typing.start}
                  onBlur={saveOnBlur}
                />
              </DraftLine>
            ) : null}
          </>
        ) : (
          <DraftRecipient item={item} />
        )}
        {item.subject !== undefined ? (
          <DraftLine label={gt`Subject`}>
            <TextInput
              accessibilityLabel={gt`Subject`}
              value={subject}
              // It wraps like text, but a subject is one line.
              multiline
              submitBehavior="blurAndSubmit"
              onChangeText={(next) => update({ subject: next.replace(/\s*\n\s*/g, " ") })}
              editable={!disabled}
              className={cn(DRAFT_FIELD, "py-1 font-t3-medium")}
              onFocus={typing.start}
              onBlur={saveOnBlur}
            />
          </DraftLine>
        ) : null}
        <TextInput
          accessibilityLabel={m(msg`Message to ${{ name: item.recipientName }}`)}
          value={text}
          onChangeText={(next) => update({ text: next })}
          editable={!disabled}
          multiline
          className={cn(DRAFT_FIELD, "min-h-24 px-4 pb-4 pt-3.5")}
          onFocus={typing.start}
          onContentSizeChange={typing.reveal}
          onBlur={saveOnBlur}
        />
        {item.attachments.length > 0 ? (
          <View className="px-4 pb-4">
            <DraftFiles names={item.attachments} />
          </View>
        ) : null}
        {item.newConversation === true && moved === null && failure === null ? (
          <DraftNotice>{gt`Send starts a new thread via iMessage or SMS.`}</DraftNotice>
        ) : null}
        {moved !== null ? <DraftNotice>{moved}</DraftNotice> : null}
        {props.editedInComma && props.error === null ? (
          <DraftNotice>{gt`Edited in Comma`}</DraftNotice>
        ) : null}
        {recipientError !== null ? <DraftNotice urgent>{recipientError}</DraftNotice> : null}
        {failure !== null ? <DraftNotice urgent>{failure}</DraftNotice> : null}
        {props.error !== null ? <DraftNotice urgent>{props.error}</DraftNotice> : null}
        <DraftActions
          ref={actionsRef}
          disabled={disabled}
          sendLabel={
            failure !== null
              ? gt`Try again`
              : recipient
                ? gt`Send to ${{ name: recipient }}`
                : gt`Send`
          }
          lead={page?.lead ?? "filled"}
          canSend={canSend}
          onSend={send}
          onUndo={isEdited ? undo : undefined}
          // A page has its own snooze and dismiss, in its bar.
          {...(page
            ? {}
            : {
                isSnoozed: isForkCommaDraftSnoozed(item, now),
                onSnooze: (snoozedUntil: string | null) =>
                  void props.onAction({ type: "snooze", snoozedUntil }),
                onDiscard: () => void props.onAction({ type: "discard" }),
              })}
        />
      </View>
    </View>
  );
}
