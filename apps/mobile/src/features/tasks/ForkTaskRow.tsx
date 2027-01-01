import { type ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import {
  forkTaskAmountLabel,
  forkTaskDayLabel,
  forkTaskEndedLabel,
  forkTaskMinutesLabel,
  forkTaskPaymentLine,
  isForkTaskDayOver,
} from "@t3tools/client-runtime/state/fork-task-text";
import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import type { ForkTaskKind } from "@t3tools/contracts/forkTasks";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { RowPressable } from "../../components/ui/RowPressable";
import { cn } from "../../lib/cn";
import type { InboxBots } from "../../state/fork-inbox-list";
import { checkOffForkTask, undoForkTask, useCanActOnForkTasks } from "../../state/fork-tasks";
import { InboxPill } from "../inbox/InboxRow";
import { ForkBotIcon } from "../threads/forkBotIcon";

export const FORK_TASK_KIND_ICONS: Record<ForkTaskKind, AppSymbolName> = {
  conversation: "bubble.left.and.bubble.right",
  computer: "laptopcomputer",
  errand: "figure.walk",
  hands: "hammer",
  payment: "creditcard",
};

/** "Jan 22", or "Was due Jan 22" once that day is over. */
export function useForkTaskDue(nowMs: number) {
  const gt = useGT();
  const locale = useLocale();
  return (day: string) => {
    const date = forkTaskDayLabel(day, nowMs, locale);
    const over = isForkTaskDayOver(day, nowMs);
    return { over, date, label: over ? gt`Was due ${{ date }}` : date };
  };
}

function Fact(props: { readonly icon: ReactNode; readonly children: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <View className="w-4 items-center">{props.icon}</View>
      <AppText textRole="footnote" className="min-w-0 shrink text-foreground-muted">
        {props.children}
      </AppText>
    </View>
  );
}

/** Checks a task off without opening it. */
function ForkTaskCheck(props: { readonly task: ForkTaskEntry; readonly onOpen: () => void }) {
  const { task } = props;
  const outcome = task.outcomes?.[0]?.label;
  const gt = useGT();
  const [checked, setChecked] = useState(false);
  const canAct = useCanActOnForkTasks(task.environmentId);
  const disabled = checked || !canAct || task.offline === true;
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={
        outcome === undefined
          ? gt`Mark done: ${{ title: task.title }}`
          : gt`${{ outcome }}: ${{ title: task.title }}`
      }
      disabled={disabled}
      className="self-start pb-3 pl-4 pr-3 active:opacity-60"
      // Level with the title's first line, 23 high at the usual text size.
      style={{ paddingTop: 10.5 + (23 * (fontScale - 1)) / 2 }}
      onPress={() => {
        setChecked(true);
        void checkOffForkTask(task).then((checks) => {
          setChecked(false);
          if (!checks) props.onOpen();
        });
      }}
    >
      <SymbolView
        name={checked ? "checkmark.circle.fill" : "circle"}
        size={24}
        tintColorClassName={cn(
          checked ? "accent-adaptive-emerald-600-400" : "accent-foreground-muted",
          disabled && !checked && "opacity-50",
        )}
      />
    </Pressable>
  );
}

interface About {
  readonly task: ForkTaskEntry;
  readonly bots: InboxBots;
  readonly nowMs: number;
}

/** What a row says about its task, as words. */
export function useForkTaskFacts({ task, bots, nowMs }: About) {
  const gt = useGT();
  const m = useMessages();
  const dueOf = useForkTaskDue(nowMs);
  const due = task.deadline && dueOf(task.deadline.date);
  const preparing = task.state === "preparing";
  const standing = preparing
    ? gt`Still being prepared`
    : task.waitingSince
      ? gt`Waiting on its bot`
      : null;
  const bot = bots.name(forkInboxBotKey(task));
  const locale = useLocale();
  const minutes = task.payment
    ? forkTaskAmountLabel(task.payment, locale)
    : forkTaskMinutesLabel(task.minutes, m);
  const pay = task.payment && forkTaskPaymentLine(task.payment, m);
  const title = task.payment?.payee ?? task.title;
  const who = task.person ?? task.contact?.name;
  const where = who === undefined ? task.place?.name : undefined;
  const label = [
    title,
    standing,
    minutes,
    pay?.text ?? who ?? where,
    task.payment?.method ?? bot,
    due && (due.over ? due.label : gt`Due ${{ date: due.date }}`),
  ]
    .filter(Boolean)
    .join(", ");
  return { due, standing, bot, minutes, who, where, pay, title, label };
}

export function ForkTaskSummary(props: About) {
  const { task, bots } = props;
  // Text this large leaves no room beside the title.
  const stacked = useWindowDimensions().fontScale >= 1.5;
  const { due, standing, bot, minutes, who, where, pay, title } = useForkTaskFacts(props);
  return (
    <>
      <View className={stacked ? undefined : "flex-row gap-3"}>
        <AppText
          textRole="body"
          className={cn(
            "font-t3-medium",
            !stacked && "min-w-0 flex-1",
            standing && "text-foreground-muted",
          )}
        >
          {title}
        </AppText>
        <AppText
          textRole="footnote"
          className={cn("tabular-nums", pay ? "font-t3-medium" : "text-foreground-muted")}
          style={{ lineHeight: stacked ? undefined : 23 }}
        >
          {minutes}
        </AppText>
      </View>
      <View className="mt-1 gap-1">
        {standing ? (
          <AppText textRole="footnote" className="text-foreground-muted">
            {standing}
          </AppText>
        ) : null}
        {pay && !standing ? (
          <AppText
            textRole="footnote"
            className={pay.careful ? "text-warning-foreground" : "text-foreground-muted"}
          >
            {pay.text}
          </AppText>
        ) : null}
        {!pay && (who ?? where) ? (
          <Fact
            icon={
              <SymbolView
                name={who === undefined ? "mappin" : "person"}
                size={15}
                tintColorClassName="accent-foreground-muted"
              />
            }
          >
            {(who ?? where)!}
          </Fact>
        ) : null}
        <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {task.payment ? (
            <AppText textRole="footnote" className="min-w-0 shrink text-foreground-muted">
              {task.payment.method}
            </AppText>
          ) : (
            <Fact icon={<ForkBotIcon bot={bots.of(forkInboxBotKey(task))} size={15} />}>{bot}</Fact>
          )}
          {due ? (
            <View className="flex-row items-center gap-1">
              <SymbolView
                name="hourglass"
                size={12}
                weight="medium"
                tintColorClassName={due.over ? "accent-danger-foreground" : "accent-foreground"}
              />
              <AppText
                textRole="footnote"
                className={cn("tabular-nums", due.over && "text-danger-foreground")}
              >
                {due.label}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>
    </>
  );
}

export function ForkTaskRow(
  props: About & {
    readonly first: boolean;
    /** The filters leave it out, and it stays for the others it shares a time with. */
    readonly faded?: boolean;
    readonly onPress: () => void;
  },
) {
  const { label } = useForkTaskFacts(props);
  return (
    <View
      className={cn(
        "flex-row",
        !props.first && "border-t border-border",
        props.faded && "opacity-45",
      )}
    >
      <ForkTaskCheck task={props.task} onOpen={props.onPress} />
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        className="min-w-0 flex-1 py-3 pr-4 active:bg-subtle"
        onPress={props.onPress}
      >
        <ForkTaskSummary task={props.task} bots={props.bots} nowMs={props.nowMs} />
      </RowPressable>
    </View>
  );
}

/** Opens a finished task again. */
export function ForkTaskUndo({ task }: { readonly task: ForkTaskEntry }) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const canAct = useCanActOnForkTasks(task.environmentId);
  return (
    <InboxPill
      label={gt`Undo`}
      accessibilityLabel={gt`Undo ${{ title: task.title }}`}
      disabled={busy || !canAct || task.offline === true}
      onPress={() => {
        setBusy(true);
        void undoForkTask(task).then(() => setBusy(false));
      }}
    />
  );
}

/** One the user put away, with when it is back. */
export function ForkTaskSnoozedRow(props: {
  readonly task: ForkTaskEntry;
  readonly nowMs: number;
  readonly first: boolean;
  readonly onPress: () => void;
}) {
  const { task } = props;
  const gt = useGT();
  const m = useMessages();
  const [busy, setBusy] = useState(false);
  const canAct = useCanActOnForkTasks(task.environmentId);
  return (
    <View
      className={cn("flex-row items-center gap-3 pr-4", !props.first && "border-t border-border")}
    >
      <RowPressable
        accessibilityRole="button"
        className="min-w-0 flex-1 gap-0.5 py-3 pl-4 active:bg-subtle"
        onPress={props.onPress}
      >
        <AppText textRole="body">{task.title}</AppText>
        <AppText textRole="footnote" className="text-foreground-muted">
          {gt`Snoozed ${{
            time: snoozeWakeLabel(
              task.snoozedUntil!,
              { now: new Date(props.nowMs).toISOString() },
              m,
            ),
          }}`}
        </AppText>
      </RowPressable>
      <InboxPill
        label={gt({ context: "verb, end a task's snooze" })`Bring back`}
        accessibilityLabel={gt`Bring back ${{ title: task.title }}`}
        disabled={busy || !canAct || task.offline === true}
        onPress={() => {
          setBusy(true);
          void undoForkTask(task).then(() => setBusy(false));
        }}
      />
    </View>
  );
}

export function ForkTaskEndedRow(props: { readonly task: ForkTaskEntry; readonly first: boolean }) {
  const { task } = props;
  const m = useMessages();
  return (
    <View
      className={cn(
        "flex-row items-center gap-3 px-4 py-3",
        !props.first && "border-t border-border",
      )}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <AppText textRole="body">{task.title}</AppText>
        <AppText textRole="footnote" className="text-foreground-muted">
          {forkTaskEndedLabel(task, m)}
        </AppText>
      </View>
      <ForkTaskUndo task={task} />
    </View>
  );
}
