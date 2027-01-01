import { useAtomValue } from "@effect/atom-react";
import {
  forkInboxElapsed,
  type ForkInboxExchange,
  forkInboxExchange,
  forkInboxNewsLabel,
  type ForkInboxTalkItem,
} from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxOutgoing } from "@t3tools/client-runtime/state/fork-inbox-session";
import type { ForkInboxItemResult } from "@t3tools/contracts/forkInboxList";
import type { ForkInboxTalkRun } from "@t3tools/contracts/forkInboxTalk";
import { msg } from "gt-i18n";
import type { ReactNode } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { useSecondClock } from "../../lib/useSecondClock.ts";
import { clearComposerDraft, setComposerDraftText } from "../../state/composerDrafts.ts";
import { clearDraftAttachments } from "../../state/composerAttachments.ts";
import { type InboxBots, inboxActions, inboxSession } from "../../state/forkInboxList.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { GlassSurface } from "../../ui/GlassSurface.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ForkBotIcon } from "../home/ForkBotIcon.tsx";
import { inboxReplyFiles } from "./InboxReplyBox.tsx";

type Entry = ForkInboxEntry | ForkInboxHistoryEntry;

/** The item behind an entry, which stays the same when its bot replaces a draft with another. */
export const talkAbout = (
  entry: Parameters<typeof forkInboxEntryId>[0],
  item: ForkInboxTalkItem | null,
) => forkInboxEntryId({ ...entry, key: item?.forkTalk?.id ?? entry.key });

/** Its bot sent it back. The same mark in the list and under the title. */
export function InboxNews({ news }: { readonly news: string | undefined }) {
  const theme = useTheme();
  const label = forkInboxNewsLabel(news, useMessages());
  if (!label) return null;
  return (
    <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View
        layout={{ width: 7, height: 7 }}
        style={{ background: theme.primary, cornerRadius: 3.5 }}
      />
      <Text fontSize={14} color={theme.primaryText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** What was said about an item, and everything a page needs to go on with it. */
export function useInboxTalk(input: {
  readonly entry: Entry;
  readonly item: ForkInboxTalkItem | null;
  readonly detail: ForkInboxItemResult | null;
  readonly bots: InboxBots;
  readonly nowMs: number;
  /** Where the user writes about it, for words that come back to be edited. */
  readonly draftKey: string;
}) {
  const { entry, item, detail, draftKey } = input;
  const about = talkAbout(entry, item);
  const outgoing = useAtomValue(inboxSession.stateAtom, (state) => state.outgoing);
  const exchange = forkInboxExchange(
    item,
    outgoing.filter((message) => message.about === about),
  );
  const run = detail?.talkRun;
  return {
    working: exchange.workingSince !== null,
    onStop: run ? () => void inboxActions.stop(entry, run) : undefined,
    /** Sends what the box holds and empties it, handing the item to its bot. */
    say: async (key: string, text: string): Promise<boolean> => {
      const attachments = await inboxReplyFiles(key, entry.environmentId);
      if (!item || attachments === null) return false;
      inboxActions.say(entry, item, text, { text, attachments });
      clearDraftAttachments(key, entry.environmentId);
      clearComposerDraft(key);
      return true;
    },
    block:
      exchange.unsent.length > 0 || exchange.workingSince !== null ? (
        <InboxTalk
          entry={entry}
          exchange={exchange}
          run={run}
          bots={input.bots}
          onEdit={(text) => setComposerDraftText(draftKey, text)}
        />
      ) : null,
  };
}
export type InboxTalkState = ReturnType<typeof useInboxTalk>;

function Unsent(props: {
  readonly message: ForkInboxOutgoing;
  readonly onEdit: (text: string) => void;
}) {
  const { message } = props;
  const isHeld = message.phase === "held";
  const m = useMessages();
  const theme = useTheme();
  const action = (label: string, onPress: () => void) => (
    <Pressable layout={{ minHeight: 32, justifyContent: "center" }} onPress={onPress}>
      <Text fontSize={14} color={theme.primaryText}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View layout={{ alignSelf: "flex-end", alignItems: "flex-end", maxWidth: "82%", gap: 4 }}>
      {message.attachments?.map(({ id, name }) => (
        <Text key={id} fontSize={14} color={theme.muted} numberOfLines={1}>
          {name}
        </Text>
      ))}
      {message.text ? (
        <View
          layout={{ paddingHorizontal: 14, paddingVertical: 8 }}
          style={{ background: theme.userBubble, cornerRadius: 20 }}
        >
          <Text fontSize={16} lineHeight={23} color={theme.userBubbleForeground} numberOfLines={0}>
            {message.text}
          </Text>
        </View>
      ) : null}
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <Text
          fontSize={14}
          color={isHeld ? theme.muted : theme.danger}
          numberOfLines={2}
          layout={{ flexShrink: 1 }}
        >
          {isHeld ? m(msg("Waiting to send")) : (message.error ?? m(msg("This was not sent.")))}
        </Text>
        {isHeld ? null : action(m(msg("Try again")), () => inboxSession.retry(message.id))}
        {message.editable
          ? action(m(msg("Edit")), () => {
              const text = inboxSession.recall(message.id);
              if (text !== null) props.onEdit(text);
            })
          : null}
      </View>
    </View>
  );
}

function Theirs(props: {
  readonly entry: Entry;
  readonly bots: InboxBots;
  readonly when: string;
  readonly end?: ReactNode;
  readonly children?: ReactNode;
}) {
  const theme = useTheme();
  const key = forkInboxBotKey(props.entry);
  return (
    <View layout={{ flexDirection: "row", gap: 10 }}>
      <View layout={{ height: 20, justifyContent: "center" }}>
        <ForkBotIcon bot={props.bots.of(key)} size={18} />
      </View>
      <View layout={{ flex: 1, gap: 2 }}>
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text
            fontSize={14}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {props.bots.name(key)}
          </Text>
          <Text fontSize={14} color={theme.muted}>
            {props.when}
          </Text>
        </View>
        {props.children}
      </View>
      {props.end}
    </View>
  );
}

/** What T3 knows of the bot's work: that it has the item, since when, and the step if it named one. */
function Working(props: {
  readonly since: string;
  readonly arrived: boolean;
  readonly run: ForkInboxTalkRun | undefined;
  readonly entry: Entry;
  readonly bots: InboxBots;
}) {
  const m = useMessages();
  const theme = useTheme();
  const time = forkInboxElapsed(props.since, useSecondClock(true));
  return (
    <Theirs
      entry={props.entry}
      bots={props.bots}
      when={
        !props.arrived
          ? m(msg("Sending"))
          : props.run?.started === false
            ? m(msg("Finishing other work first"))
            : m(msg`Working for ${{ time }}`)
      }
      end={<ActivityIndicator layout={{ width: 20, height: 20 }} />}
    >
      {props.run?.step ? (
        <Text fontSize={16} lineHeight={23} color={theme.foreground} numberOfLines={1}>
          {props.run.step}
        </Text>
      ) : null}
    </Theirs>
  );
}

/** On the reply box: that its bot has the item, or that the user's words did not go out. */
function InboxTalk(props: {
  readonly entry: Entry;
  readonly exchange: ForkInboxExchange;
  readonly run: ForkInboxTalkRun | undefined;
  readonly bots: InboxBots;
  readonly onEdit: (text: string) => void;
}) {
  const { unsent, workingSince, arrived } = props.exchange;
  return (
    <View layout={{ paddingHorizontal: 12, paddingBottom: 2 }}>
      <GlassSurface
        cornerRadius={24}
        layout={{ gap: 12, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12 }}
      >
        {unsent.map((message) => (
          <Unsent key={message.id} message={message} onEdit={props.onEdit} />
        ))}
        {workingSince ? (
          <Working
            since={workingSince}
            arrived={arrived}
            run={props.run}
            entry={props.entry}
            bots={props.bots}
          />
        ) : null}
      </GlassSurface>
    </View>
  );
}
