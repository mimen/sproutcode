// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { forkCommaDraftState, type ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { T, msg, useGT, useMessages } from "gt-react-native";
import { type ComponentRef, useRef, useState } from "react";
import { forkDraftSource } from "@t3tools/client-runtime/state/fork-draft-edits";
import {
  commaDraftBusy,
  commaDraftClosedLabel,
  emailDraftLinkInfo,
  formatEmailAddressList,
  isForkCommaDraftSnoozed,
  shouldSkipCommaConversation,
} from "@t3tools/client-runtime/state/fork-bots";
import { commaDraftErrorMessage } from "@t3tools/client-runtime/state/fork-inbox-actions";
import { cn } from "../../lib/cn";
import { draftEdits } from "../../state/fork-draft-edits";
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
import { type CommaDraftItem, useOpenDraft } from "./useOpenDraft";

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
      // With `moved` nothing was sent, and the card is still open on the same draft.
      if (action.type !== "snooze" && result.value.moved === undefined)
        draftEdits.drop(forkDraftSource(props.environmentId, item));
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
  const disabled = props.busy || !props.canAct;
  const draft = useOpenDraft({
    environmentId: props.environmentId,
    item,
    disabled,
    lead: page?.lead ?? "filled",
  });
  const { text, subject, toText, ccText, canSend } = draft;
  const [ccExpanded, setCcExpanded] = useState(false);
  const showCc = ccExpanded || ccText.trim().length > 0;
  const linkInfo = emailDraftLinkInfo(item);
  const skipConversation = shouldSkipCommaConversation(item);
  const actionsRef = useRef<ComponentRef<typeof View>>(null);
  const typing = useCardTyping(
    scopedThreadKey(props.environmentId, item.threadId),
    item.id,
    actionsRef,
  );
  const now = Date.parse(useThreadListNow([{ snoozedUntil: item.forkSnoozedUntil ?? null }]));
  const send = () => {
    if (!canSend) return;
    if (page) page.onSend(draft.action());
    else void props.onAction(draft.action());
  };

  return (
    <View className={cn("w-full", !page && "mb-3 max-w-[576px]")}>
      {/* Comma shows a conversation beside a draft, and a failed send already took this one. */}
      {props.canAct && !draft.failed && !skipConversation ? (
        <CommaConversation environmentId={props.environmentId} item={item} />
      ) : null}
      <View className="rounded-[20px] border border-border bg-card shadow-lg">
        {draft.isEmail ? (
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
                onChangeText={(next) => draft.change({ toText: next.replace(/\s*\n\s*/g, ", ") })}
                editable={!disabled}
                className={cn(DRAFT_FIELD, "py-1")}
                onFocus={typing.start}
                onBlur={typing.stop}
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
                  onChangeText={(next) => draft.change({ ccText: next.replace(/\s*\n\s*/g, ", ") })}
                  editable={!disabled}
                  className={cn(DRAFT_FIELD, "py-1")}
                  onFocus={typing.start}
                  onBlur={typing.stop}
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
              onChangeText={(next) => draft.change({ subject: next.replace(/\s*\n\s*/g, " ") })}
              editable={!disabled}
              className={cn(DRAFT_FIELD, "py-1 font-t3-medium")}
              onFocus={typing.start}
              onBlur={typing.stop}
            />
          </DraftLine>
        ) : null}
        <TextInput
          accessibilityLabel={m(msg`Message to ${{ name: item.recipientName }}`)}
          value={text}
          onChangeText={(next) => draft.change({ text: next })}
          editable={!disabled}
          multiline
          className={cn(DRAFT_FIELD, "min-h-24 px-4 pb-4 pt-3.5")}
          onFocus={typing.start}
          onContentSizeChange={typing.reveal}
          onBlur={typing.stop}
        />
        {item.attachments.length > 0 ? (
          <View className="px-4 pb-4">
            <DraftFiles names={item.attachments} />
          </View>
        ) : null}
        {draft.isBehind ? (
          <DraftNotice>{gt`This message changed while you were editing. You see your own text.`}</DraftNotice>
        ) : null}
        {draft.notices.map((notice) => (
          <DraftNotice key={notice.text} urgent={notice.urgent}>
            {notice.text}
          </DraftNotice>
        ))}
        {props.editedInComma && props.error === null ? (
          <DraftNotice>{gt`Edited in Comma`}</DraftNotice>
        ) : null}
        {props.error !== null ? <DraftNotice urgent>{props.error}</DraftNotice> : null}
        <DraftActions
          ref={actionsRef}
          disabled={disabled}
          sendLabel={
            draft.failed
              ? gt`Try again`
              : draft.sendTarget
                ? gt`Send to ${{ name: draft.sendTarget }}`
                : gt`Send`
          }
          lead={page?.lead ?? "filled"}
          canSend={canSend}
          onSend={send}
          onUndo={draft.isEdited ? draft.undo : undefined}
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
