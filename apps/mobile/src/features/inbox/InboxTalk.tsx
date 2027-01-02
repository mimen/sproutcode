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
import type { ForkInboxTalkRun } from "@t3tools/contracts/forkInboxTalk";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText } from "../../components/ui/AppText";
import { useEnvironmentPresentation } from "../../state/presentation";
import { type InboxBots, inboxSession } from "../../state/fork-inbox-list";
import { ForkBotIcon } from "../threads/forkBotIcon";
import { useVisibleSecondClock } from "../threads/use-visible-second-clock";

type Entry = ForkInboxEntry | ForkInboxHistoryEntry;
/** Whose words they are. An update has no more of an entry than this. */
type Source = Pick<Entry, "environmentId" | "threadId" | "botId">;

/** The item behind an entry, which stays the same when its bot replaces a draft with another. */
export const talkAbout = (
  entry: Parameters<typeof forkInboxEntryId>[0],
  item: ForkInboxTalkItem | null,
) => forkInboxEntryId({ ...entry, key: item?.forkTalk?.id ?? entry.key });

export function useInboxExchange(entry: Entry, item: ForkInboxTalkItem | null): ForkInboxExchange {
  const about = talkAbout(entry, item);
  const outgoing = useAtomValue(inboxSession.stateAtom, (state) => state.outgoing);
  return forkInboxExchange(
    item,
    outgoing.filter((message) => message.about === about),
  );
}

/** Its bot sent it back. The same mark in the list and under the title. */
export function InboxNews({ news }: { readonly news: string | undefined }) {
  const label = forkInboxNewsLabel(news, useMessages());
  if (!label) return null;
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="size-[7px] rounded-full bg-adaptive-blue-500-400" />
      <AppText textRole="footnote" numberOfLines={1} className="text-adaptive-blue-600-400">
        {label}
      </AppText>
    </View>
  );
}

/** Words that did not go out, with what can be done about it. */
function Unsent(props: {
  readonly message: ForkInboxOutgoing;
  readonly machine: string;
  readonly onEdit: (text: string) => void;
}) {
  const { message } = props;
  const gt = useGT();
  const isHeld = message.phase === "held";
  // The same press would be refused again. The item has its button for a new one.
  const isRefusedPress = message.pick !== undefined && message.editable;
  const action = (label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      className="active:opacity-60"
      onPress={onPress}
    >
      <AppText textRole="footnote" className="text-primary-text">
        {label}
      </AppText>
    </Pressable>
  );
  return (
    <View className="max-w-[82%] items-end gap-1 self-end">
      {message.attachments?.map(({ id, name }) => (
        <AppText key={id} textRole="footnote" className="text-foreground-muted">
          {name}
        </AppText>
      ))}
      {message.text ? (
        <View className="rounded-[20px] bg-user-bubble px-3.5 py-2">
          <AppText selectable textRole="body" className="text-user-bubble-foreground">
            {message.text}
          </AppText>
        </View>
      ) : null}
      <View accessibilityLiveRegion="polite" className="flex-row flex-wrap justify-end gap-x-4">
        <AppText
          textRole="footnote"
          className={isHeld ? "text-foreground-muted" : "text-danger-foreground"}
        >
          {isHeld
            ? gt`Sends when ${{ machine: props.machine }} is back`
            : (message.error ?? gt`This was not sent.`)}
        </AppText>
        {isHeld || isRefusedPress
          ? null
          : action(gt`Try again`, () => inboxSession.retry(message.id))}
        {message.editable
          ? action(message.pick === undefined ? gt`Edit` : gt`Dismiss`, () => {
              const text = inboxSession.recall(message.id);
              if (text !== null && message.pick === undefined) props.onEdit(text);
            })
          : null}
      </View>
    </View>
  );
}

/** What T3 knows of the bot's work: that it has the item, since when, and the step if it named one. */
function Working(props: {
  readonly since: string;
  readonly run: ForkInboxTalkRun | undefined;
  readonly arrived: boolean;
  readonly entry: Source;
  readonly bots: InboxBots;
}) {
  const gt = useGT();
  const elapsed = forkInboxElapsed(props.since, useVisibleSecondClock(true));
  const key = forkInboxBotKey(props.entry);
  return (
    <View className="flex-row gap-2.5">
      <View className="min-h-5 justify-center">
        <ForkBotIcon bot={props.bots.of(key)} size={18} />
      </View>
      <View className="min-w-0 flex-1">
        <View className="min-h-5 flex-row items-center gap-2">
          <AppText textRole="footnote" numberOfLines={1} className="shrink font-t3-medium">
            {props.bots.name(key)}
          </AppText>
          <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
            {!props.arrived
              ? gt`Sending`
              : props.run?.started === false
                ? gt`Finishing other work first`
                : gt`Working for ${{ time: elapsed }}`}
          </AppText>
        </View>
        {props.run?.step ? (
          <AppText textRole="body" numberOfLines={1}>
            {props.run.step}
          </AppText>
        ) : null}
      </View>
      <View className="min-h-5 justify-center">
        <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
      </View>
    </View>
  );
}

/** Whether there is something for `InboxTalk` to say. */
export const showsInboxTalk = ({ unsent, workingSince }: ForkInboxExchange) =>
  unsent.length > 0 || workingSince !== null;

/** On the reply box: that its bot has the item, or that the user's words did not go out. */
export function InboxTalk(props: {
  readonly entry: Source;
  readonly exchange: ForkInboxExchange;
  readonly run: ForkInboxTalkRun | undefined;
  readonly bots: InboxBots;
  readonly onEdit: (text: string) => void;
  /** Runs on in the page, under the question it is about, rather than over the page. */
  readonly inline?: boolean;
}) {
  const { entry, exchange } = props;
  const { unsent, workingSince, arrived } = exchange;
  const { presentation } = useEnvironmentPresentation(entry.environmentId);
  const machine = presentation?.entry.target.label ?? "";
  if (!showsInboxTalk(exchange)) return null;
  return (
    <View
      className={
        props.inline
          ? "gap-3.5 px-1 pt-3.5"
          : "mx-3 mb-1 gap-3 rounded-3xl border border-border bg-card px-3.5 pb-3 pt-2.5 shadow-lg"
      }
    >
      {unsent.map((message) => (
        <Unsent key={message.id} message={message} machine={machine} onEdit={props.onEdit} />
      ))}
      {workingSince ? (
        <Working
          since={workingSince}
          arrived={arrived}
          run={props.run}
          entry={entry}
          bots={props.bots}
        />
      ) : null}
    </View>
  );
}
