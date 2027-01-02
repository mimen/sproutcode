import { useAtomValue } from "@effect/atom-react";
import {
  isPendingUserInputOptionSelected,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  snoozedQuestionUntil,
  type ThreadPendingUserInput,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  type ForkFeedPassages,
  isForkQuestionItem,
  recommendedOption,
  type ThreadFeedActivity,
} from "@t3tools/client-runtime/work-log/thread-feed";
import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { markdownProseDirection } from "@t3tools/shared/textDirection";
import { useGT } from "gt-react-native";
import { use, useState, type ReactNode } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { useScaledTextRole } from "../settings/appearance/useScaledTextRole";
import { ForkQuestionsContext } from "../../state/fork-questions-context";
import { type ForkQuestions } from "../../state/use-fork-questions";
import { questionAttachmentDraftsAtom } from "../../state/use-composer-drafts";
import { questionAttachmentDraftPrefix } from "../../state/question-attachments";
import { userInputDraftsByRequestKeyAtom } from "../../state/fork-answer-drafts";
import { ForkPullRequestCard } from "../inbox/ForkPullRequestCard";
import { InboxKindIcon } from "../inbox/InboxFacts";
import { ForkQuestionLead, forkQuestionLead } from "./ForkDecisionLink";
import { QUESTION_CARD } from "./forkQuestionPlaces";
import { ForkSnoozedMenu } from "./ForkQuestionLater";
import { QuestionText } from "./PendingUserInputCard";

type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
type Row = {
  readonly type: string;
  readonly activities?: ReadonlyArray<ThreadFeedActivity>;
};

/** An async question where it was asked. Open, it is a live card. Closed or snoozed, one line. */
export function ForkQuestionRow({
  row,
  children,
}: {
  readonly row: Row;
  readonly children: ReactNode;
}) {
  const projected =
    row.type === "activity-group" && row.activities?.length === 1
      ? row.activities[0]!.projectedItem
      : undefined;
  const item = projected?.item;
  if (
    projected?.visibility !== "local" ||
    item?.type !== "user_input_request" ||
    !isForkQuestionItem(item)
  )
    return children;
  return <OwnQuestion item={item}>{children}</OwnQuestion>;
}

function OwnQuestion({
  item,
  children,
}: {
  readonly item: QuestionItem;
  readonly children: ReactNode;
}) {
  const questions = use(ForkQuestionsContext);
  const request = questions?.pending.find((entry) => entry.requestId === item.requestId);
  if (!questions?.ref) return children;
  const left = request && questions.leftAs(request);
  const lead = left && forkQuestionLead(item, left.answer, left.isAnswer);
  if (lead)
    return (
      <View accessible accessibilityLabel={lead.label} className="px-0.5">
        <ForkQuestionLead {...lead} expanded={false} />
      </View>
    );
  if (!request)
    return (
      <>
        {children}
        {item.forkLanding ? (
          <ForkPullRequestCard threadRef={questions.ref} item={item} className="mb-3" />
        ) : null}
        {/* The composer already shows a reply it still holds. */}
        {questions.attached?.requestId !== item.requestId && !questions.isGone(item.requestId) && (
          <UnsentReply questions={questions} requestId={item.requestId} />
        )}
      </>
    );
  if (snoozedQuestionUntil(request.questions[0], questions.lastWokenMs))
    return (
      <View className="flex-row items-center">
        <View className="min-w-0 flex-1">{children}</View>
        <Wake questions={questions} request={request} />
      </View>
    );
  // The composer shows it whole.
  return children;
}

function Wake({
  questions,
  request,
}: {
  readonly questions: ForkQuestions;
  readonly request: ThreadPendingUserInput;
}) {
  const wake = questions.wakeActions.filter(({ id }) => id === request.requestId);
  return <ForkSnoozedMenu wakeActions={wake} />;
}

/** What the question rests on, folded away where the page around it already tells it. */
export function QuestionContext({ children }: { readonly children: ReactNode }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="min-h-[36px] flex-row items-center gap-1 self-start active:opacity-60"
        onPress={() => setOpen(!open)}
      >
        <AppText textRole="footnote" className="text-foreground-muted">
          {gt`Context`}
        </AppText>
        <SymbolView
          name={open ? "chevron.up" : "chevron.down"}
          size={10}
          tintColorClassName="accent-foreground-muted"
        />
      </Pressable>
      {open ? children : null}
    </>
  );
}

/** Points the reply box at a question. */
export function ReplyButton(props: {
  readonly topic: string;
  readonly attached: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { attached, disabled } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`Reply to ${{ topic: props.topic }}`}
      accessibilityState={{ disabled, selected: attached }}
      disabled={disabled}
      className="min-h-[44px] flex-row items-center gap-1.5 px-2 active:opacity-60"
      onPress={props.onPress}
    >
      <SymbolView
        name="arrow.turn.down.right"
        size={14}
        tintColorClassName={attached ? "accent-adaptive-indigo-600-300" : "accent-icon-muted"}
      />
      <AppText
        textRole="footnote"
        className={cn(
          "font-t3-medium",
          attached ? "text-adaptive-indigo-600-300" : "text-foreground-muted",
        )}
      >
        {attached ? gt`Replying` : gt`Reply`}
      </AppText>
    </Pressable>
  );
}

/** What was typed for a question while the reply box is elsewhere. Takes the room that is left. */
export function UnsentAnswer({ text, files }: { readonly text: string; readonly files: number }) {
  const gt = useGT();
  return (
    <AppText textRole="footnote" numberOfLines={1} className="min-w-0 flex-1 text-foreground-muted">
      {text || files > 0
        ? [gt`Not sent`, text, files > 0 && gt`Files: ${{ count: files }}`]
            .filter(Boolean)
            .join(" · ")
        : ""}
    </AppText>
  );
}

export { QUESTION_CARD };

export function QuestionMarkdown(props: {
  readonly value: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly workspaceRoot: string | null;
  /** The size of its text. More where it is what the page is read for, less beside other things. */
  readonly scale?: number;
}) {
  return (
    <QuestionText
      forkScale={props.scale}
      markdown={props.value}
      environmentId={props.environmentId}
      threadId={props.threadId}
      workspaceRoot={props.workspaceRoot}
      setDirection={markdownProseDirection(props.value)}
      preserveSoftBreaks
    />
  );
}

export function AnswerButton(props: {
  readonly sending: boolean;
  /** Something was picked or typed. */
  readonly answered: boolean;
  readonly ready: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  return (
    // An answer not picked yet is still a button, which its muted fill alone hides here.
    <View
      className={cn("rounded-full border", props.ready ? "border-transparent" : "border-border")}
    >
      <Button
        size="compact"
        label={
          props.sending
            ? gt`Submitting...`
            : gt({ context: "verb, sends the answer to a question" })`Answer`
        }
        tone={props.answered ? "primary" : "secondary"}
        disabled={!props.ready}
        onPress={props.onPress}
      />
    </View>
  );
}

/** What is asked and what can be picked, the same in a conversation and in the Inbox. */
export function QuestionBody(props: {
  readonly question: ThreadPendingUserInput["questions"][number];
  /** Stands above the question, such as what the answers are beside. */
  readonly heading?: string | undefined;
  /** What is around the card says the question already. */
  readonly named?: boolean;
  readonly draft: PendingUserInputDraftAnswer | undefined;
  readonly disabled: boolean;
  readonly stopped: boolean;
  readonly onSelect: (value: string) => void;
  /** Draws what an option brings to look at. */
  readonly renderPreview: (markdown: string, value: string) => ReactNode;
  readonly trailing?: ReactNode;
}) {
  const gt = useGT();
  const { question, heading } = props;
  return (
    <View className="gap-1 px-4 pt-3">
      <View className="flex-row items-start gap-2">
        <View className="h-7 justify-center">
          <InboxKindIcon of={{ category: question.forkTask ? "task" : "decision" }} />
        </View>
        <View className="min-w-0 flex-1 pt-0.5">
          <AppText selectable textRole="body" className="font-t3-medium text-foreground">
            {heading ?? question.question}
          </AppText>
        </View>
        {props.trailing}
      </View>
      {heading !== undefined && !props.named ? (
        <AppText selectable textRole="body" className="text-foreground">
          {question.question}
        </AppText>
      ) : null}
      {props.stopped ? (
        <AppText textRole="footnote" className="text-foreground-muted">
          {gt`The provider process for this request is no longer available. Interrupt or restart the run to continue.`}
        </AppText>
      ) : null}
      {question.multiSelect ? (
        <AppText textRole="footnote" className="text-foreground-secondary">
          {gt`Select all that apply`}
        </AppText>
      ) : null}
      <QuestionOptions {...props} />
    </View>
  );
}

/** The height of one line of body text, for what stands beside the first of several. */
export const useBodyLine = () =>
  useScaledTextRole("body").lineHeight * useWindowDimensions().fontScale;

/** What can be picked. */
export function QuestionOptions(props: {
  readonly question: ThreadPendingUserInput["questions"][number];
  readonly draft: PendingUserInputDraftAnswer | undefined;
  readonly disabled: boolean;
  readonly onSelect: (value: string) => void;
  readonly renderPreview: (markdown: string, value: string) => ReactNode;
  /** The picked one has a ground of its own, where no card is around them. */
  readonly tinted?: boolean;
  /** The option with a line under it, for those after it that stand apart. */
  readonly lineAfter?: string | undefined;
  /** Where each one is, among them. */
  readonly onPlace?: (
    value: string,
    place: { readonly top: number; readonly height: number },
  ) => void;
}) {
  const gt = useGT();
  const line = useBodyLine();
  const { question, draft, disabled, tinted } = props;
  if (question.forkSignInInstanceId) return null;
  return question.options.map((option) => {
    const value = option.value ?? option.label.trim();
    const selected = isPendingUserInputOptionSelected(question, draft, value);
    const { label, description, recommended } = recommendedOption(option);
    return (
      <View
        key={value}
        onLayout={({ nativeEvent: { layout } }) =>
          props.onPlace?.(value, { top: layout.y, height: layout.height })
        }
      >
        <Pressable
          accessibilityRole={question.multiSelect ? "checkbox" : "radio"}
          accessibilityState={{ checked: selected, disabled }}
          disabled={disabled}
          className={cn(
            "min-h-[48px] flex-row items-start gap-3 py-2 active:opacity-60",
            tinted && "rounded-[13px] px-2",
            tinted && selected && "bg-primary/10",
            disabled && "opacity-45",
          )}
          onPress={() => props.onSelect(value)}
        >
          <View className="justify-center" style={{ height: line }}>
            <View
              className={cn(
                "size-5 items-center justify-center border",
                question.multiSelect ? "rounded-md" : "rounded-full",
                selected ? "border-primary bg-primary" : "border-foreground/45",
              )}
            >
              {selected ? (
                <SymbolView
                  name="checkmark"
                  size={11}
                  weight="bold"
                  tintColorClassName="accent-primary-foreground"
                />
              ) : null}
            </View>
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <View className="flex-row flex-wrap items-center gap-x-2">
              <AppText textRole="body" className="shrink text-foreground">
                {label}
              </AppText>
              {question.forkFacts?.words?.includes(value) ? (
                <SymbolView name="pencil" size={13} tintColorClassName="accent-foreground-muted" />
              ) : null}
              {recommended ? (
                <View className="flex-row items-center gap-1">
                  <SymbolView name="star.fill" size={11} tintColorClassName="accent-primary-text" />
                  <AppText
                    textRole="footnote"
                    className="font-t3-medium text-primary-text"
                  >{gt`Recommended`}</AppText>
                </View>
              ) : null}
            </View>
            {description ? (
              <AppText textRole="footnote" className="text-foreground-secondary">
                {description}
              </AppText>
            ) : null}
          </View>
        </Pressable>
        {option.preview ? props.renderPreview(option.preview, value) : null}
        {value === props.lineAfter ? <View className="mx-2 my-1 h-px bg-border" /> : null}
      </View>
    );
  });
}

/** A reply that was still unsent when its question closed somewhere else. */
function UnsentReply({
  questions,
  requestId,
}: {
  readonly questions: ForkQuestions;
  readonly requestId: RuntimeRequestId;
}) {
  const gt = useGT();
  const { environmentId, threadId } = questions.ref!;
  const text = useAtomValue(userInputDraftsByRequestKeyAtom, (drafts) =>
    Object.values(drafts[userInputDraftKey(environmentId, threadId, requestId)] ?? {})
      .map((draft) => draft.customAnswer?.trim() ?? "")
      .filter(Boolean)
      .join("\n\n"),
  );
  const threadPrefix = questionAttachmentDraftPrefix(environmentId, threadId);
  const prefix = threadPrefix + encodeURIComponent(JSON.stringify([requestId]).slice(0, -1) + ",");
  const files = Object.entries(useAtomValue(questionAttachmentDraftsAtom(threadPrefix)))
    .flatMap(([key, draft]) => (key.startsWith(prefix) ? draft.attachments : []))
    .map((file) => file.name)
    .join(", ");
  if (!text && !files) return null;
  return (
    <View className="mb-2 gap-1.5 border-l-2 border-border pl-3">
      <AppText textRole="footnote" className="font-t3-medium text-foreground-muted">
        {gt`Your reply was not sent`}
      </AppText>
      {text ? (
        <AppText selectable textRole="body">
          {text}
        </AppText>
      ) : null}
      {files ? <AppText textRole="footnote">{files}</AppText> : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          size="compact"
          label={gt`Move to message`}
          onPress={() => questions.onMoveToMessage(requestId)}
        />
        <Button
          size="compact"
          tone="text"
          label={gt`Discard`}
          onPress={() => questions.onDiscard(requestId)}
        />
      </View>
    </View>
  );
}

/** Runs down the left of a question and of the message it follows. */
export function ForkQuestionMark({
  passages,
  rowId,
}: {
  readonly passages: ForkFeedPassages;
  readonly rowId: string;
}) {
  const questions = use(ForkQuestionsContext);
  const requestId = passages.requestByRow.get(rowId);
  if (!requestId || !questions?.awake.some((request) => request.requestId === requestId))
    return null;
  return (
    <View
      pointerEvents="none"
      className={cn(
        "absolute top-0 w-[3px] rounded-full",
        questions.attached?.requestId === requestId ? "bg-adaptive-indigo-600-300" : "bg-border",
      )}
      // The question's own row ends in the gap that separates it from what follows.
      style={{ left: -11, bottom: passages.rowByRequest.get(requestId) === rowId ? 20 : 0 }}
    />
  );
}
