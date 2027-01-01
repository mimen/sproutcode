import { useNavigation } from "@react-navigation/native";
import { sendsChoice } from "@t3tools/client-runtime/state/fork-answering";
import { forkInboxEntryId } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxLabel,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { useGT } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, {
  runOnJS,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Menu } from "../../components/ui/Menu";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { useInboxBots } from "../../state/fork-inbox-list";
import { setComposerDraftText } from "../../state/use-composer-drafts";
import type { ForkQuestions, useForkQuestionAnswer } from "../../state/use-fork-questions";
import { ForkPullRequestCard } from "../inbox/ForkPullRequestCard";
import { InboxKindIcon, useInboxKinds } from "../inbox/InboxFacts";
import { useInboxPictures } from "../inbox/InboxQuestionCard";
import { InboxTalk } from "../inbox/InboxTalk";
import { useInboxEntryMenu } from "../inbox/useInboxEntryMenu";
import { CustomSnoozeSheet } from "./CustomSnoozeSheet";
import { ANSWER_CARD_HEAD, answerCardMaxHeight, answerContextRoom } from "./forkAnswerCardLayout";
import { ForkPriorAnswers } from "./ForkPriorAnswers";
import { QuestionMarkdown, QuestionOptions } from "./ForkQuestionCard";
import { QuestionPicture } from "./forkQuestionImages";

type Answer = ReturnType<typeof useForkQuestionAnswer>;

/** The request the composer has open, on top of its row: all there is to it, and the way around. */
export function ForkAnswerCard(props: {
  readonly questions: ForkQuestions;
  readonly answer: Answer;
  readonly workspaceRoot: string | null;
  /** The keyboard is up for the composer, so what was read makes room for what is written. */
  readonly isTyping: boolean;
  readonly rowHeight: SharedValue<number | null> | undefined;
  readonly filesHeight: number;
  readonly bottomInset: number;
}) {
  const { questions, rowHeight, filesHeight, bottomInset } = props;
  const { request, current, isShelved } = questions;
  const insets = useSafeAreaInsets();
  const bar = useBarOverlap();
  // Android's screen starts under its bar, which the window's height does not know.
  const top = Platform.OS === "android" ? insets.top + 56 : bar;
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useReanimatedKeyboardAnimation();
  const limit = { windowHeight, top, bottom: bottomInset, filesHeight };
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
  if (!current && !request) return null;
  return (
    <Animated.View testID="fork-answer-card" style={style}>
      <Head questions={questions} answer={props.answer} />
      {isShelved ? null : request && (!current || current.onComposer) ? (
        <Body key={request.questions[0]!.id} {...props} request={request} maxHeight={resting} />
      ) : (
        <Elsewhere questions={questions} />
      )}
    </Animated.View>
  );
}

function Control(props: {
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

/** What it is about, its other actions, the ones beside it, and the two ways to put it away. */
function Head({ questions, answer }: { questions: ForkQuestions; answer: Answer }) {
  const gt = useGT();
  const kinds = useInboxKinds();
  const { current, request, items, isShelved } = questions;
  const category = current?.entry.category ?? "decision";
  const topic =
    current?.topic ||
    (request && forkInboxLabel(request)) ||
    current?.entry.title ||
    kinds(category).one;
  const at = items.findIndex(({ key }) => key === current?.key) + 1;
  const name = (
    <>
      <InboxKindIcon category={category} via={current?.entry.via} size={16} />
      <AppText
        textRole="footnote"
        numberOfLines={1}
        className="shrink font-t3-medium text-adaptive-indigo-600-300"
      >
        {topic}
      </AppText>
    </>
  );
  return (
    <View className="flex-row items-center pl-4 pr-1" style={{ height: ANSWER_CARD_HEAD }}>
      {isShelved ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Open request` + ", " + topic}
          className="h-[44px] min-w-0 flex-1 flex-row items-center gap-[7px] active:opacity-60"
          onPress={() => questions.onShelve(false)}
        >
          {name}
        </Pressable>
      ) : (
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={topic}
          className="min-w-0 flex-1 flex-row items-center gap-[7px]"
        >
          {name}
        </View>
      )}
      {current && request && current.onComposer && !isShelved && questions.canOperate ? (
        <More questions={questions} entry={current.entry} answer={answer} request={request} />
      ) : null}
      {items.length > 1 ? (
        <>
          <Control
            icon="chevron.left"
            label={gt`Previous request`}
            width={34}
            onPress={() => questions.onStep(-1)}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`${{ index: at }} of ${{ total: items.length }}`}
            accessibilityHint={gt`Shows all requests`}
            className="h-[44px] min-w-7 items-center justify-center active:opacity-60"
            onPress={() => questions.setListing(true)}
          >
            <AppText textRole="footnote" className="font-t3-medium tabular-nums">
              {`${at}/${items.length}`}
            </AppText>
          </Pressable>
          <Control
            icon="chevron.right"
            label={gt`Next request`}
            width={34}
            onPress={() => questions.onStep(1)}
          />
        </>
      ) : null}
      <Control
        icon={isShelved ? "chevron.up" : "chevron.down"}
        label={isShelved ? gt`Open request` : gt`Fold request`}
        expanded={!isShelved}
        width={40}
        onPress={() => questions.onShelve(!isShelved)}
      />
      <Control icon="xmark" label={gt`Back to the chat`} width={40} onPress={questions.leave} />
    </View>
  );
}

/** What can be done with it besides answering it. */
function More(props: {
  readonly questions: ForkQuestions;
  readonly entry: NonNullable<ForkQuestions["current"]>["entry"];
  readonly answer: Answer;
  readonly request: ThreadPendingUserInput;
}) {
  const gt = useGT();
  const { questions, answer } = props;
  const [isCustom, setCustom] = useState(false);
  const menu = useInboxEntryMenu({
    entry: props.entry,
    bots: useInboxBots(),
    nowMs: questions.nowMs,
    onShowInChat: () => {},
    onCustomSnooze: () => setCustom(true),
    onClosed: () => {},
  });
  const actions = [
    ...menu.actions.filter(({ id }) => id === "snooze"),
    ...(props.request.dismissible ? menu.dismiss : []),
  ];
  if (actions.length === 0) return null;
  return (
    <>
      <Menu
        accessible
        accessibilityRole="button"
        accessibilityLabel={gt`More request actions`}
        actions={actions}
        onPressAction={({ nativeEvent: { event } }) => {
          // Dismissed here it can be undone here.
          if (event === "dismiss") void answer.dismiss();
          else menu.run(event);
        }}
      >
        <View className="h-[44px] w-10 items-center justify-center">
          <SymbolView
            name="ellipsis"
            size={16}
            weight="semibold"
            tintColorClassName="accent-icon-muted"
          />
        </View>
      </Menu>
      {isCustom && answer.snooze ? (
        <CustomSnoozeSheet onClose={() => setCustom(false)} onSnooze={answer.snooze} />
      ) : null}
    </>
  );
}

/** One whose buttons are somewhere else. */
function Elsewhere({ questions }: { questions: ForkQuestions }) {
  const gt = useGT();
  const navigation = useNavigation();
  const { current } = questions;
  if (!current) return null;
  return (
    <View className="flex-row items-center px-4 pb-2">
      {current.itemId ? (
        <AppText textRole="footnote" className="text-foreground-muted">
          {gt`Answer it in the chat`}
        </AppText>
      ) : (
        <Button
          size="compact"
          label={gt`Open in Inbox`}
          onPress={() =>
            navigation.navigate("ForkInboxItem", { item: forkInboxEntryId(current.entry) })
          }
        />
      )}
    </View>
  );
}

/** The question changed or closed while the user was writing. */
function Notice({ questions }: { questions: ForkQuestions }) {
  const gt = useGT();
  const { conflict, request } = questions;
  if (!conflict || !request) return null;
  const isRevised = conflict === "revised";
  return (
    <View
      accessibilityLiveRegion="polite"
      className="flex-row flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2"
    >
      <AppText textRole="footnote" className="min-w-0 shrink text-warning-foreground">
        {isRevised
          ? gt`This question changed while you were writing`
          : conflict === "answered"
            ? gt`Already answered somewhere else. Your reply was not sent`
            : gt`This question was closed. Your reply was not sent`}
      </AppText>
      <Button
        size="compact"
        label={isRevised ? gt`Reply to the new version` : gt`Move to message`}
        onPress={() =>
          isRevised ? questions.onUseNewVersion() : questions.onMoveToMessage(request.requestId)
        }
      />
    </View>
  );
}

/** The question, what it rests on, its options, and what of it goes out. */
function Body(props: {
  readonly questions: ForkQuestions;
  readonly answer: Answer;
  readonly request: ThreadPendingUserInput;
  readonly workspaceRoot: string | null;
  readonly isTyping: boolean;
  /** With the keyboard down. */
  readonly maxHeight: number;
}) {
  const gt = useGT();
  const { questions, answer, request, isTyping } = props;
  const question = request.questions[0]!;
  const ref = questions.ref!;
  const place = { ...ref, workspaceRoot: props.workspaceRoot };
  const disabled =
    !questions.canOperate ||
    questions.conflict !== null ||
    questions.isDone(request.requestId) ||
    request.responseCapability === "not_resumable" ||
    answer.snoozing;
  // The words beside a choice do not take its place, as they do in a provider's form.
  const draft = { selectedOptionValues: answer.picked };
  const images = useInboxPictures({
    single: question,
    draft,
    select: (_question, value) => answer.select(value),
    place,
  });
  const [heights, setHeights] = useState({ above: 0, context: 0, below: 0 });
  const measure = (part: keyof typeof heights, height: number) =>
    setHeights((known) =>
      Math.abs(known[part] - height) < 1 ? known : { ...known, [part]: height },
    );
  const room = isTyping
    ? null
    : answerContextRoom({
        maxHeight: props.maxHeight,
        around: ANSWER_CARD_HEAD + heights.above + heights.below,
        context: heights.context,
      });
  const isCut = room !== null && heights.context > room + 1;
  const item = questions.itemOf(request);
  const labels = answer.picked.map(
    (value) =>
      question.options.find((option) => (option.value ?? option.label.trim()) === value)?.label ??
      value,
  );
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
        onPress={isTyping ? questions.blur : undefined}
        onLayout={({ nativeEvent }) => measure("above", nativeEvent.layout.height)}
      >
        <Notice questions={questions} />
        <AppText
          selectable={!isTyping}
          textRole="body"
          className="px-4 font-t3-medium text-foreground"
        >
          {question.question}
        </AppText>
      </Pressable>
      {isTyping ? null : (
        <View>
          <ScrollView
            nestedScrollEnabled
            alwaysBounceVertical={false}
            scrollEnabled={isCut}
            style={room === null ? undefined : { maxHeight: room }}
            contentContainerClassName="gap-3 px-4 pb-1 pt-2"
            onContentSizeChange={(_width, height) => measure("context", height)}
          >
            <Talk questions={questions} request={request} />
            {question.forkContext ? (
              <QuestionMarkdown value={question.forkContext} {...place} scale={0.94} />
            ) : null}
            <ForkPullRequestCard threadRef={ref} item={item} />
            {(question.forkRevision ?? 0) > 1 && !questions.conflict ? (
              <ForkPriorAnswers disabled={disabled} {...ref} request={request} />
            ) : null}
          </ScrollView>
          {isCut ? (
            <View
              pointerEvents="none"
              className="absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-composer-panel to-composer-panel/0"
            />
          ) : null}
        </View>
      )}
      <View onLayout={({ nativeEvent }) => measure("below", nativeEvent.layout.height)}>
        {answer.error ? (
          <AppText
            accessibilityLiveRegion="polite"
            textRole="footnote"
            className="px-4 pt-1 text-danger-foreground"
          >
            {answer.error}
          </AppText>
        ) : null}
        <View className="px-2 pb-1 pt-1.5">
          <QuestionOptions
            question={question}
            draft={draft}
            disabled={disabled}
            brief={isTyping}
            tinted
            onSelect={answer.select}
            renderPreview={(preview, value) => (
              <Preview
                picture={images.pictures.get(value)}
                onOpen={() => images.open(value)}
                otherwise={<QuestionMarkdown value={preview} {...place} />}
              />
            )}
          />
        </View>
        {answer.hasWords && question.options.length > 0 ? (
          <AppText
            accessibilityLiveRegion="polite"
            textRole="label"
            className="px-4 pb-1.5 text-foreground-muted"
          >
            {labels.length === 0
              ? sendsChoice(question)
                ? gt`Only your words go out. Pick an option to send it too.`
                : gt`Only your words go out.`
              : sendsChoice(question)
                ? gt`Your words go out with “${{ choice: labels.join(", ") }}”`
                : gt`Only your words go out. “${{ choice: labels.join(", ") }}” is not sent.`}
          </AppText>
        ) : null}
      </View>
      <View className="h-px bg-border" />
      {images.viewer}
    </ScrollView>
  );
}

function Preview(props: {
  readonly picture:
    | (Parameters<typeof QuestionPicture>[0]["picture"] & { name: string })
    | undefined;
  readonly onOpen: () => void;
  readonly otherwise: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const { picture } = props;
  return (
    <View className="pb-2 pl-8">
      {picture ? (
        <QuestionPicture
          picture={picture}
          width={Math.min(width, 720) - 88}
          label={picture.name}
          onPress={props.onOpen}
        />
      ) : (
        props.otherwise
      )}
    </View>
  );
}

/** What was said about it: the user's words and what the agent made of them. */
export function Talk(props: {
  readonly questions: ForkQuestions;
  readonly request: ThreadPendingUserInput;
}) {
  const { questions, request } = props;
  const bots = useInboxBots();
  const entry = questions.entryOf(request);
  const exchange = questions.exchangeOf(request);
  if (exchange.latest.length === 0) return null;
  return (
    <InboxTalk
      inline
      entry={entry}
      item={questions.itemOf(request)}
      exchange={exchange}
      run={undefined}
      bots={bots}
      nowMs={questions.nowMs}
      onEdit={(text) => {
        if (questions.draftKey) setComposerDraftText(questions.draftKey, text);
      }}
    />
  );
}

/** Opens the list of what the thread asks, from the composer's own buttons. */
export function ForkRequestsButton(props: {
  readonly questions: ForkQuestions;
  readonly size: number;
}) {
  const gt = useGT();
  const { items, snoozed, setListing } = props.questions;
  const count = items.length;
  if (count + snoozed.length === 0) return null;
  const tint = count > 0 ? "accent-adaptive-indigo-600-300" : "accent-icon-muted";
  return (
    <Pressable
      testID="fork-requests"
      accessibilityRole="button"
      accessibilityLabel={gt`Requests` + ", " + String(count || snoozed.length)}
      className="h-[44px] min-w-[44px] shrink-0 flex-row items-center justify-center gap-1 px-1.5 active:opacity-70"
      onPress={() => setListing(true)}
    >
      <SymbolView
        name={count > 0 ? "list.bullet" : "clock"}
        size={props.size}
        tintColorClassName={tint}
      />
      {count > 0 ? (
        <AppText
          textRole="body"
          className="font-t3-medium tabular-nums text-adaptive-indigo-600-300"
        >
          {String(count)}
        </AppText>
      ) : null}
    </Pressable>
  );
}
