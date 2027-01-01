import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import { useGT } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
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
import { cn } from "../../lib/cn";
import { ANSWER_CARD_HEAD, answerCardMaxHeight, answerContextRoom } from "./forkAnswerCardLayout";
import { QuestionOptions, useBodyLine } from "./ForkQuestionCard";

/** Fork: the card on the composer, for a thread's request and for a task. */

/** How tall the card may be, as it is animated, and where that settles with the keyboard down. */
export function useAnswerCardHeight(input: {
  readonly rowHeight: SharedValue<number | null> | undefined;
  readonly filesHeight: number;
  readonly bottomInset: number;
}) {
  const { rowHeight } = input;
  const insets = useSafeAreaInsets();
  const bar = useBarOverlap();
  // Android's screen starts under its bar, which the window's height does not know.
  const top = Platform.OS === "android" ? insets.top + 56 : bar;
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useReanimatedKeyboardAnimation();
  const limit = { windowHeight, top, bottom: input.bottomInset, filesHeight: input.filesHeight };
  const style = useAnimatedStyle(() => ({
    maxHeight: answerCardMaxHeight({
      ...limit,
      keyboardHeight: -keyboard.height.get(),
      rowHeight: rowHeight?.get() ?? null,
    }),
  }));
  const [resting, setResting] = useState(() =>
    answerCardMaxHeight({ ...limit, keyboardHeight: 0, rowHeight: null }),
  );
  useAnimatedReaction(
    () => answerCardMaxHeight({ ...limit, keyboardHeight: 0, rowHeight: rowHeight?.get() ?? null }),
    (next, previous) => {
      if (next !== previous) runOnJS(setResting)(next);
    },
  );
  return { style, resting };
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

function AnswerCardNext({ names }: { readonly names: readonly string[] }) {
  const gt = useGT();
  return (
    <View className="min-h-9 flex-row items-center gap-3 border-t border-border px-4 py-1.5">
      <AppText textRole="footnote" className="text-foreground-muted">
        {gt({ context: "the questions that come after this one" })`Next`}
      </AppText>
      <AppText
        textRole="footnote"
        numberOfLines={1}
        className="min-w-0 flex-1 text-foreground-muted"
      >
        {names.join(", ")}
      </AppText>
    </View>
  );
}

/** The questions answered before this one, a line each, which lead back to them. */
export function AnswerCardBefore(props: {
  readonly lines: readonly {
    readonly key: string;
    readonly label: string | null;
    readonly answer: string | null;
  }[];
  readonly isTyping: boolean;
  /** Of the card, so that a few lines of large text leave room for the question. */
  readonly maxHeight: number;
  readonly onOpen: (key: string) => void;
}) {
  const gt = useGT();
  if (props.lines.length === 0) return null;
  return (
    <ScrollView
      className="border-b border-border"
      style={{ flexGrow: 0, maxHeight: props.maxHeight * 0.4 }}
      alwaysBounceVertical={false}
      keyboardShouldPersistTaps="always"
    >
      {props.lines.map(({ key, label, answer }) => {
        const said = answer ?? gt({ context: "a question left without an answer" })`Skipped`;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={label === null ? said : `${label}: ${said}`}
            accessibilityHint={gt`Changes this answer`}
            className={cn(
              "flex-row items-center gap-2 px-4 active:opacity-60",
              props.isTyping ? "min-h-9" : "min-h-[44px]",
            )}
            onPress={() => props.onOpen(key)}
          >
            <SymbolView
              name={answer === null ? "minus" : "checkmark"}
              size={12}
              weight="semibold"
              tintColorClassName={
                answer === null ? "accent-foreground-muted" : "accent-adaptive-emerald-600-400"
              }
            />
            {label === null ? null : (
              <AppText
                textRole="footnote"
                numberOfLines={1}
                className="w-[36%] text-foreground-muted"
              >
                {label}
              </AppText>
            )}
            <AppText
              textRole="footnote"
              numberOfLines={1}
              className={cn("min-w-0 flex-1", answer === null && "text-foreground-muted")}
            >
              {said}
            </AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** One question, what it rests on, its options, and what of it goes out. */
export function AnswerCardBody(props: {
  readonly question: ThreadPendingUserInput["questions"][number];
  /** The card's heading has the question, so the body starts with its options. */
  readonly named?: boolean;
  readonly picked: readonly string[];
  readonly disabled: boolean;
  /** The keyboard is up, so what was read makes room for what is written. */
  readonly isTyping: boolean;
  /** With the keyboard down. */
  readonly maxHeight: number;
  /** Puts the keyboard away. */
  readonly onRead: () => void;
  readonly onSelect: (value: string) => void;
  readonly renderPreview: (markdown: string, value: string) => ReactNode;
  readonly notice?: ReactNode;
  /** What it rests on, which scrolls by itself where the options leave it room. */
  readonly about?: ReactNode;
  readonly error: string | null;
  readonly sends: string | null;
  /** The option the ones after it stand apart from. */
  readonly lastOutcome?: string | undefined;
  /** The names of the questions that follow this one. */
  readonly next?: readonly string[];
}) {
  const { question, isTyping, about } = props;
  const [heights, setHeights] = useState({ above: 0, context: 0, below: 0 });
  const measure = (part: keyof typeof heights, height: number) =>
    setHeights((known) =>
      Math.abs(known[part] - height) < 1 ? known : { ...known, [part]: height },
    );
  const hasAbout = about !== undefined && !isTyping;
  const room = hasAbout
    ? answerContextRoom({
        maxHeight: props.maxHeight,
        around: ANSWER_CARD_HEAD + heights.above + heights.below,
        context: heights.context,
      })
    : null;
  const isCut = room !== null && heights.context > room + 1;
  return (
    <ScrollView
      className="shrink"
      style={{ flexGrow: 0 }}
      alwaysBounceVertical={false}
      scrollEnabled={room === null}
      keyboardShouldPersistTaps="always"
    >
      <Pressable
        accessible={false}
        onPress={isTyping ? props.onRead : undefined}
        onLayout={({ nativeEvent }) => measure("above", nativeEvent.layout.height)}
      >
        {props.notice}
        {props.named ? null : (
          <AppText
            selectable={!isTyping}
            textRole="body"
            className="px-4 font-t3-medium text-foreground"
          >
            {question.question}
          </AppText>
        )}
      </Pressable>
      {hasAbout ? (
        <View>
          <ScrollView
            nestedScrollEnabled
            alwaysBounceVertical={false}
            scrollEnabled={isCut}
            style={room === null ? undefined : { maxHeight: room }}
            contentContainerClassName="gap-3 px-4 pb-1 pt-2"
            onContentSizeChange={(_width, height) => measure("context", height)}
          >
            {about}
          </ScrollView>
          {isCut ? (
            <View
              pointerEvents="none"
              className="absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-composer-panel to-composer-panel/0"
            />
          ) : null}
        </View>
      ) : null}
      <View onLayout={({ nativeEvent }) => measure("below", nativeEvent.layout.height)}>
        {props.error ? <AnswerCardError>{props.error}</AnswerCardError> : null}
        <View className={props.named ? "px-2 pb-1" : "px-2 pb-1 pt-1.5"}>
          <QuestionOptions
            question={question}
            // The words beside a choice do not take its place, as they do in a provider's form.
            draft={{ selectedOptionValues: [...props.picked] }}
            disabled={props.disabled}
            brief={isTyping}
            tinted
            lineAfter={props.lastOutcome}
            onSelect={props.onSelect}
            renderPreview={props.renderPreview}
          />
        </View>
        {props.sends ? <AnswerCardNote>{props.sends}</AnswerCardNote> : null}
        {props.next?.length ? <AnswerCardNext names={props.next} /> : null}
      </View>
      <View className="h-px bg-border" />
    </ScrollView>
  );
}
