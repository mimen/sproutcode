// fork: comma-drafts
import { firstName, isPerson } from "@t3tools/client-runtime/state/fork-draft-people";
import { forkInboxStamp } from "@t3tools/client-runtime/state/fork-inbox-text";
import type { ForkCommaDraftMessage } from "@t3tools/contracts/forkCommaDrafts";
import { useIsFocused } from "@react-navigation/native";
import { part, plural, useGT, useLocale, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { usePaneRole } from "../../components/ui/Pane";
import { useAppActive } from "../../lib/appState";
import { cn } from "../../lib/cn";
import { useNowMinuteMs } from "../../lib/clock";
import { appAtomRegistry } from "../../state/atom-registry";
import { serverEnvironment } from "../../state/server";
import { DraftFiles, Face } from "./CommaDraftWindow";
import { useCommaConversation, type ConversationProps } from "./useCommaConversation";
import { useMessageTimeFormatter } from "./useMessageTimeFormatter";

const MAX_HEIGHT = 240;

/** What was said before, flat above the draft's field. It gives way to what is written. */
export function CommaConversation(
  props: ConversationProps & {
    /** On the card of a page, which has another color than the composer. */
    readonly isOnPage: boolean;
  },
) {
  const gt = useGT();
  const focused = useIsFocused();
  const sidebar = usePaneRole() === "sidebar";
  const active = useAppActive();
  const [open, setOpen] = useState(props.item.platform !== "gmail");
  /** How tall the messages are, and the part of them on screen. */
  const [sizes, setSizes] = useState({ all: 0, shown: 0 });
  const [isAtOldest, setAtOldest] = useState(false);
  const isCut = sizes.all - sizes.shown > 2 && !isAtOldest;
  const history = useCommaConversation(
    props,
    active && (focused || sidebar),
    appAtomRegistry,
    serverEnvironment,
  );
  const { messages, loading, failed, hasOlder } = history;
  const latest = messages.find(({ isFromMe }) => !isFromMe) ?? messages[0];
  if (!history.allowed || (!latest && !loading && !failed && !hasOlder)) return null;
  return (
    <View className="shrink">
      {open && props.item.platform !== "gmail" ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={gt`Conversation`}
          accessibilityState={{ expanded: open }}
          className="min-h-[44px] flex-row items-center gap-2 px-3 active:opacity-60"
          onPress={() => setOpen(!open)}
        >
          {open || !latest ? (
            <Text className="flex-1 text-sm tabular-nums text-foreground-muted">
              {!latest
                ? gt`Conversation`
                : hasOlder
                  ? gt`${{ count: messages.length }}+ messages`
                  : gt`${plural(messages.length, {
                      one: part`${{ count: messages.length }} message`,
                      other: part`${{ count: messages.length }} messages`,
                    })}`}
            </Text>
          ) : (
            <>
              {latest.isFromMe || !isPerson(latest.sender) ? null : <Face name={latest.sender} />}
              <Text
                numberOfLines={1}
                className="max-w-[40%] font-t3-medium text-base text-foreground"
              >
                {latest.isFromMe ? gt`You` : firstName(latest.sender)}
              </Text>
              <Text numberOfLines={1} className="min-w-0 flex-1 text-base text-foreground-muted">
                {latest.text || latest.attachments.join(", ")}
              </Text>
            </>
          )}
          <SymbolView
            name={open ? "chevron.up" : "chevron.down"}
            size={13}
            weight="medium"
            tintColorClassName="accent-foreground-muted"
          />
        </Pressable>
      )}
      {open && failed ? (
        <View className="flex-row flex-wrap items-center gap-x-2 px-3">
          <Text accessibilityLiveRegion="polite" className="shrink text-sm text-foreground-muted">
            {gt`Could not refresh conversation.`}
          </Text>
          <Pressable
            accessibilityRole="button"
            className="min-h-[44px] justify-center active:opacity-60"
            disabled={loading}
            onPress={history.refresh}
          >
            <Text className="font-t3-medium text-sm text-foreground">{gt`Try again`}</Text>
          </Pressable>
        </View>
      ) : null}
      {open && latest ? (
        // Upside down, so it starts at the newest message and older ones join at the far end.
        <View className="shrink">
          <ScrollView
            key={history.revision}
            onLayout={({ nativeEvent: { layout } }) => {
              const shown = layout.height;
              setSizes((now) => ({ ...now, shown }));
            }}
            onContentSizeChange={(_width, all) => setSizes((now) => ({ ...now, all }))}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="never"
            style={{
              maxHeight: MAX_HEIGHT,
              flexShrink: 1,
              flexGrow: 0,
              transform: [{ scaleY: -1 }],
            }}
            contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 8 }}
            scrollEventThrottle={64}
            onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
              setAtOldest(contentSize.height - layoutMeasurement.height - contentOffset.y < 2);
              history.onScroll(
                contentOffset.y,
                contentSize.height - layoutMeasurement.height - contentOffset.y < 60,
              );
            }}
          >
            {messages.map((message) => (
              <View key={message.id} style={{ transform: [{ scaleY: -1 }] }}>
                <Message message={message} isBubble={props.item.platform === "imessage"} />
              </View>
            ))}
            {hasOlder ? (
              <Pressable
                accessibilityRole="button"
                disabled={loading}
                onPress={history.loadOlder}
                style={{ transform: [{ scaleY: -1 }] }}
                className="min-h-[44px] items-center justify-center active:opacity-60"
              >
                <Text className="text-sm text-foreground-muted">
                  {loading ? gt`Loading…` : gt`Older messages`}
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>
          {isCut ? (
            <View
              pointerEvents="none"
              className={cn(
                "absolute inset-x-0 top-0 h-9 bg-linear-to-b",
                props.isOnPage ? "from-card to-card/0" : "from-composer-panel to-composer-panel/0",
              )}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** As its app shows it: iMessage goes back and forth, mail and Slack read down a list. */
function Message(props: { readonly message: ForkCommaDraftMessage; readonly isBubble: boolean }) {
  const { message, isBubble } = props;
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const formatTime = useMessageTimeFormatter();
  const nowMs = useNowMinuteMs();
  const mine = message.isFromMe;
  const isEmpty = message.text === "" && message.attachments.length === 0;
  const text = isEmpty ? gt`Message unavailable` : message.text;
  return (
    <View
      className={cn(
        "gap-1 py-1.5",
        isBubble && "max-w-[82%]",
        isBubble && (mine ? "items-end self-end" : "items-start self-start"),
      )}
    >
      <View className="flex-row items-center gap-2">
        <Text numberOfLines={1} className="shrink font-t3-medium text-sm text-foreground">
          {mine ? gt`You` : firstName(message.sender)}
        </Text>
        <Text className="text-xs tabular-nums text-foreground-muted">
          {forkInboxStamp(new Date(message.sentAt).toISOString(), { nowMs, locale, formatTime, m })}
        </Text>
      </View>
      {text ? (
        <View
          className={cn(
            isBubble && "rounded-2xl px-3 py-2",
            isBubble && (mine ? "rounded-br-md bg-primary/12" : "rounded-bl-md bg-card"),
          )}
        >
          <Text selectable className="text-base leading-6 text-foreground">
            {text}
          </Text>
        </View>
      ) : null}
      <DraftFiles names={message.attachments} />
    </View>
  );
}
