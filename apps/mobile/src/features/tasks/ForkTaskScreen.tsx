import { useAtom, useAtomValue } from "@effect/atom-react";
import { StackActions, type StaticScreenProps } from "@react-navigation/native";
import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  arrangeForkTasks,
  forkTaskAnswers,
  filterForkTasks,
  type ForkTaskEntry,
  forkTaskKey,
  forkTaskNeighbors,
} from "@t3tools/client-runtime/state/fork-tasks";
import {
  forkTaskEndedLabel,
  forkTaskErrorLabel,
  forkTaskMinutesLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ForkTaskAction, ForkTaskId } from "@t3tools/contracts/forkTasks";
import { useGT, useMessages } from "gt-react-native";
import { type ComponentRef, type ReactNode, useRef, useState } from "react";
import { Keyboard, Pressable, useWindowDimensions, View } from "react-native";

import { useComposerBottomInset } from "../../components/ComposerSurface";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { useNowMinuteMs } from "../../lib/clock";
import { type InboxBots, useInboxBots } from "../../state/fork-inbox-list";
import { useForkInboxPlaces } from "../../state/fork-inbox-view";
import { useForkTaskPlan } from "../../state/fork-task-plan";
import {
  endForkTask,
  type ForkTaskFailure,
  forkTaskDrafts,
  forkTaskFiltersAtom,
  useCanActOnForkTasks,
  useForkTasks,
} from "../../state/fork-tasks";
import { useForkFieldInView } from "../../state/use-fork-field-in-view";
import { InboxPageFrame } from "../inbox/InboxPageFrame";
import { useInboxNavigation } from "../inbox/useInboxNavigation";
import { ForkBotIcon } from "../threads/forkBotIcon";
import { ForkTaskDetails, ForkTaskPart } from "./ForkTaskDetails";
import { ForkTaskFoot } from "./ForkTaskFoot";
import { ForkTaskUndo } from "./ForkTaskRow";
import { ForkTaskTimeCard } from "./ForkTaskTimeCard";
import { ForkTaskUnreached } from "./ForkTaskUnreached";

type Params = { readonly environmentId: string; readonly taskId: string };

/** fork: tasks. One task, with everything needed to do it and to say how it went. */
export function ForkTaskScreen({ route }: StaticScreenProps<Params>) {
  const environmentId = EnvironmentId.make(route.params.environmentId);
  const id = ForkTaskId.make(route.params.taskId);
  const key = forkTaskKey({ environmentId, id });
  return <TaskPage key={key} id={key} environmentId={environmentId} />;
}

function TaskPage(props: { readonly id: string; readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const { id, environmentId } = props;
  const { navigation } = useInboxNavigation();
  const nowMs = useNowMinuteMs();
  const bots = useInboxBots();
  const places = useForkInboxPlaces();
  const filters = useAtomValue(forkTaskFiltersAtom);
  const { open, recent, reach, loading } = useForkTasks();
  const { groups } = useForkTaskPlan(open);
  const canAct = useCanActOnForkTasks(environmentId);
  const [drafts, setDrafts] = useAtom(forkTaskDrafts.draftsAtom);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ForkTaskFailure | null>(null);
  const { fontScale } = useWindowDimensions();
  // Text this large would let the foot cover the page, so there it ends the page instead.
  const footInPage = fontScale >= 1.5;
  const footInset = useComposerBottomInset();

  const current = open.find((task) => forkTaskKey(task) === id);
  // A task that is taken away while it is open stays readable, with what was typed on it.
  const [last, setLast] = useState(current);
  if (current && current !== last) setLast(current);
  const ended = recent.find((task) => forkTaskKey(task) === id);
  const task = current ?? last ?? ended;
  const unreached = reach.unreached.filter((machine) => machine.environmentId === environmentId);
  const toList = () =>
    navigation.dispatch(StackActions.popTo("ForkTasks", undefined, { merge: true }));
  const onBack = () => (navigation.canGoBack() ? navigation.goBack() : toList());

  if (!task)
    return (
      <InboxPageFrame bot={gt`Task`} kind="" title="" version={id} onBack={onBack}>
        {unreached.length > 0 ? (
          <ForkTaskUnreached machines={unreached} />
        ) : loading || reach.pending ? (
          <AppActivityIndicator className="my-12" colorClassName="accent-icon" />
        ) : (
          <AppText
            textRole="body"
            className="px-1 text-foreground-muted"
          >{gt`This task is no longer open.`}</AppText>
        )}
      </InboxPageFrame>
    );

  // Its own answer reaches the list before it reaches this page.
  const closed = !current && !sending;
  const draft = forkTaskDrafts.of(drafts, id);
  const questions = task.questions ?? [];
  const columns = arrangeForkTasks(filterForkTasks(open, places, filters), groups);
  const { previous, next } = forkTaskNeighbors(columns, id);
  const step = (icon: "chevron.up" | "chevron.down", label: string, to: ForkTaskEntry | null) => ({
    icon,
    accessibilityLabel: label,
    disabled: !to,
    separateBackground: false,
    onPress: () => {
      if (!to) return;
      Keyboard.dismiss();
      navigation.navigate("ForkTask", { environmentId: to.environmentId, taskId: to.id });
    },
  });
  const end = async (action: Exclude<ForkTaskAction, { readonly type: "undo" }>) => {
    Keyboard.dismiss();
    setSending(true);
    setFailure(null);
    const failed = await endForkTask(task, action);
    if (!failed && navigation.isFocused()) return toList();
    setSending(false);
    setFailure(failed);
  };
  const foot = closed ? null : (
    <ForkTaskFoot
      bot={bots.name(forkInboxBotKey(task))}
      note={draft.note}
      onNote={(note) => setDrafts((all) => forkTaskDrafts.note(all, id, note))}
      answers={forkTaskAnswers(task, draft)}
      error={failure && forkTaskErrorLabel(failure.reason, m)}
      disabled={!canAct || task.offline === true}
      sending={sending}
      onEnd={(action) => void end(action)}
    />
  );
  return (
    <InboxPageFrame
      bot={gt`Task`}
      kind=""
      title={task.title}
      facts={<LengthAndBot task={task} bots={bots} />}
      version={JSON.stringify([id, previous && forkTaskKey(previous), next && forkTaskKey(next)])}
      onBack={onBack}
      actions={
        previous || next
          ? [
              step("chevron.up", gt`Previous task`, previous),
              step("chevron.down", gt`Next task`, next),
            ]
          : []
      }
      renderReply={
        foot && !footInPage
          ? (onHeight) => (
              <View
                className="border-t border-border bg-screen px-4 pt-3"
                style={{ paddingBottom: footInset + 8 }}
                onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
              >
                {foot}
              </View>
            )
          : undefined
      }
    >
      <ForkTaskTimeCard task={task} />
      {closed ? (
        <Standing action={ended ? <ForkTaskUndo task={ended} /> : null}>
          {ended ? forkTaskEndedLabel(ended, m) : gt`This task is no longer open.`}
        </Standing>
      ) : unreached.length > 0 ? (
        <View className="-mx-4 pb-3">
          <ForkTaskUnreached machines={unreached} />
        </View>
      ) : task.offline ? (
        <Standing>{gt`Reconnecting…`}</Standing>
      ) : !canAct ? (
        <Standing>{gt`This connection cannot change tasks.`}</Standing>
      ) : task.state === "preparing" ? (
        <Standing>{gt`Still being prepared`}</Standing>
      ) : null}
      <ForkTaskPart label={gt`Already done`}>
        {task.did.map((step) => (
          <View key={step} className="flex-row gap-2.5">
            <View className="justify-center" style={{ height: 23 * fontScale }}>
              <SymbolView
                name="checkmark"
                size={14}
                weight="medium"
                tintColorClassName="accent-adaptive-emerald-600-400"
              />
            </View>
            <AppText selectable textRole="body" className="min-w-0 flex-1">
              {step}
            </AppText>
          </View>
        ))}
      </ForkTaskPart>
      <ForkTaskPart label={gt`Stopped by`}>
        <AppText selectable textRole="body">
          {task.stopped}
        </AppText>
      </ForkTaskPart>
      <ForkTaskPart label={gt`Your part`}>
        <AppText selectable textRole="body" className="font-t3-medium">
          {task.part}
        </AppText>
      </ForkTaskPart>
      <ForkTaskPart label={gt`Done when`}>
        <AppText selectable textRole="body">
          {task.doneWhen}
        </AppText>
      </ForkTaskPart>
      <ForkTaskDetails task={task} nowMs={nowMs} />
      {questions.length > 0 ? (
        <ForkTaskPart label={gt`Questions`}>
          <View className="gap-4 pt-1">
            {questions.map((question, index) => (
              <Question
                key={question}
                page={id}
                index={index}
                question={question}
                answer={draft.answers[question] ?? ""}
                editable={!closed && !sending}
                onAnswer={(answer) =>
                  setDrafts((all) => forkTaskDrafts.answer(all, id, question, answer))
                }
              />
            ))}
          </View>
        </ForkTaskPart>
      ) : null}
      {closed && draft.note ? (
        <ForkTaskPart label={gt`Your note`}>
          <AppText selectable textRole="body">
            {draft.note}
          </AppText>
        </ForkTaskPart>
      ) : null}
      {footInPage ? foot : null}
      {/* Nothing over the page's end keeps it clear of the edge of the screen then. */}
      {closed || footInPage ? <View style={{ height: footInset }} /> : null}
    </InboxPageFrame>
  );
}

/** Where the task stands, when it is not simply ready. */
function Standing(props: { readonly children: string; readonly action?: ReactNode }) {
  return (
    <View className="mb-4 min-h-11 flex-row items-center gap-3 rounded-[14px] bg-subtle px-4 py-2">
      <AppText
        textRole="footnote"
        accessibilityLiveRegion="polite"
        className="min-w-0 flex-1 font-t3-medium"
      >
        {props.children}
      </AppText>
      {props.action}
    </View>
  );
}

function LengthAndBot({ task, bots }: { readonly task: ForkTaskEntry; readonly bots: InboxBots }) {
  const gt = useGT();
  const m = useMessages();
  const { openThread } = useInboxNavigation();
  const key = forkInboxBotKey(task);
  const bot = bots.name(key);
  return (
    <View className="flex-row flex-wrap gap-x-10 gap-y-1 pt-1.5">
      <View>
        <AppText textRole="label" className="text-foreground-muted">{gt`Length`}</AppText>
        <View className="min-h-7 flex-row items-center gap-1.5">
          <SymbolView name="clock" size={15} tintColorClassName="accent-icon-muted" />
          <AppText textRole="footnote" className="tabular-nums">
            {forkTaskMinutesLabel(task.minutes, m)}
          </AppText>
        </View>
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={gt`From ${{ bot }}`}
        hitSlop={8}
        className="min-w-0 shrink active:opacity-60"
        onPress={() => openThread(task)}
      >
        <AppText textRole="label" className="text-foreground-muted">
          {gt({ context: "who a task comes from" })`From`}
        </AppText>
        <View className="min-h-7 flex-row items-center gap-1.5">
          <ForkBotIcon bot={bots.of(key)} size={15} />
          <AppText textRole="footnote" className="min-w-0 shrink">
            {bot}
          </AppText>
          <SymbolView name="arrow.up.right" size={12} tintColorClassName="accent-icon-muted" />
        </View>
      </Pressable>
    </View>
  );
}

function Question(props: {
  readonly page: string;
  readonly index: number;
  readonly question: string;
  readonly answer: string;
  readonly editable: boolean;
  readonly onAnswer: (answer: string) => void;
}) {
  const gt = useGT();
  const field = useRef<ComponentRef<typeof View>>(null);
  const typing = useForkFieldInView(props.page, String(props.index), field);
  return (
    <View className="gap-1.5">
      <AppText selectable textRole="body">
        {props.question}
      </AppText>
      <View
        ref={field}
        collapsable={false}
        onFocus={typing.start}
        onBlur={typing.stop}
        onLayout={typing.grew}
      >
        <AppTextInput
          multiline
          maxLength={2000}
          className="min-h-11 rounded-[14px] py-2.5"
          accessibilityLabel={props.question}
          placeholder={gt`Answer`}
          value={props.answer}
          editable={props.editable}
          onChangeText={props.onAnswer}
        />
      </View>
    </View>
  );
}
