// fork: comma-drafts
import { firstName, isPerson } from "@t3tools/client-runtime/state/fork-draft-people";
import { forkInboxStamp } from "@t3tools/client-runtime/state/fork-inbox-text";
import type { ForkCommaDraftMessage } from "@t3tools/contracts/forkCommaDrafts";
import { useIsFocused } from "@react-navigation/native";
import { part, plural, useGT, useLocale, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { AppText as Text } from "../../components/ui/AppText";
import { usePaneRole } from "../../components/ui/Pane";
import { useAppActive } from "../../lib/appState";
import { cn } from "../../lib/cn";
import { useNowMinuteMs } from "../../lib/clock";
import { appAtomRegistry } from "../../state/atom-registry";
import { serverEnvironment } from "../../state/server";
import { DraftFiles, Face } from "./CommaDraftWindow";
import { wholeRows } from "./forkAnswerCardLayout";
import { useCommaConversation, type ConversationProps } from "./useCommaConversation";
import { useMessageTimeFormatter } from "./useMessageTimeFormatter";
import { ForkTextFade } from "./ForkTextFade";

const MAX_HEIGHT = 240;
/** Under the newest message. */
const FOOT = 8;
/** Less than this of a long message is not worth showing. */
const LEAST_OF_LONG = 120;

/** What was said before, flat above the draft's field. It gives way to what is written. */
export function CommaConversation(
  props: ConversationProps & {
    /** On the card of a page, which has another color than the composer. */
    readonly isOnPage: boolean;
    /** What the card has left for it. A page scrolls, and sets no limit. */
    readonly room?: number;
    /** The least room it is worth showing in. */
    readonly onNeeds?: (height: number) => void;
  },
) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const focused = useIsFocused();
  const sidebar = usePaneRole() === "sidebar";
  const active = useAppActive();
  const [open, setOpen] = useState(props.item.platform !== "gmail");
  const headerHeight = Math.max(44, 24 * useWindowDimensions().fontScale + 12);
  const [heights, setHeights] = useState<Readonly<Record<string, number>>>({});
  const [place, setPlace] = useState<"newest" | "between" | "oldest">("newest");
  const history = useCommaConversation(
    props,
    active && (focused || sidebar),
    appAtomRegistry,
    serverEnvironment,
  );
  const { messages, loading, failed, hasOlder } = history;
  const latest = messages.find(({ isFromMe }) => !isFromMe) ?? messages[0];
  const hasHeader = !open || props.item.platform === "gmail";
  const header = (hasHeader ? headerHeight : 0) + (open && failed ? headerHeight : 0);
  const rows = messages.map(({ id }) => heights[id] ?? 0);
  const isMeasured = rows.every((height) => height > 0);
  const [newest = 0] = rows;
  /** One message that is taller than all of this shows its end, and fades out. */
  const isLong = newest > MAX_HEIGHT - FOOT;
  const room = Math.min(MAX_HEIGHT, (props.room ?? Infinity) - header);
  const whole = isMeasured ? wholeRows(rows, room - FOOT) : null;
  const shown = whole !== null ? whole + FOOT : isLong && room >= LEAST_OF_LONG ? room : 0;
  const isCut = whole === null ? place !== "oldest" : place === "between";
  const isAbsent = !history.allowed || (!latest && !loading && !failed && !hasOlder);
  const needs = isAbsent
    ? 0
    : header + (open && latest ? (isLong ? LEAST_OF_LONG : newest + FOOT) : 0);
  const tell = useEffectEvent((next: number) => props.onNeeds?.(next));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- how tall a message is, is known only once it is laid out, and the card shares its room by that
  useEffect(() => tell(needs), [needs]);
  if (isAbsent || (props.room !== undefined && header > props.room)) return null;
  return (
    <View className="shrink">
      {!hasHeader ? null : (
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
        <View className="shrink overflow-hidden" style={{ height: shown }}>
          <ScrollView
            key={history.revision}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="never"
            style={{
              flex: 1,
              transform: [{ scaleY: -1 }],
            }}
            contentContainerStyle={{ paddingHorizontal: 12, paddingTop: FOOT }}
            scrollEventThrottle={64}
            onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
              const left = contentSize.height - layoutMeasurement.height - contentOffset.y;
              setPlace(contentOffset.y < 2 ? "newest" : left < 2 ? "oldest" : "between");
              history.onScroll(
                contentOffset.y,
                contentSize.height - layoutMeasurement.height - contentOffset.y < 60,
              );
            }}
          >
            {messages.map((message) => (
              <View
                key={message.id}
                style={{ transform: [{ scaleY: -1 }] }}
                onLayout={({ nativeEvent: { layout } }) => {
                  const { height } = layout;
                  setHeights((now) =>
                    now[message.id] === height ? now : { ...now, [message.id]: height },
                  );
                }}
              >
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
            <ForkTextFade
              isTop
              testID="fork-conversation-more"
              color={colors[props.isOnPage ? "--color-card" : "--color-composer-panel"]}
              height={36}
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
