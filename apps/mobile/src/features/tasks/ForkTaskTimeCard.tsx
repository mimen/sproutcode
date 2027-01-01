import { useAtomValue } from "@effect/atom-react";
import { forkTaskGroupOf } from "@t3tools/client-runtime/state/fork-task-plan";
import { type ForkTaskEntry, forkTaskKey } from "@t3tools/client-runtime/state/fork-tasks";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { undoForkTaskPlan, useForkTaskPlan } from "../../state/fork-task-plan";
import { forkTaskNoticeAtom, useForkTasks } from "../../state/fork-tasks";
import { InboxPill } from "../inbox/InboxRow";
import { QUESTION_CARD } from "../threads/forkQuestionPlaces";
import {
  FORK_TASK_TIME_LOOKS,
  ForkTaskTimeButton,
  ForkTaskTimeHead,
  useChooseForkTaskTime,
  useForkPlannedLabel,
} from "./ForkTaskTime";

/** The time of an open task, or the way to one. Nothing where no bot plans the user's time. */
export function ForkTaskTimeCard({ task }: { readonly task: ForkTaskEntry }) {
  const gt = useGT();
  const choose = useChooseForkTaskTime();
  const plannedLabel = useForkPlannedLabel();
  const notice = useAtomValue(forkTaskNoticeAtom);
  const { open } = useForkTasks();
  const { plans, groups } = useForkTaskPlan(open);
  const group = forkTaskGroupOf(groups, task);
  if (group)
    return (
      <View className={cn(QUESTION_CARD, "mb-4", FORK_TASK_TIME_LOOKS[group.status].edge)}>
        <ForkTaskTimeHead group={group} closes={false} />
        {group.status === "booking" || group.status === "scheduled" ? null : (
          <View className="px-3 pb-3">
            <ForkTaskTimeButton group={group} />
          </View>
        )}
      </View>
    );
  const isOpen = open.some((entry) => forkTaskKey(entry) === forkTaskKey(task));
  if (!isOpen || task.offline || !plans.has(task.environmentId)) return null;
  // The toast is on the list, so a time cleared from here is taken back here.
  const cleared =
    notice?.type === "planned" &&
    notice.block.state === "cleared" &&
    notice.environmentId === task.environmentId &&
    notice.block.taskIds.includes(task.id)
      ? notice
      : null;
  return (
    <View className="mb-4 flex-row flex-wrap items-center gap-3">
      <InboxPill
        large
        icon={<SymbolView name="calendar" size={16} tintColorClassName="accent-foreground" />}
        label={gt`Choose a time`}
        onPress={() => choose(task.environmentId, task.id)}
      />
      {cleared ? (
        <>
          <AppText
            textRole="footnote"
            accessibilityLiveRegion="polite"
            className="text-foreground-muted"
          >
            {plannedLabel(cleared.block)}
          </AppText>
          <InboxPill label={gt`Undo`} onPress={() => void undoForkTaskPlan(cleared)} />
        </>
      ) : null}
    </View>
  );
}
