import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { useKeyboardState, useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import {
  runOnJS,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { useControlTheme } from "../../components/ui/useControlTheme";
import {
  ANSWER_CARD_HEAD,
  answerCardMaxHeight,
  answerContextRoom,
  offsetToSee,
  offsetToShow,
} from "./forkAnswerCardLayout";
import { QuestionOptions, useBodyLine } from "./ForkQuestionCard";
import { ForkTextFade } from "./ForkTextFade";

/** Fork: the card on the composer, for a thread's request and for a task. */

/** How tall the card may be, as it is animated, and where that settles with the keyboard down. */
export function useAnswerCardHeight(input: {
  readonly rowHeight: SharedValue<number | null> | undefined;
  readonly filesHeight: number;
  readonly bottomInset: number;
  /** How much of the page stays in sight above it. */
  readonly keep?: number | undefined;
  /** The composer's row is away, which leaves its room to the card. */
  readonly isRowFolded?: boolean;
  readonly share?: number | undefined;
}) {
  const { rowHeight, isRowFolded = false } = input;
  const insets = useSafeAreaInsets();
  const bar = useBarOverlap();
  // Android's screen starts under its bar, which the window's height does not know.
  const top = Platform.OS === "android" ? insets.top + 56 : bar;
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useReanimatedKeyboardAnimation();
  const limit = {
    windowHeight,
    top,
    bottom: input.bottomInset,
    filesHeight: input.filesHeight,
    ...(input.keep === undefined ? {} : { keep: input.keep }),
    ...(input.share === undefined ? {} : { share: input.share }),
  };
  const style = useAnimatedStyle(() => ({
    maxHeight: answerCardMaxHeight({
      ...limit,
      keyboardHeight: -keyboard.height.get(),
      rowHeight: isRowFolded ? 0 : (rowHeight?.get() ?? null),
    }),
  }));
  const [row, setRow] = useState<number | null>(null);
  useAnimatedReaction(
    () => rowHeight?.get() ?? null,
    (next, previous) => {
      if (next !== previous) runOnJS(setRow)(next);
    },
  );
  const keyboardHeight = useKeyboardState((state) => (state.isVisible ? state.height : 0));
  return {
    style,
    resting: answerCardMaxHeight({ ...limit, keyboardHeight: 0, rowHeight: row }),
    /** With the keyboard as it is, once it stands still. */
    now: answerCardMaxHeight({ ...limit, keyboardHeight, rowHeight: isRowFolded ? 0 : row }),
  };
}

/** A pull down on the card puts the keyboard away, as it does on the chat behind it. */
export function usePullAway(isOn: boolean, away: () => void) {
  const start = useRef<{ readonly x: number; readonly y: number } | null>(null);
  return {
    onTouchStart: ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
      start.current = isOn ? { x: pageX, y: pageY } : null;
    },
    onTouchMove: ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
      if (!start.current) return;
      const down = pageY - start.current.y;
      if (down < 24 || down < 1.5 * Math.abs(pageX - start.current.x)) return;
      start.current = null;
      away();
    },
  };
}

export function AnswerCardControl(props: {
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly width: number;
  readonly expanded?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      {...(props.expanded === undefined
        ? {}
        : { accessibilityState: { expanded: props.expanded } })}
      className="h-[44px] items-center justify-center active:opacity-60"
      style={{ width: props.width }}
      onPress={props.onPress}
    >
      <SymbolView
        name={props.icon}
        size={14}
        weight="semibold"
        tintColorClassName="accent-icon-muted"
      />
    </Pressable>
  );
}

/** What the card is about, beside the icon of its kind. */
export function AnswerCardTopic(props: {
  readonly icon: ReactNode;
  readonly topic: string;
  /** Where it is the question itself, all of it has to be read. */
  readonly whole?: boolean;
}) {
  const line = useBodyLine();
  const className = "shrink font-t3-medium text-adaptive-indigo-600-300";
  return props.whole ? (
    <View className="shrink flex-row gap-2">
      <View className="justify-center" style={{ height: line }}>
        {props.icon}
      </View>
      <AppText textRole="body" className={className}>
        {props.topic}
      </AppText>
    </View>
  ) : (
    <>
      {props.icon}
      <AppText textRole="footnote" numberOfLines={1} className={className}>
        {props.topic}
      </AppText>
    </>
  );
}

/** What becomes of what was typed. */
export const AnswerCardNote = ({ children }: { readonly children: string }) => (
  <AppText
    accessibilityLiveRegion="polite"
    textRole="label"
    className="px-4 pb-1.5 text-foreground-muted"
  >
    {children}
  </AppText>
);

export const AnswerCardError = ({ children }: { readonly children: string }) => (
  <AppText
    accessibilityLiveRegion="polite"
    textRole="footnote"
    className="px-4 pt-1 text-danger-foreground"
  >
    {children}
  </AppText>
);

/** Over the end of what scrolls, where there is more of it. */
const FADE_HEIGHT = 32;

/** One question, what it rests on, its options, and what of it goes out. */
export function AnswerCardBody(props: {
  readonly question: ThreadPendingUserInput["questions"][number];
  /** The card's heading has the question, so the body starts with its options. */
  readonly named?: boolean;
  readonly picked: readonly string[];
  readonly disabled: boolean;
  /** The keyboard is up, so what was read makes room for what is written. */
  readonly isTyping: boolean;
  /** Said over the answers, and with them scrolled. */
  readonly lead?: ReactNode;
  /** The answers come first, and what they rest on after them. */
  readonly isAboutLast?: boolean;
  /** With the keyboard down. */
  readonly maxHeight: number;
  /** How tall it would be with all there is to it. */
  readonly onHeight?: ((height: number) => void) | undefined;
  /** Puts the keyboard away. */
  readonly onRead: () => void;
  readonly onSelect: (value: string) => void;
  readonly renderPreview: (markdown: string, value: string) => ReactNode;
  readonly notice?: ReactNode;
  /** What it rests on, which scrolls by itself where the options leave it room. */
  readonly about?: ReactNode;
  /** The button that does it, which stays put while what it rests on scrolls. */
  readonly action?: ReactNode;
  /** Names the answers under that button. Without the button it is also what puts the keyboard away. */
  readonly heading?: string | undefined;
  readonly error: string | null;
  readonly sends: string | null;
  /** The option the ones after it stand apart from. */
  readonly lastOutcome?: string | undefined;
}) {
  const { question, isTyping, about, isAboutLast = false } = props;
  const { fontScale } = useWindowDimensions();
  const { colors } = useControlTheme();
  /** Of what it rests on. Nothing covers the end once it is reached. */
  const [isAtEnd, setAtEnd] = useState(false);
  const scroller = useRef<ScrollViewInstance>(null);
  /** The answers in the card, the picked one among them, and how much of them is in sight. */
  const [list, setList] = useState({ below: 0, top: 0 });
  const [rows, setRows] = useState<Record<string, { top: number; height: number }>>({});
  const [view, setView] = useState({ height: 0, content: 0 });
  const pickedRow = rows[props.picked[0] ?? ""];
  const pickedAt = pickedRow && { ...pickedRow, top: list.below + list.top + pickedRow.top };
  const toPicked = pickedAt ? offsetToShow(pickedAt, view) : 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the keyboard leaves less of the answers in sight, and where the picked one is comes from native layout
  useEffect(() => {
    if (isTyping) scroller.current?.scrollTo({ y: toPicked, animated: false });
  }, [isTyping, toPicked]);
  const offset = useRef(0);
  const showPicked = useEffectEvent(() => {
    if (isTyping || !pickedAt || view.height === 0) return;
    const to = offsetToSee(pickedAt, view, offset.current);
    if (Math.abs(to - offset.current) > 1) scroller.current?.scrollTo({ y: to, animated: true });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a pick adds its tag under the answers, and the room that is left is known only once that is laid out
  useEffect(() => {
    showPicked();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each pick and each size, never against the user's own scrolling
  }, [props.picked[0], pickedAt?.top, pickedAt?.height, view.height]);
  const [heights, setHeights] = useState({ above: 0, context: 0, below: 0 });
  const measure = (part: keyof typeof heights, height: number) =>
    setHeights((known) =>
      Math.abs(known[part] - height) < 1 ? known : { ...known, [part]: height },
    );
  const hasAbout = about !== undefined && !isTyping;
  const room =
    hasAbout && !isAboutLast
      ? answerContextRoom({
          maxHeight: props.maxHeight,
          around: ANSWER_CARD_HEAD + heights.above + heights.below,
          context: heights.context,
        })
      : null;
  const isCut = room !== null && heights.context > room + 1;
  const whole = heights.above + (about === undefined ? 0 : heights.context) + heights.below;
  const tell = useEffectEvent((height: number) => {
    if (!isTyping) props.onHeight?.(height);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- how tall the answers are is known only once they are laid out, and what is over them gets the rest
  useEffect(() => tell(whole), [whole]);
  const heading = props.heading ? (
    <AppText
      textRole="footnote"
      accessibilityRole="header"
      className="px-4 pt-2 font-t3-medium text-foreground-muted"
    >
      {props.heading}
    </AppText>
  ) : null;
  return (
    <ScrollView
      ref={scroller}
      className="shrink"
      style={{ flexGrow: 0 }}
      alwaysBounceVertical={false}
      scrollEnabled={room === null}
      keyboardShouldPersistTaps="always"
      scrollEventThrottle={32}
      onScroll={({ nativeEvent }) => {
        offset.current = nativeEvent.contentOffset.y;
      }}
      onLayout={({ nativeEvent: { layout } }) =>
        setView((known) => ({ ...known, height: layout.height }))
      }
      onContentSizeChange={(_width, content) => setView((known) => ({ ...known, content }))}
    >
      <Pressable
        accessible={false}
        onPress={isTyping ? props.onRead : undefined}
        onLayout={({ nativeEvent }) => measure("above", nativeEvent.layout.height)}
      >
        {props.notice}
        {isTyping ? null : props.lead}
        {props.named ? null : (
          <AppText
            selectable={!isTyping}
            textRole="body"
            className="px-4 font-t3-medium text-foreground"
          >
            {question.question}
          </AppText>
        )}
        {isTyping ? heading : null}
      </Pressable>
      {hasAbout && !isAboutLast ? (
        <View>
          <ScrollView
            nestedScrollEnabled
            alwaysBounceVertical={false}
            scrollEnabled={isCut}
            style={room === null ? undefined : { maxHeight: room }}
            scrollEventThrottle={32}
            onScroll={({ nativeEvent }) => {
              if (room !== null) setAtEnd(heights.context - room - nativeEvent.contentOffset.y < 4);
            }}
          >
            <View
              className="gap-3 px-4 pb-1 pt-2"
              onLayout={({ nativeEvent }) => measure("context", nativeEvent.layout.height)}
            >
              {about}
            </View>
          </ScrollView>
          {isCut && !isAtEnd ? (
            <ForkTextFade
              testID="fork-answer-more"
              color={colors["--color-composer-panel"]}
              // All of a cut line, also of a large one.
              height={Math.max(FADE_HEIGHT, 30 * fontScale)}
            />
          ) : null}
        </View>
      ) : null}
      <View
        onLayout={({ nativeEvent: { layout } }) => {
          measure("below", layout.height);
          setList((known) => (known.below === layout.y ? known : { ...known, below: layout.y }));
        }}
      >
        {isTyping ? null : props.action}
        {isTyping ? null : heading}
        {props.error ? <AnswerCardError>{props.error}</AnswerCardError> : null}
        <View
          className={props.named ? "px-2 pb-1" : "px-2 pb-1 pt-1.5"}
          onLayout={({ nativeEvent: { layout } }) =>
            setList((known) => (known.top === layout.y ? known : { ...known, top: layout.y }))
          }
        >
          <QuestionOptions
            question={question}
            // The words beside a choice do not take its place, as they do in a provider's form.
            draft={{ selectedOptionValues: [...props.picked] }}
            disabled={props.disabled}
            onPlace={(value, place) =>
              setRows((known) =>
                known[value]?.top === place.top && known[value].height === place.height
                  ? known
                  : { ...known, [value]: place },
              )
            }
            tinted
            lineAfter={props.lastOutcome}
            onSelect={props.onSelect}
            renderPreview={props.renderPreview}
          />
        </View>
        {props.sends ? <AnswerCardNote>{props.sends}</AnswerCardNote> : null}
      </View>
      {hasAbout && isAboutLast ? (
        <View
          className="gap-3 px-4 pb-3 pt-1"
          onLayout={({ nativeEvent }) => measure("context", nativeEvent.layout.height)}
        >
          {about}
        </View>
      ) : null}
      <View className="h-px bg-border" />
    </ScrollView>
  );
}
