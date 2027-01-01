import { useNavigation } from "@react-navigation/native";
import { forkTaskRouteUrl } from "@t3tools/client-runtime/state/fork-task-plan";
import {
  forkTaskStatusLabel,
  forkTaskTimeLabel,
} from "@t3tools/client-runtime/state/fork-task-plan-text";
import { forkTaskMinutesLabel } from "@t3tools/client-runtime/state/fork-task-text";
import {
  type ForkTaskEntry,
  type ForkTaskGroup,
  type ForkTaskGroupStatus,
  forkTaskKey,
} from "@t3tools/client-runtime/state/fork-tasks";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkTaskBlock } from "@t3tools/contracts/forkTaskPlan";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { cn } from "../../lib/cn";
import { useNowMinuteMs } from "../../lib/clock";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import type { InboxBots } from "../../state/fork-inbox-list";
import { useForkTaskPlanAct } from "../../state/fork-task-plan";
import { useCalendarWords } from "../inbox/InboxCalendar";
import { InboxPill } from "../inbox/InboxRow";
import { QUESTION_CARD } from "../threads/forkQuestionPlaces";
import { ForkTaskRow } from "./ForkTaskRow";

/** fork: tasks. When the user does their tasks, on the list and on a task itself. */

const SCHEDULED = {
  icon: "calendar.badge.checkmark",
  tone: "text-primary-text",
  tint: "accent-primary-text",
  edge: "border-primary/40",
  head: "bg-primary/10",
} as const;
const QUIET = {
  tone: "text-foreground-muted",
  tint: "accent-foreground-muted",
  edge: "",
  head: "",
};
/** Said in words, drawn with its own icon and edge, and only then colored. */
export const FORK_TASK_TIME_LOOKS: Record<
  ForkTaskGroupStatus,
  { icon: AppSymbolName; tone: string; tint: string; edge: string; head: string }
> = {
  suggested: { ...QUIET, icon: "calendar", edge: "border-dashed border-foreground/30" },
  booking: SCHEDULED,
  scheduled: SCHEDULED,
  passed: { ...QUIET, icon: "clock.arrow.circlepath" },
  failed: {
    ...QUIET,
    icon: "exclamationmark.triangle",
    tone: "text-warning-foreground",
    tint: "accent-warning-foreground",
  },
};

/** Opens the week to choose a time, for a whole group or one task. */
export function useChooseForkTaskTime() {
  const navigation = useNavigation();
  return (environmentId: EnvironmentId, id: string) =>
    navigation.navigate("ForkTaskWhen", { environmentId, id });
}

/** What was just done to a time, for the one line that offers to take it back. */
export function useForkPlannedLabel() {
  const gt = useGT();
  return ({ state }: ForkTaskBlock) =>
    state === "booking"
      ? gt`Scheduled`
      : state === "ignored"
        ? gt`Suggestion ignored`
        : gt`Time cleared`;
}

/** When it is and how sure that is, with what can be done to it. */
export function ForkTaskTimeHead(props: {
  readonly group: ForkTaskGroup;
  /** Whether a time that is not booked can be put away here. */
  readonly closes: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const words = useCalendarWords();
  const nowMs = useNowMinuteMs();
  const choose = useChooseForkTaskTime();
  const { block, status, tasks } = props.group;
  const { icon, tone, tint, head } = FORK_TASK_TIME_LOOKS[status];
  const offline = tasks.some((task) => task.offline);
  const { act, error, disabled } = useForkTaskPlanAct(block.environmentId, offline);
  const ref = { blockId: block.id, version: block.version };
  const note = error ?? block.problem ?? (status === "suggested" ? block.reason : undefined);
  const { eventUrl } = block;
  const booked = status === "booking" || status === "scheduled";
  const label = forkTaskStatusLabel(status, m);
  const time = forkTaskTimeLabel(block, block.timeZone, nowMs, words);
  return (
    <View className={cn("flex-row items-start pl-4", head)}>
      <View className="min-w-0 flex-1 gap-0.5 py-3">
        <View accessible accessibilityRole="header" accessibilityLabel={`${label}, ${time}`}>
          <View className="flex-row items-center gap-1.5">
            <SymbolView name={icon} size={15} tintColorClassName={tint} />
            <AppText textRole="footnote" className={cn("min-w-0 shrink font-t3-medium", tone)}>
              {label}
            </AppText>
          </View>
          <AppText
            textRole="body"
            className={cn(
              "pt-0.5 tabular-nums",
              status === "passed" || status === "failed"
                ? "text-foreground-muted"
                : "font-t3-medium",
            )}
          >
            {time}
          </AppText>
        </View>
        {note ? (
          <AppText
            textRole="footnote"
            {...(error ? { accessibilityRole: "alert" as const } : {})}
            className={error ? "text-danger-foreground" : "text-foreground-muted"}
          >
            {note}
          </AppText>
        ) : null}
      </View>
      {booked ? (
        <Menu
          actions={[
            { id: "another", title: gt`Another time`, image: "calendar" },
            ...(eventUrl
              ? [{ id: "open", title: gt`Open in calendar`, image: "arrow.up.right" }]
              : []),
            {
              id: "clear",
              title: gt`Clear the time`,
              image: "calendar.badge.minus",
              attributes: { disabled },
            },
          ]}
          onPressAction={({ nativeEvent: { event } }) => {
            if (event === "another") choose(block.environmentId, block.id);
            else if (event === "open" && eventUrl) void tryOpenExternalUrl(eventUrl);
            else if (event === "clear") void act({ type: "clear", ...ref });
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Change the time`}
            className="min-h-11 flex-row items-center gap-1 pl-3 pr-4 active:opacity-60"
          >
            <AppText textRole="footnote" className="font-t3-medium text-primary-text">
              {gt({ context: "verb, change a scheduled time" })`Change`}
            </AppText>
            <SymbolView
              name="chevron.down"
              size={10}
              weight="semibold"
              tintColorClassName="accent-primary-text"
            />
          </Pressable>
        </Menu>
      ) : props.closes ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          accessibilityLabel={
            status === "suggested" ? gt`Ignore this suggestion` : gt`Clear the time`
          }
          disabled={disabled}
          className={cn(
            "size-11 items-center justify-center active:opacity-60",
            disabled && "opacity-45",
          )}
          onPress={() => void act({ type: status === "passed" ? "clear" : "ignore", ...ref })}
        >
          <SymbolView
            name="xmark"
            size={14}
            weight="medium"
            tintColorClassName="accent-icon-muted"
          />
        </Pressable>
      ) : null}
    </View>
  );
}

/** What moves it along: nothing once it is scheduled. */
export function ForkTaskTimeButton({ group }: { readonly group: ForkTaskGroup }) {
  const gt = useGT();
  const choose = useChooseForkTaskTime();
  const { status, block } = group;
  if (status === "booking" || status === "scheduled") return null;
  return (
    <View className="flex-row">
      <InboxPill
        large
        icon={<SymbolView name="calendar" size={16} tintColorClassName="accent-foreground" />}
        label={
          status === "suggested"
            ? gt({ context: "verb, pick when to do tasks" })`Schedule`
            : gt`New time`
        }
        onPress={() => choose(block.environmentId, block.id)}
      />
    </View>
  );
}

function Travel({ group }: { readonly group: ForkTaskGroup }) {
  const gt = useGT();
  const m = useMessages();
  const route = forkTaskRouteUrl(group.tasks);
  const { travel } = group.block;
  if (!travel && !route) return null;
  return (
    <View className="min-h-11 flex-row items-center gap-2 border-t border-border pl-4">
      {travel ? (
        <>
          <SymbolView name="car" size={16} tintColorClassName="accent-icon-muted" />
          <AppText
            textRole="footnote"
            className="min-w-0 flex-1 tabular-nums text-foreground-muted"
          >
            {gt`${{ time: forkTaskMinutesLabel(travel, m) }} on the way`}
          </AppText>
        </>
      ) : (
        <View className="flex-1" />
      )}
      {route ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={gt`Route`}
          className="min-h-11 flex-row items-center gap-1.5 px-4 active:opacity-60"
          onPress={() => void tryOpenExternalUrl(route)}
        >
          <SymbolView name="map" size={15} tintColorClassName="accent-primary-text" />
          <AppText textRole="footnote" className="font-t3-medium text-primary-text">
            {gt`Route`}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Tasks that share a time, in the order to do them. */
export function ForkTaskGroupCard(props: {
  readonly group: ForkTaskGroup;
  readonly bots: InboxBots;
  readonly nowMs: number;
  readonly matches: (task: ForkTaskEntry) => boolean;
  readonly onOpen: (task: ForkTaskEntry) => void;
}) {
  const { group } = props;
  const booked = group.status === "booking" || group.status === "scheduled";
  return (
    <View className={cn(QUESTION_CARD, FORK_TASK_TIME_LOOKS[group.status].edge)}>
      <ForkTaskTimeHead group={group} closes />
      <Travel group={group} />
      {group.tasks.map((task) => (
        <ForkTaskRow
          key={forkTaskKey(task)}
          task={task}
          bots={props.bots}
          nowMs={props.nowMs}
          first={false}
          faded={!props.matches(task)}
          onPress={() => props.onOpen(task)}
        />
      ))}
      {booked ? null : (
        <View className="border-t border-border px-3 py-2.5">
          <ForkTaskTimeButton group={group} />
        </View>
      )}
    </View>
  );
}
