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
  emailDraftFromAccount,
  emailDraftLinkInfo,
  formatEmailAddressList,
  isEditableEmailDraft,
} from "@t3tools/client-runtime/state/fork-bots";
import { commaDraftErrorMessage } from "@t3tools/client-runtime/state/fork-inbox-actions";
import { cn } from "../../lib/cn";
import { draftEdits } from "../../state/fork-draft-edits";
import { refreshForkWaiting } from "../../state/fork-inbox";
import { appAtomRegistry } from "../../state/atom-registry";
import { Linking, Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useCardTyping } from "../../state/fork-card-typing";
import { scopedThreadKey } from "../../lib/scopedEntities";

import { DraftNotice } from "./CommaDraftWindow";
import { CommaServiceIcon } from "./CommaServiceIcon";
import { ForkDraftBody } from "./ForkDraftBody";
import { DraftTo, EmailDraftHeader } from "./ForkDraftTo";
import type { CommaDraftItem } from "./useOpenDraft";

/** The Inbox gives a draft a page, whose bar holds everything but the message and its Send. */
interface DraftPage {
  readonly onSend: (action: ForkCommaDraftAction) => void;
  /** Its bot is rewriting it. */
  readonly held?: boolean;
  /** How its send button stands beside the page's reply box. */
  readonly lead?: ForkItemLead;
  /** Set while nobody can tell whether it went out. */
  readonly onRelease?: (() => void) | undefined;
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
    const closedFromAccount = item.platform === "gmail" ? emailDraftFromAccount(item) : null;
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
            {closedFromAccount ? (
              <Text selectable className="font-sans text-xs text-foreground-muted">
                {m(msg`From: ${{ account: closedFromAccount }}`)}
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
  const gt = useGT();
  const actions = useRef<ComponentRef<typeof View>>(null);
  const typing = useCardTyping(
    scopedThreadKey(props.environmentId, item.threadId),
    item.id,
    actions,
  );
  return (
    <View className={cn("w-full rounded-[20px] border border-border bg-card", !page && "mb-3")}>
      <View className="flex-row px-4 pt-1">
        {isEditableEmailDraft(item) || item.platform === "gmail" ? (
          <EmailDraftHeader item={item} />
        ) : (
          <DraftTo item={item} />
        )}
      </View>
      {props.editedInComma && props.error === null ? (
        <DraftNotice>{gt`Edited in Comma`}</DraftNotice>
      ) : null}
      <ForkDraftBody
        environmentId={props.environmentId}
        item={item}
        disabled={props.busy || !props.canAct}
        lead={page?.lead ?? "filled"}
        error={props.error}
        maxHeight={null}
        page={{ ...typing, actions }}
        onRelease={page?.onRelease}
        onSend={page ? page.onSend : (action) => void props.onAction(action)}
        // A page has its own snooze and dismiss, in its bar.
        onDiscard={page ? undefined : () => void props.onAction({ type: "discard" })}
      />
    </View>
  );
}
