import { useNavigation } from "@react-navigation/native";
import { isEditableEmailDraft } from "@t3tools/client-runtime/state/fork-bots";
import { sendsChoice } from "@t3tools/client-runtime/state/fork-answering";
import {
  asksForAccess,
  forkItemTopic,
  forkShipRepeats,
} from "@t3tools/client-runtime/state/fork-item";
import { forkRepeatsDays } from "@t3tools/client-runtime/state/fork-draft-days";
import { forkInboxEntryId } from "@t3tools/client-runtime/state/fork-inbox-list";
import { type ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import { withoutForkFacts } from "@t3tools/contracts/forkInboxFacts";
import { useGT } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import Animated, { type SharedValue } from "react-native-reanimated";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Menu } from "../../components/ui/Menu";
import { cn } from "../../lib/cn";
import { useInboxBots } from "../../state/fork-inbox-list";
import type { ForkQuestions, useForkQuestionAnswer } from "../../state/use-fork-questions";
import { ForkPullRequestCard } from "../inbox/ForkPullRequestCard";
import { InboxShipAction } from "../inbox/InboxItemAction";
import { InboxKindIcon, useInboxKinds } from "../inbox/InboxFacts";
import { useCalendarWords } from "../inbox/InboxCalendar";
import { TaskFacts } from "../inbox/InboxTaskCard";
import { InboxItemAction } from "../inbox/InboxItemAction";
import { useInboxPictures } from "../inbox/InboxQuestionCard";
import { useInboxEntryMenu } from "../inbox/useInboxEntryMenu";
import { CustomSnoozeSheet } from "./CustomSnoozeSheet";
import { ANSWER_CARD_HEAD, DAYS_SHARE } from "./forkAnswerCardLayout";
import {
  AnswerCardBody,
  AnswerCardControl,
  AnswerCardTopic,
  useAnswerCardHeight,
  usePullAway,
} from "./ForkAnswerCardParts";
import { ForkAccessBody } from "./ForkAccessBody";
import { type AnswersUnderDays, ForkDaysBody } from "./ForkDaysBody";
import { ForkDraftBody } from "./ForkDraftBody";
import { DraftAppIcon, DraftTo } from "./ForkDraftTo";
import type { CommaDraftItem } from "./useOpenDraft";
import { ForkPriorAnswers } from "./ForkPriorAnswers";
import { ForkPickTags, PICK_TAGS_HEIGHT } from "./ForkPickTags";
import { QuestionMarkdown } from "./ForkQuestionCard";
import { QuestionPicture } from "./forkQuestionImages";
import { ForkRequestTalk } from "./ForkRequestTalk";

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
  /** The user writes in a field of the card, and the composer's row is away. */
  readonly isRowFolded: boolean;
  readonly onWriting: (isWriting: boolean) => void;
  readonly onShowReply: () => void;
}) {
  const { questions } = props;
  const gt = useGT();
  const { request, current, isShelved } = questions;
  const { style, resting, now } = useAnswerCardHeight({
    ...props,
    share: request?.questions[0]?.forkFacts?.category === "date" ? DAYS_SHARE : undefined,
  });
  const pull = usePullAway(props.isRowFolded, questions.blur);
  const [headHeight, setHeadHeight] = useState(ANSWER_CARD_HEAD);
  const item = request && questions.itemOf(request);
  /** One its agent still asks about is answered as a question first. */
  const draft = item?.type === "comma_draft" && item.forkQuestion === undefined ? item : null;
  const words = useCalendarWords();
  const repeatsDays =
    props.answer.days !== undefined &&
    draft?.forkContext !== undefined &&
    forkRepeatsDays(props.answer.days, draft.forkContext, gt`The times you picked`, words);
  const secret = current?.secret ?? null;
  const question = request && (!current || current.onComposer) ? request.questions[0]! : null;
  if (!current && !request) return null;
  return (
    <Animated.View testID="fork-answer-card" style={style} {...pull}>
      {draft && !isShelved ? (
        <View onLayout={({ nativeEvent }) => setHeadHeight(nativeEvent.layout.height)}>
          <DraftHead questions={questions} answer={props.answer} item={draft} />
        </View>
      ) : (
        <Head questions={questions} answer={props.answer} />
      )}
      {isShelved ? null : secret || asksForAccess(question) ? (
        <ForkAccessBody
          key={secret?.id ?? question!.id}
          questions={questions}
          answer={props.answer}
          secret={secret}
          isTyping={props.isTyping}
          maxHeight={now - ANSWER_CARD_HEAD}
          onWriting={props.onWriting}
        />
      ) : question?.forkFacts?.category === "date" ? (
        <ForkDaysBody
          key={question.id}
          questions={questions}
          answer={props.answer}
          request={request!}
          isTyping={props.isTyping}
          resting={resting}
          now={now}
          onWriting={props.onWriting}
        >
          {(around) => (
            <Body
              {...props}
              request={around.request}
              around={around}
              maxHeight={around.maxHeight}
            />
          )}
        </ForkDaysBody>
      ) : draft ? (
        <ForkDraftBody
          key={draft.id}
          environmentId={questions.ref!.environmentId}
          item={draft}
          disabled={
            !questions.canOperate || questions.conflict !== null || questions.isDone(draft.id)
          }
          lead={props.answer.lead}
          error={props.answer.error}
          maxHeight={now - headHeight}
          onRelease={props.answer.onRelease}
          onSend={props.answer.sendDraft}
          onDiscard={props.answer.discardDraft}
          onWriting={props.onWriting}
          onShowReply={props.onShowReply}
          days={props.answer.days && { of: props.answer.days, nowMs: questions.nowMs }}
          about={
            <View className="gap-2 px-4">
              <ForkRequestTalk questions={questions} request={request!} />
              {draft.forkContext && !repeatsDays ? (
                <QuestionMarkdown
                  value={draft.forkContext}
                  {...questions.ref!}
                  workspaceRoot={props.workspaceRoot}
                  scale={0.94}
                />
              ) : null}
            </View>
          }
        />
      ) : request && (!current || current.onComposer) ? (
        <Body key={request.questions[0]!.id} {...props} request={request} maxHeight={resting} />
      ) : (
        <Elsewhere questions={questions} />
      )}
    </Animated.View>
  );
}

/** What it is about, its other actions, the ones beside it, and the two ways to put it away. */
function Head({ questions, answer }: { questions: ForkQuestions; answer: Answer }) {
  const gt = useGT();
  const kinds = useInboxKinds();
  const { current, request, isShelved } = questions;
  const category = current?.entry.category ?? "decision";
  const asked = request?.questions[0];
  const isNamedByTitle =
    asked?.forkTask === true || (asked?.forkFacts?.category === "date" && !isShelved);
  const topic =
    (isNamedByTitle && current?.entry.title) ||
    current?.topic ||
    (request && forkItemTopic(request)) ||
    (!request && current?.entry.title) ||
    kinds(category);
  const name = (
    <AnswerCardTopic
      icon={<InboxKindIcon of={current?.entry ?? { category }} size={16} />}
      topic={topic}
    />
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
      <Controls questions={questions} answer={answer} />
    </View>
  );
}

/** A draft's name is who it goes to. Beside other requests or with large text the buttons go under it. */
function DraftHead(props: { questions: ForkQuestions; answer: Answer; item: CommaDraftItem }) {
  const gt = useGT();
  const { fontScale } = useWindowDimensions();
  const { questions, item } = props;
  const hasTwoRows = questions.items.length > 1 || fontScale > 1.4;
  return (
    <View className={cn("pl-4 pr-1 pt-0.5", !hasTwoRows && "flex-row items-start")}>
      <View accessibilityRole="header" className={cn("flex-row", !hasTwoRows && "min-w-0 flex-1")}>
        {isEditableEmailDraft(item) ? (
          <View className="flex-row items-center gap-2">
            <DraftAppIcon item={item} />
            <AppText className="font-t3-medium text-foreground">{gt`Gmail`}</AppText>
          </View>
        ) : (
          <DraftTo item={item} />
        )}
      </View>
      <View className="flex-row items-center justify-end">
        <Controls questions={questions} answer={props.answer} />
      </View>
    </View>
  );
}

/** Its other actions, the ones beside it, and the two ways to put it away. */
function Controls({ questions, answer }: { questions: ForkQuestions; answer: Answer }) {
  const gt = useGT();
  const { current, request, items, isShelved } = questions;
  const at = items.findIndex(({ key }) => key === current?.key) + 1;
  return (
    <>
      {current && request && current.onComposer && !isShelved && questions.canOperate ? (
        <More questions={questions} entry={current.entry} answer={answer} request={request} />
      ) : null}
      {items.length > 1 ? (
        <>
          <AnswerCardControl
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
            onPress={() => questions.list.show()}
          >
            <AppText textRole="footnote" className="font-t3-medium tabular-nums">
              {`${at}/${items.length}`}
            </AppText>
          </Pressable>
          <AnswerCardControl
            icon="chevron.right"
            label={gt`Next request`}
            width={34}
            onPress={() => questions.onStep(1)}
          />
        </>
      ) : null}
      <AnswerCardControl
        icon={isShelved ? "chevron.up" : "chevron.down"}
        label={isShelved ? gt`Open request` : gt`Fold request`}
        expanded={!isShelved}
        width={40}
        onPress={() => questions.onShelve(!isShelved)}
      />
      <AnswerCardControl
        icon="xmark"
        label={gt`Back to the chat`}
        width={40}
        onPress={questions.leave}
      />
    </>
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
  /** What stands over the answers of a request about the user's days. */
  readonly around?: AnswersUnderDays;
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
  const images = useInboxPictures({
    single: question,
    draft: { selectedOptionValues: answer.picked },
    select: (_question, value) => answer.select(value),
    place,
  });
  const item = questions.itemOf(request);
  const ships = questions.shipsOf(request);
  // Older apps read the facts in the text. Under a task they have rows of their own.
  const context =
    question.forkContext && question.forkTask
      ? withoutForkFacts(question.forkContext, question.forkFacts?.facts)
      : question.forkContext;
  const choice = answer.picked
    .map(
      (value) =>
        question.options.find((option) => (option.value ?? option.label.trim()) === value)?.label ??
        value,
    )
    .join(", ");
  const sends = !choice
    ? sendsChoice(question)
      ? gt`Only your words go out. Pick an option to send it too.`
      : gt`Only your words go out.`
    : sendsChoice(question)
      ? null
      : gt`Only your words go out. “${{ choice }}” is not sent.`;
  return (
    <>
      <AnswerCardBody
        question={question}
        named={
          props.around?.isNamed === true ||
          (question.forkTask === true && question.question === questions.current?.entry.title) ||
          (ships.length > 0 &&
            forkShipRepeats(
              question,
              `${questions.current?.topic ?? ""} ${questions.entryOf(request).title}`,
            ))
        }
        picked={answer.picked}
        disabled={disabled}
        isTyping={isTyping}
        maxHeight={props.maxHeight - (answer.tags.length > 0 ? PICK_TAGS_HEIGHT : 0)}
        onHeight={props.around?.onHeight}
        lead={props.around?.lead}
        isAboutLast={props.around !== undefined}
        isBrief={props.around?.isBrief}
        onRead={questions.blur}
        onSelect={answer.select}
        renderPreview={(preview, value) => (
          <AnswerPreview
            picture={images.pictures.get(value)}
            onOpen={() => images.open(value)}
            otherwise={<QuestionMarkdown value={preview} {...place} />}
          />
        )}
        notice={<Notice questions={questions} />}
        about={
          <>
            <ForkRequestTalk questions={questions} request={request} />
            {context ? <QuestionMarkdown value={context} {...place} scale={0.94} /> : null}
            {question.forkTask ? <TaskFacts facts={question.forkFacts?.facts} /> : null}
            {item.type === "user_input_request" ? (
              <ForkPullRequestCard threadRef={ref} item={item} />
            ) : null}
            {(question.forkRevision ?? 0) > 1 && !questions.conflict ? (
              <ForkPriorAnswers disabled={disabled} {...ref} request={request} />
            ) : null}
          </>
        }
        action={
          props.around?.action ? (
            props.around.action
          ) : question.forkTask ? (
            <View className="px-4 pb-2 pt-2">
              <InboxItemAction
                lead={answer.lead}
                icon="checkmark"
                label={gt`Mark done`}
                disabled={disabled}
                onPress={() => void answer.submit(true)}
              />
            </View>
          ) : ships.length > 0 ? (
            <View className="px-4 pb-1 pt-2">
              <InboxShipAction
                ships={ships}
                lead={answer.lead}
                disabled={disabled}
                onShip={answer.ship}
              />
            </View>
          ) : null
        }
        heading={
          props.around?.heading ??
          (ships.length > 0 && question.options.length > 0 ? gt`Instead of shipping` : undefined)
        }
        error={answer.error}
        sends={answer.hasWords && question.options.length > 0 ? sends : null}
      />
      <ForkPickTags tags={answer.tags} disabled={disabled} onClear={answer.select} />
      {images.viewer}
    </>
  );
}

/** What an option brings to look at, under its name. */
export function AnswerPreview(props: {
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

/** Opens the list of what the thread asks, from the composer's own buttons. */
export function ForkRequestsButton(props: {
  readonly questions: ForkQuestions;
  readonly size: number;
}) {
  const gt = useGT();
  const { items, snoozed, list } = props.questions;
  const count = items.length;
  const tint = count > 0 ? "accent-adaptive-indigo-600-300" : "accent-icon-muted";
  return (
    <Pressable
      testID="fork-requests"
      accessibilityRole="button"
      accessibilityLabel={gt`Requests` + ", " + String(count || snoozed.length)}
      className="h-[44px] min-w-[44px] shrink-0 flex-row items-center justify-center gap-1 px-1.5 active:opacity-70"
      onPress={list.show}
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
