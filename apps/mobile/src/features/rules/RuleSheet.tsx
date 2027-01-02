import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useIsFocused } from "@react-navigation/native";
import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  FORK_RULE_UNDO_MS,
  forkRuleDays,
  forkRuleWords,
} from "@t3tools/client-runtime/state/fork-rules";
import { requestThreadMessageJump } from "@t3tools/client-runtime/thread-message-jump";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ForkRuleDetail, ForkRuleUse } from "@t3tools/contracts/forkRules";
import { useGT } from "gt-react-native";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Sheet } from "../../components/ui/Sheet";
import { SheetScrollView } from "../../components/ui/SheetScrollView";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { useInboxBots } from "../../state/fork-inbox-list";
import {
  type ForkRulePlace,
  openForkRule,
  openForkRuleAtom,
  useForkRule,
  useStopForkRule,
} from "../../state/fork-rules";
import { useEnvironmentScope } from "../../state/session";
import { useOpenLinkedThread } from "../threads/useOpenLinkedThread";
import { RuleBadge } from "./RuleChips";

const close = () => openForkRule(null);

/** Fork: the rule that was pressed on this page, in the user's own words. */
export function RuleSheet({ place }: { readonly place: string }) {
  const open = useAtomValue(openForkRuleAtom);
  const gt = useGT();
  const isFocused = useIsFocused();
  const isOpen = open?.from === place;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a sheet stands over every page, so one that opens by a link or a notification has to take it away
  useEffect(() => {
    if (isOpen && !isFocused) close();
  }, [isOpen, isFocused]);
  return isOpen && isFocused ? (
    <Sheet title={gt`Rule`} onClose={close}>
      <Details key={`${open.ruleId}:${open.messageId}`} place={open} />
    </Sheet>
  ) : null;
}

/** A day as people write it. Anything else the file says stays as it is. */
function useDay() {
  const locale = useFormattingLocale();
  return (value: string) => {
    const date = /^\d{4}-\d\d-\d\d$/.test(value) ? new Date(`${value}T00:00`) : new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
  };
}

function LinkText(props: {
  readonly label: string;
  readonly onPress: () => void;
  readonly expanded?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      {...(props.expanded === undefined
        ? {}
        : { accessibilityState: { expanded: props.expanded } })}
      hitSlop={12}
      onPress={props.onPress}
      className="active:opacity-60"
    >
      <AppText className="text-sm text-primary-text">{props.label}</AppText>
    </Pressable>
  );
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <AppText className="w-14 text-sm text-foreground-muted">{label}</AppText>
      <View className="min-w-0 flex-1">{children}</View>
    </View>
  );
}

function UseRow(props: { readonly use: ForkRuleUse; readonly by: string; readonly time?: string }) {
  const gt = useGT();
  const openThread = useOpenLinkedThread();
  const environmentId = useAtomValue(openForkRuleAtom)?.environmentId;
  const { use, by, time } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={gt`Opens the reply that names it`}
      onPress={() => {
        if (!environmentId) return;
        close();
        const target = { environmentId, threadId: use.threadId };
        // Without one, only an update told of it.
        if (use.messageId) requestThreadMessageJump(scopedThreadKey(target), use.messageId);
        openThread(target);
      }}
      className="min-h-11 flex-row items-center gap-3 py-1.5 active:opacity-60"
    >
      <View className="min-w-0 flex-1">
        <AppText numberOfLines={2} className="text-sm text-foreground">
          {use.about?.label ?? use.passage}
        </AppText>
        <AppText numberOfLines={1} className="text-2xs text-foreground-muted">
          {time ? `${time} · ${by}` : by}
        </AppText>
      </View>
      <View className="items-end">
        <AppText className="text-sm text-foreground">{use.landed ? gt`Landed` : gt`Done`}</AppText>
        <AppText className="text-2xs text-foreground-muted">
          {use.landed ? "GitHub" : gt`Agent's word`}
        </AppText>
      </View>
    </Pressable>
  );
}

function Stop({ rule, place }: { readonly rule: ForkRuleDetail; readonly place: ForkRulePlace }) {
  const gt = useGT();
  const day = useDay();
  const canStop = useEnvironmentScope(place.environmentId, AuthOrchestrationOperateScope);
  const stop = useStopForkRule(place);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [undoable, setUndoable] = useState(false);
  const active = rule.state === "active";
  const press = (stopped: boolean) => {
    setBusy(true);
    setFailed(false);
    void stop(stopped).then((saved) => {
      setBusy(false);
      setFailed(!saved);
      setUndoable(saved && stopped);
      if (saved && stopped) setTimeout(() => setUndoable(false), FORK_RULE_UNDO_MS);
    });
  };
  const ended = rule.endedAt ? day(rule.endedAt) : null;
  const insets = useSafeAreaInsets();
  return (
    <View
      className="flex-row items-center gap-3 border-t border-border bg-sheet px-5 pt-3"
      style={{ paddingBottom: Math.max(12, insets.bottom) }}
    >
      <AppText
        accessibilityLiveRegion="polite"
        className="min-w-0 flex-1 text-2xs text-foreground-muted"
      >
        {failed
          ? gt`That did not work. Try again.`
          : active
            ? gt`Other devices stop when they sync.`
            : undoable
              ? gt`Stopped. Agents at work here were told.`
              : ended
                ? gt`Stopped ${{ day: ended }}. What was done before still names it.`
                : gt`No longer in force. What was done before still names it.`}
      </AppText>
      {active && canStop ? (
        <Button
          tone="danger"
          size="compact"
          label={gt`Stop rule`}
          loading={busy}
          onPress={() => press(true)}
        />
      ) : undoable ? (
        <Button size="compact" label={gt`Undo`} loading={busy} onPress={() => press(false)} />
      ) : null}
    </View>
  );
}

function Details({ place }: { readonly place: ForkRulePlace }) {
  const gt = useGT();
  const day = useDay();
  const locale = useFormattingLocale();
  const bots = useInboxBots();
  const [showsAll, setShowsAll] = useState(false);
  const [showsToday, setShowsToday] = useState(false);
  const [showsAnswer, setShowsAnswer] = useState(false);
  const first = useForkRule(place, false);
  const record = useForkRule(place, showsAll);
  const rule = record.data ?? first.data;
  const botName = (botId: string) =>
    bots.name(forkInboxBotKey({ environmentId: place.environmentId, botId }));
  const nameOf = (use: ForkRuleUse) => (use.botId ? botName(use.botId) : use.by);
  if (!rule)
    return first.error ? (
      <AppText className="px-5 pt-20 text-foreground-muted">{gt`This rule could not be read.`}</AppText>
    ) : (
      <AppActivityIndicator className="my-28" colorClassName="accent-icon" />
    );
  const shown = forkRuleWords(rule, showsToday);
  const active = rule.state === "active";
  return (
    <View className="flex-1">
      <View className="min-h-0 flex-1">
        <SheetScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, gap: 16 }}>
          <View className="gap-2.5">
            <View className="flex-row items-center justify-between gap-3">
              <RuleBadge name={shown.name} stopped={!active} />
              {active && <AppText className="text-2xs text-foreground-muted">{gt`Active`}</AppText>}
            </View>
            <AppText selectable className="text-lg text-foreground">
              “{shown.words}”
            </AppText>
            {rule.before && (
              <View className="flex-row flex-wrap items-center gap-2">
                <AppText className="text-sm text-foreground-muted">
                  {showsToday ? gt`How it reads today.` : gt`How it read back then.`}
                </AppText>
                <LinkText
                  label={showsToday ? gt`Show back then` : gt`Show today`}
                  onPress={() => setShowsToday(!showsToday)}
                />
              </View>
            )}
          </View>
          {shown.limits.length > 0 && (
            <View className="gap-1.5">
              <AppText
                accessibilityRole="header"
                className="font-t3-medium text-sm text-foreground"
              >
                {gt`Limits`}
              </AppText>
              {shown.limits.map((limit) => (
                <View key={limit} className="flex-row gap-2">
                  <AppText className="text-sm text-foreground-muted">•</AppText>
                  <AppText className="min-w-0 flex-1 text-sm text-foreground">{limit}</AppText>
                </View>
              ))}
            </View>
          )}
          <View className="gap-1.5">
            {(rule.since || rule.answer) && (
              <Fact label={gt`Since`}>
                <View className="flex-row flex-wrap gap-x-3">
                  {rule.since && (
                    <AppText className="text-sm text-foreground">{day(rule.since)}</AppText>
                  )}
                  {rule.answer && (
                    <LinkText
                      label={gt`Your answer`}
                      expanded={showsAnswer}
                      onPress={() => setShowsAnswer(!showsAnswer)}
                    />
                  )}
                </View>
                {showsAnswer && (
                  <AppText selectable className="pt-1 text-sm text-foreground-muted">
                    “{rule.answer}”
                  </AppText>
                )}
              </Fact>
            )}
            <Fact label={gt`For`}>
              <AppText className="text-sm text-foreground">
                {rule.followers ? rule.followers.map(botName).join(", ") : gt`Every agent`}
              </AppText>
            </Fact>
          </View>
          <View className="border-t border-border pt-3">
            <View className="flex-row items-center justify-between">
              <AppText
                accessibilityRole="header"
                className="font-t3-medium text-sm text-foreground"
              >
                {showsAll ? gt`All uses` : gt`Recent uses`}
              </AppText>
              {!showsAll && rule.useCount > rule.uses.length && (
                <LinkText
                  label={gt`All ${{ count: rule.useCount }}`}
                  onPress={() => setShowsAll(true)}
                />
              )}
            </View>
            {rule.uses.length === 0 && (
              <AppText className="pt-1 text-sm text-foreground-muted">{gt`None yet.`}</AppText>
            )}
            {showsAll
              ? forkRuleDays(rule.uses, day).map(({ day: date, entries }) => (
                  <View key={date}>
                    <AppText className="pt-3 text-2xs text-foreground-muted">{date}</AppText>
                    {entries.map((use) => (
                      <UseRow
                        key={use.key}
                        use={use}
                        by={nameOf(use)}
                        time={new Date(use.at).toLocaleTimeString(locale, { timeStyle: "short" })}
                      />
                    ))}
                  </View>
                ))
              : rule.uses.map((use) => <UseRow key={use.key} use={use} by={nameOf(use)} />)}
          </View>
        </SheetScrollView>
      </View>
      <Stop rule={rule} place={place} />
    </View>
  );
}
