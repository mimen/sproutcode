import { useAtom } from "@effect/atom-react";
import { type StaticScreenProps, useNavigation } from "@react-navigation/native";
import {
  arrangeForkTasks,
  filterForkTasks,
  findForkTaskKind,
  type ForkTaskEntry,
  forkTaskKey,
  isForkTaskFiltered,
  NO_FORK_TASK_FILTERS,
  ofForkTaskKind,
  splitForkTasks,
} from "@t3tools/client-runtime/state/fork-tasks";
import { forkTaskKindLabel } from "@t3tools/client-runtime/state/fork-task-text";
import { useGT, useMessages } from "gt-react-native";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useUnadjustedBottomInset } from "../../components/ui/useBarInset";
import { useNowMinuteMs } from "../../lib/clock";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useInboxBots } from "../../state/fork-inbox-list";
import { useForkInboxPlaces } from "../../state/fork-inbox-view";
import { useForkTaskPlan } from "../../state/fork-task-plan";
import { forkTaskFiltersAtom, useForkTasks } from "../../state/fork-tasks";
import { QUESTION_CARD } from "../threads/forkQuestionPlaces";
import { ForkTaskFilters } from "./ForkTaskFilters";
import {
  FORK_TASK_KIND_ICONS,
  ForkTaskEndedRow,
  ForkTaskRow,
  ForkTaskSnoozedRow,
} from "./ForkTaskRow";
import { ForkTaskGroupCard } from "./ForkTaskTime";
import { ForkTaskToast } from "./ForkTaskToast";
import { ForkTaskUnreached } from "./ForkTaskUnreached";

/** fork: tasks. The work bots hand the user, by how it is done. */
export function ForkTasksScreen({
  route,
}: StaticScreenProps<{ readonly kind?: string } | undefined>) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const bottomInset = useUnadjustedBottomInset();
  const nowMs = useNowMinuteMs();
  const { open, recent, reach, loading, answered } = useForkTasks();
  const places = useForkInboxPlaces();
  const bots = useInboxBots();
  const [filters, setFilters] = useAtom(forkTaskFiltersAtom);
  const { awake, snoozed } = splitForkTasks(open, nowMs);
  const shown = filterForkTasks(awake, places, filters);
  const filtered = isForkTaskFiltered(filters);
  const { groups: times } = useForkTaskPlan(awake);
  const all = arrangeForkTasks(shown, times);
  const only = findForkTaskKind(all, route.params?.kind);
  const columns = only ? [only] : all;
  const total = columns.reduce((sum, column) => sum + column.count, 0);
  const isHere = ({ kind }: ForkTaskEntry) => !only || kind === only.kind;
  const away = filterForkTasks(snoozed, places, filters).filter(isHere);
  const finished = recent.filter(isHere);
  const title = only ? forkTaskKindLabel(only.kind, m) : gt`Tasks`;
  const matching = new Set(shown.map(forkTaskKey));
  const openTask = (task: ForkTaskEntry) =>
    navigation.navigate("ForkTask", {
      environmentId: task.environmentId,
      taskId: task.id,
      kind: only?.kind,
    });
  return (
    <>
      <AppBar
        title={total > 0 ? `${title} ${total}` : title}
        onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Home"))}
      />
      <ScreenContent surface="screen">
        <NativeScrollView
          className="flex-1 bg-screen"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            width: "100%",
            maxWidth: 720,
            alignSelf: "center",
            paddingBottom: bottomInset + 88,
          }}
        >
          {open.length > 0 || filtered ? (
            <ForkTaskFilters open={open} places={places} bots={bots} />
          ) : null}
          <ForkTaskUnreached machines={reach.unreached} />
          {columns.map(({ kind, groups, tasks, count }) =>
            count === 0 ? null : (
              <View key={kind} className="gap-3 px-4 pb-3 pt-2">
                {only ? null : (
                  <View className="-mb-3 min-h-9 flex-row items-center gap-2 px-1">
                    <SymbolView
                      name={ofForkTaskKind(FORK_TASK_KIND_ICONS, kind, "checkmark.square")}
                      size={16}
                      tintColorClassName="accent-icon-muted"
                    />
                    <AppText
                      accessibilityRole="header"
                      textRole="footnote"
                      className="min-w-0 flex-1 font-t3-medium"
                    >
                      {forkTaskKindLabel(kind, m)}
                    </AppText>
                    <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
                      {String(count)}
                    </AppText>
                  </View>
                )}
                {groups.map((group) => (
                  <ForkTaskGroupCard
                    key={group.key}
                    group={group}
                    bots={bots}
                    nowMs={nowMs}
                    matches={(task) => matching.has(forkTaskKey(task))}
                    onOpen={openTask}
                  />
                ))}
                {tasks.length > 0 ? (
                  <View className={QUESTION_CARD}>
                    {tasks.map((task, index) => (
                      <ForkTaskRow
                        key={forkTaskKey(task)}
                        task={task}
                        bots={bots}
                        nowMs={nowMs}
                        first={index === 0}
                        onPress={() => openTask(task)}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            ),
          )}
          {total > 0 ? null : loading ? (
            <AppActivityIndicator
              className="my-16"
              colorClassName="accent-icon-muted"
              accessibilityLabel={gt`Loading tasks…`}
            />
          ) : filtered ? (
            <EmptyState
              variant="plain"
              title={gt`No tasks here`}
              detail={gt`Nothing matches these filters.`}
              actionLabel={gt`Clear filters`}
              onAction={() => setFilters(NO_FORK_TASK_FILTERS)}
            />
          ) : reach.unreached.length > 0 && !answered ? null : (
            <EmptyState
              variant="plain"
              title={gt`No tasks`}
              detail={gt`Bots put the work here that only you can do.`}
            />
          )}
          {away.length > 0 ? (
            <View className="px-4 pb-3 pt-2">
              <View className="min-h-9 justify-center px-1">
                <AppText
                  accessibilityRole="header"
                  textRole="footnote"
                  className="font-t3-medium text-foreground-muted"
                >
                  {gt`Snoozed`}
                </AppText>
              </View>
              <View className={QUESTION_CARD}>
                {away.map((task, index) => (
                  <ForkTaskSnoozedRow
                    key={forkTaskKey(task)}
                    task={task}
                    nowMs={nowMs}
                    first={index === 0}
                    onPress={() => openTask(task)}
                  />
                ))}
              </View>
            </View>
          ) : null}
          {finished.length > 0 ? (
            <View className="px-4 pb-3 pt-2">
              <View className="min-h-9 justify-center px-1">
                <AppText
                  accessibilityRole="header"
                  textRole="footnote"
                  className="font-t3-medium text-foreground-muted"
                >
                  {gt`Recently finished`}
                </AppText>
              </View>
              <View className={QUESTION_CARD}>
                {finished.map((task, index) => (
                  <ForkTaskEndedRow key={forkTaskKey(task)} task={task} first={index === 0} />
                ))}
              </View>
            </View>
          ) : null}
        </NativeScrollView>
        <ForkTaskToast bottom={Math.max(insets.bottom, 16)} />
      </ScreenContent>
    </>
  );
}
