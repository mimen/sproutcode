import { useAtomValue } from "@effect/atom-react";
import { StackActions, type StaticScreenProps } from "@react-navigation/native";
import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  arrangeForkTasks,
  filterForkTasks,
  findForkTaskKind,
  type ForkTaskEntry,
  forkTaskKey,
  forkTaskNeighbors,
  splitForkTasks,
} from "@t3tools/client-runtime/state/fork-tasks";
import {
  forkTaskEndedLabel,
  forkTaskErrorLabel,
  forkTaskMinutesLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import { forkRequestReasons } from "@t3tools/client-runtime/state/fork-item-feedback";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ForkTaskId } from "@t3tools/contracts/forkTasks";
import { useGT, useMessages } from "gt-react-native";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Keyboard, View } from "react-native";

import { useComposerBottomInset } from "../../components/ComposerSurface";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useNowMinuteMs } from "../../lib/clock";
import { cn } from "../../lib/cn";
import { appAtomRegistry } from "../../state/atom-registry";
import { userInputDraftsByRequestKeyAtom } from "../../state/fork-answer-drafts";
import { useInboxBots } from "../../state/fork-inbox-list";
import { useForkInboxPlaces } from "../../state/fork-inbox-view";
import { useForkTaskPlan } from "../../state/fork-task-plan";
import {
  endForkTask,
  forkTaskCard,
  forkTaskFiltersAtom,
  forkTaskNoticeAtom,
  rateForkTask,
  sendForkTask,
  useCanActOnForkTasks,
  useForkTasks,
} from "../../state/fork-tasks";
import { InboxPageFrame } from "../inbox/InboxPageFrame";
import { useInboxNavigation } from "../inbox/useInboxNavigation";
import { inBarOrder, useItemThumb } from "../inbox/useItemThumb";
import { ForkPaymentCard } from "./ForkPaymentCard";
import { ForkTaskAnswerCard } from "./ForkTaskAnswerCard";
import { ForkTaskDetails } from "./ForkTaskDetails";
import { ForkTaskBringBack, ForkTaskUndo, useForkTaskDue } from "./ForkTaskRow";
import { ForkTaskTimeCard } from "./ForkTaskTimeCard";
import { ForkTaskUnreached } from "./ForkTaskUnreached";
import { useForkTaskFinish } from "./useForkTaskFinish";
import { useForkTaskSnooze } from "./useForkTaskSnooze";

type Params = {
  readonly environmentId: string;
  readonly taskId: string;
  /** The one type the list shows, which the arrows stay in. */
  readonly kind?: string | undefined;
};

/** fork: tasks. One task, with everything needed to do it and to say how it went. */
export function ForkTaskScreen({ route }: StaticScreenProps<Params>) {
  const environmentId = EnvironmentId.make(route.params.environmentId);
  const id = ForkTaskId.make(route.params.taskId);
  const key = forkTaskKey({ environmentId, id });
  return <TaskPage key={key} id={key} environmentId={environmentId} kind={route.params.kind} />;
}

function TaskPage(props: {
  readonly id: string;
  readonly environmentId: EnvironmentId;
  readonly kind: string | undefined;
}) {
  const gt = useGT();
  const { id, environmentId } = props;
  const { navigation } = useInboxNavigation();
  const { open, recent, reach, loading } = useForkTasks();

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
  if (task)
    return (
      <Task
        task={task}
        isOpen={current !== undefined}
        ended={ended}
        open={open}
        kind={props.kind}
        unreached={unreached}
        onBack={onBack}
        toList={toList}
      />
    );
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
}

function Task(props: {
  readonly task: ForkTaskEntry;
  readonly isOpen: boolean;
  readonly ended: ForkTaskEntry | undefined;
  readonly open: readonly ForkTaskEntry[];
  readonly kind: string | undefined;
  readonly unreached: ComponentProps<typeof ForkTaskUnreached>["machines"];
  readonly onBack: () => void;
  readonly toList: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { task, ended, unreached, toList } = props;
  const id = forkTaskKey(task);
  const { navigation, openThread } = useInboxNavigation();
  const nowMs = useNowMinuteMs();
  const bots = useInboxBots();
  const places = useForkInboxPlaces();
  const filters = useAtomValue(forkTaskFiltersAtom);
  // The arrows go where the list does, which leaves out what was put away.
  const { awake } = splitForkTasks(props.open, nowMs);
  const { groups } = useForkTaskPlan(awake);
  const canAct = useCanActOnForkTasks(task.environmentId);
  const { sending, failure, finish } = useForkTaskFinish({
    isFocused: navigation.isFocused,
    onDone: toList,
    onMissed: (missed) => appAtomRegistry.set(forkTaskNoticeAtom, { type: "failed", ...missed }),
  });
  const bottomInset = useComposerBottomInset();
  const botKey = forkInboxBotKey(task);
  const bot = bots.name(botKey);

  // Its own answer reaches the list before it reaches this page.
  const closed = !props.isOpen && !sending;
  const disabled = !canAct || sending || task.offline === true;
  const isSnoozed = task.snoozedUntil !== undefined && Date.parse(task.snoozedUntil) > nowMs;
  const columns = arrangeForkTasks(filterForkTasks(awake, places, filters), groups);
  const only = findForkTaskKind(columns, props.kind);
  const { previous, next } = forkTaskNeighbors(only ? [only] : columns, id);
  const step = (icon: "chevron.up" | "chevron.down", label: string, to: ForkTaskEntry | null) => ({
    icon,
    accessibilityLabel: label,
    disabled: !to,
    separateBackground: false,
    onPress: () => {
      if (!to) return;
      Keyboard.dismiss();
      navigation.navigate("ForkTask", {
        environmentId: to.environmentId,
        taskId: to.id,
        kind: props.kind,
      });
    },
  });
  const snooze = useForkTaskSnooze(
    task,
    nowMs,
    (until) => void finish(() => endForkTask(task, { type: "snooze", until })),
  );
  const canSnooze = !closed && !disabled && !isSnoozed;
  const thumb = useItemThumb({
    reasons: task.rates ? forkRequestReasons(m) : undefined,
    given: (ended ?? task).feedback,
    disabled,
    onGive: (given) => void rateForkTask(ended ?? task, given),
  });
  return (
    <InboxPageFrame
      bot={bot}
      kind=""
      source={{ name: bot, bot: bots.of(botKey), onPress: () => openThread(task) }}
      title={task.title}
      facts={<Facts task={task} bot={bot} nowMs={nowMs} />}
      version={JSON.stringify([
        id,
        // The bar keeps the actions it was given, and a task changes under them.
        task.version,
        previous && forkTaskKey(previous),
        next && forkTaskKey(next),
        canSnooze && snooze.version,
        thumb.version,
      ])}
      onBack={props.onBack}
      menus={inBarOrder([...thumb.menus, ...(canSnooze ? [snooze.menu] : [])])}
      actions={
        previous || next
          ? [
              step("chevron.up", gt`Previous task`, previous),
              step("chevron.down", gt`Next task`, next),
            ]
          : []
      }
      renderReply={
        closed
          ? undefined
          : (onHeight) => (
              <ForkTaskAnswerCard
                task={task}
                bot={bot}
                disabled={disabled}
                error={failure && forkTaskErrorLabel(failure.reason, m)}
                onSend={() => void finish(() => sendForkTask(task, m))}
                onHeight={onHeight}
              />
            )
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
      ) : isSnoozed ? (
        <Standing action={<ForkTaskBringBack task={task} />}>
          {gt`Snoozed ${{
            time: snoozeWakeLabel(task.snoozedUntil!, { now: new Date(nowMs).toISOString() }, m),
          }}`}
        </Standing>
      ) : task.state === "preparing" ? (
        <Standing>{gt`Still being prepared`}</Standing>
      ) : null}
      <ForkTaskDetails
        task={task}
        bot={bot}
        nowMs={nowMs}
        payment={
          task.payment ? (
            <ForkPaymentCard
              task={task}
              payment={task.payment}
              disabled={disabled}
              onPress={
                closed
                  ? null
                  : (action) =>
                      void (action.type === "undo" ? null : finish(() => endForkTask(task, action)))
              }
            />
          ) : null
        }
      />
      {closed ? (
        <>
          <YourWords task={task} />
          {/* Nothing over the page's end keeps it clear of the edge of the screen then. */}
          <View style={{ height: bottomInset }} />
        </>
      ) : null}
      {snooze.sheet}
    </InboxPageFrame>
  );
}

/** What was typed on a task that closed before it went out. */
function YourWords({ task }: { readonly task: ForkTaskEntry }) {
  const gt = useGT();
  const { requestKey, asked } = forkTaskCard(task, useMessages());
  const words = useAtomValue(
    userInputDraftsByRequestKeyAtom,
    (drafts) => drafts[requestKey]?.[asked.question.id]?.customAnswer?.trim() ?? "",
  );
  return words ? (
    <View className="gap-1 px-1 pb-4">
      <AppText accessibilityRole="header" textRole="footnote" className="font-t3-medium">
        {gt`Your words, not sent`}
      </AppText>
      <AppText selectable textRole="body">
        {words}
      </AppText>
    </View>
  ) : null;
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

/** How long it takes, whose turn it is, and by when or what is lost. */
function Facts(props: {
  readonly task: ForkTaskEntry;
  readonly bot: string;
  readonly nowMs: number;
}) {
  const { task, bot } = props;
  const gt = useGT();
  const m = useMessages();
  const { deadline } = task;
  const due = useForkTaskDue(props.nowMs);
  const by = deadline && due(deadline.date);
  return (
    <View className="gap-0.5">
      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-0.5">
        {task.payment ? null : (
          <View className="flex-row items-center gap-1.5">
            <SymbolView name="clock" size={14} tintColorClassName="accent-foreground-muted" />
            <AppText
              textRole="footnote"
              accessibilityLabel={`${gt`Length`} ${forkTaskMinutesLabel(task.minutes, m)}`}
              className="tabular-nums text-foreground-muted"
            >
              {forkTaskMinutesLabel(task.minutes, m)}
            </AppText>
          </View>
        )}
        {by ? (
          <View className="flex-row items-center gap-1.5">
            <SymbolView
              name="hourglass"
              size={13}
              tintColorClassName={by.late ? "accent-danger-foreground" : "accent-foreground"}
            />
            <AppText
              textRole="footnote"
              accessibilityLabel={`${gt`Deadline`} ${by.label}`}
              className={cn("tabular-nums", by.late && "text-danger-foreground")}
            >
              {by.label}
            </AppText>
          </View>
        ) : null}
        {task.waitingSince ? (
          <AppText textRole="footnote">
            {task.untold ? gt`${{ bot }} hasn’t heard yet` : gt`Waiting on ${{ bot }}`}
          </AppText>
        ) : null}
      </View>
      {deadline ? (
        <AppText selectable textRole="footnote" className="text-foreground-muted">
          {gt`If missed: ${{ lost: deadline.lost }}`}
        </AppText>
      ) : null}
    </View>
  );
}
