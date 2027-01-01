// fork: agent-messages. The rows for what agents send each other, and for a reply from the Inbox.
import { useNavigation } from "@react-navigation/native";
import {
  type ForkAgentMessage,
  forkAgentPreview,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Haptics from "expo-haptics";
import { part, plural, useGT } from "gt-react-native";
import type { ReactNode } from "react";
import {
  type ColorValue,
  type DimensionValue,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { useForkAgentTitles } from "../../state/fork-agent-filter";
import { CopyTextButton } from "./CopyTextButton";
import { ForkAgentIcon } from "./ForkAgentIcon";
import { type ForkAgentRow, forkStretchGroup, type ForkStretchRow } from "./forkAgentFeedRows";
import { ForkFoldedText } from "./ForkFoldedText";
import { QuestionMarkdown } from "./ForkQuestionCard";

/** What the feed gives every row, as far as these rows need it. */
export interface ForkAgentRowProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly workspaceRoot?: string | null | undefined;
  readonly expandedWorkRows: Readonly<Record<string, boolean>>;
  readonly onToggleWorkRow: (rowId: string, anchorKey: string) => void;
  readonly onToggleWorkGroup: (groupId: string, anchorKey: string) => void;
  readonly formatMessageTime: (at: string) => string;
  readonly iconSubtleColor: ColorValue;
}

/** At large text the agent's name needs the whole line, so what stands beside it goes below. */
const useStacked = () => useWindowDimensions().fontScale >= 1.5;

export const FORK_AGENT_BOX = "border-foreground/15";

/** One message between this thread's agent and another. Neighbours with the same agent share a box. */
export function ForkAgentMessageRow(props: {
  readonly rowId: string;
  readonly row: ForkAgentRow;
  readonly feed: ForkAgentRowProps;
  /** Files that came with it. */
  readonly attachments: ReactNode;
}) {
  const gt = useGT();
  const { rowId, feed } = props;
  const { message, first, last, compact } = props.row;
  const title = useForkAgentTitles([message.peer])[0] ?? null;
  const name = title ?? gt`Agent`;
  const sent = message.direction === "out";
  const openKey = `agent-message:${message.itemId}`;
  const moreKey = `agent-message-more:${message.itemId}`;
  const open = !compact || feed.expandedWorkRows[openKey] === true;
  const more = feed.expandedWorkRows[moreKey] === true;
  const preview = forkAgentPreview(message.text, title);
  const time = message.at === "" ? "" : feed.formatMessageTime(message.at);
  const toggle = () => {
    void Haptics.selectionAsync();
    feed.onToggleWorkRow(openKey, rowId);
  };
  const who = sent ? gt`To ${{ name }}` : gt`From ${{ name }}`;
  const stacked = useStacked();
  const when = (
    <AppText
      textRole="footnote"
      numberOfLines={1}
      className={cn(
        "shrink-0 tabular-nums",
        stacked && "pl-[21px]",
        message.failed ? "text-danger-foreground" : "text-foreground-muted",
      )}
    >
      {message.failed ? gt`Not delivered` : time}
    </AppText>
  );
  return (
    <View className={last ? "mb-3" : undefined}>
      {/* The whole row opens it. Screen readers and keyboards get the name and the arrow instead. */}
      <Pressable
        accessible={false}
        focusable={false}
        disabled={!compact}
        onPress={toggle}
        onLongPress={compact ? () => copyTextWithHaptic(message.text) : undefined}
        className={cn(
          "border-x border-t px-3.5 pt-2.5",
          FORK_AGENT_BOX,
          open ? "pb-1" : "pb-2.5",
          sent && "bg-subtle",
          first && "rounded-t-2xl",
          last && "rounded-b-2xl border-b",
        )}
      >
        <View className="flex-row items-center gap-2">
          <SymbolView
            name={sent ? "arrow.up.right" : "arrow.down.left"}
            size={13}
            weight="medium"
            tintColorClassName="accent-foreground-muted"
            type="monochrome"
          />
          <AppText textRole="footnote" className="text-foreground-muted">
            {sent ? gt`To` : gt`From`}
          </AppText>
          <ForkAgentName name={name} who={who} message={message} feed={feed} />
          {stacked ? null : when}
          {compact ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[who, message.failed ? gt`Not delivered` : time, preview]
                .filter(Boolean)
                .join(", ")}
              accessibilityState={{ expanded: open }}
              hitSlop={17}
              onPress={toggle}
            >
              <SymbolView
                name={open ? "chevron.up" : "chevron.down"}
                size={11}
                tintColorClassName="accent-foreground-muted"
                type="monochrome"
              />
            </Pressable>
          ) : null}
        </View>
        {stacked ? when : null}
        {open ? (
          <View className="pl-[21px] pt-1">
            <ForkFoldedText
              lines={compact ? 14 : 3}
              open={more}
              onToggle={() => feed.onToggleWorkRow(moreKey, rowId)}
              tinted={sent}
              trailing={
                compact || more ? (
                  <CopyTextButton
                    accessibilityLabel={gt`Copy message`}
                    text={message.text}
                    tintColor={feed.iconSubtleColor}
                    buttonSize={28}
                    iconSize={13}
                  />
                ) : null
              }
            >
              <QuestionMarkdown
                value={message.text}
                environmentId={feed.environmentId}
                threadId={feed.threadId}
                workspaceRoot={feed.workspaceRoot ?? null}
              />
            </ForkFoldedText>
            {props.attachments}
          </View>
        ) : (
          <AppText
            textRole="footnote"
            numberOfLines={1}
            accessible={false}
            className="pl-[21px] pt-0.5 text-foreground-muted"
          >
            {preview || gt`Attachments`}
          </AppText>
        )}
      </Pressable>
    </View>
  );
}

/** The agent, as the way to everything this thread and that agent wrote to each other. */
function ForkAgentName(props: {
  readonly name: string;
  readonly who: string;
  readonly message: ForkAgentMessage;
  readonly feed: ForkAgentRowProps;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const { name, message, feed } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.who}
      accessibilityHint={gt`Opens the conversation with this agent.`}
      hitSlop={{ top: 12, bottom: 8, left: 8, right: 8 }}
      className="min-w-0 flex-1 flex-row items-center gap-1.5 active:opacity-60"
      onPress={() =>
        navigation.navigate("ForkAgentConversation", {
          environmentId: String(feed.environmentId),
          threadId: String(feed.threadId),
          agent: message.peer.key,
          at: String(message.itemId),
        })
      }
    >
      <ForkAgentIcon thread={message.peer.ref} />
      <AppText
        textRole="footnote"
        numberOfLines={1}
        className="shrink font-t3-medium text-foreground"
      >
        {name}
      </AppText>
      <SymbolView
        name="chevron.right"
        size={9}
        tintColorClassName="accent-foreground-muted"
        type="monochrome"
      />
    </Pressable>
  );
}

/** Where Just me left something out: who was talking and how much. Opened, a second one closes it. */
export function ForkStretchLine(props: {
  readonly rowId: string;
  readonly stretch: ForkStretchRow;
  readonly feed: ForkAgentRowProps;
}) {
  const gt = useGT();
  const { id, peers, count, state, holds } = props.stretch;
  const names = useForkAgentTitles(peers)
    .map((title) => title ?? gt`Agent`)
    .join(", ");
  const messages = gt`${plural({ count }, { one: part`${{ count }} message`, other: part`${{ count }} messages` })}`;
  const end = state === "end";
  const label = end ? gt`Hide ${{ messages }}` : names;
  const stacked = useStacked();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={end ? label : `${names}, ${messages}`}
      accessibilityState={{ expanded: state !== "closed" }}
      className={cn(
        "mb-2 min-h-11 flex-row items-center gap-2 px-2 active:opacity-60",
        state === "open" && "border-b border-border-subtle",
        end && "border-t border-border-subtle",
      )}
      onPress={() => {
        void Haptics.selectionAsync();
        props.feed.onToggleWorkGroup(forkStretchGroup(id), end ? holds : props.rowId);
      }}
    >
      {end ? (
        <ForkAgentIcon thread={null} />
      ) : (
        <View className="flex-row items-center gap-1">
          {peers.slice(0, 3).map((peer) => (
            <ForkAgentIcon key={peer.key} thread={peer.ref} />
          ))}
        </View>
      )}
      <View className={cn("min-w-0 flex-1", !stacked && "flex-row items-center gap-2")}>
        <AppText
          numberOfLines={1}
          className={cn("min-w-0 text-sm text-foreground-muted", !stacked && "flex-1")}
        >
          {label}
        </AppText>
        {end ? null : (
          <AppText className="shrink-0 text-sm tabular-nums text-foreground-muted">
            {messages}
          </AppText>
        )}
      </View>
      <SymbolView
        name={end ? "chevron.up" : state === "open" ? "chevron.down" : "chevron.right"}
        size={11}
        tintColorClassName="accent-foreground-muted"
        type="monochrome"
      />
    </Pressable>
  );
}

/** The user's reply to an Inbox item, folded on their side under what it answers. */
export function ForkInboxReplyRow(props: {
  readonly rowId: string;
  readonly title: string;
  readonly words: string;
  /** One that did not arrive is open from the start, as only the message under it says so. */
  readonly failed: boolean;
  readonly feed: ForkAgentRowProps & {
    readonly userBubbleColor: string | ColorValue;
    readonly userBubbleMaxWidth: number;
    readonly duoColumns: boolean;
  };
  /** The message as T3 draws it, with the words alone. Its bubble continues this one. */
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const { rowId, title, words, feed } = props;
  const key = `inbox-reply:${rowId}`;
  const open = (feed.expandedWorkRows[key] === true) !== props.failed;
  const width: DimensionValue = feed.duoColumns ? "85%" : feed.userBubbleMaxWidth;
  return (
    <View className="mb-2 items-end">
      <View
        className="min-w-0 rounded-[20px]"
        style={{
          backgroundColor: feed.userBubbleColor,
          maxWidth: width,
          ...(open ? { width } : null),
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Reply to ${{ topic: title }}: ${{ words }}`}
          accessibilityState={{ expanded: open }}
          hitSlop={4}
          className="min-h-10 flex-row items-center gap-1.5 px-3.5 py-2 active:opacity-70"
          onPress={() => {
            void Haptics.selectionAsync();
            feed.onToggleWorkRow(key, rowId);
          }}
          onLongPress={() => copyTextWithHaptic(words)}
        >
          <SymbolView
            name="tray"
            size={14}
            weight="medium"
            tintColorClassName="accent-user-bubble-foreground-muted"
            type="monochrome"
          />
          <AppText
            numberOfLines={1}
            className={cn(
              "font-t3-medium text-sm text-user-bubble-foreground-muted",
              open ? "min-w-0 flex-1" : "max-w-[50%] shrink-0",
            )}
          >
            {title}
          </AppText>
          {open ? null : (
            <AppText
              numberOfLines={1}
              className="min-w-0 shrink text-sm text-user-bubble-foreground"
            >
              {forkAgentPreview(words) || gt`Attachments`}
            </AppText>
          )}
          <SymbolView
            name={open ? "chevron.up" : "chevron.down"}
            size={11}
            tintColorClassName="accent-user-bubble-foreground-muted"
            type="monochrome"
          />
        </Pressable>
        {open ? props.children : null}
      </View>
    </View>
  );
}
