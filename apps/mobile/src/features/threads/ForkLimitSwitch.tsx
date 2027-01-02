import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  limitSwitchChoices,
  limitSwitchTurn,
  type LimitSwitch,
} from "@t3tools/client-runtime/state/fork-limit-switch";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ModelListSource } from "@t3tools/shared/listedModels";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { ProviderIcon } from "../../components/ProviderIcon";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import { Sheet } from "../../components/ui/Sheet";

import { useNowMinuteMs } from "../../lib/clock";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { uuidv4 } from "../../lib/uuid";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { updateComposerDraftSettings } from "../../state/use-composer-drafts";

/** fork: limit-switch. Continues a thread that hit its usage limit on a model that has room. */
export function ForkLimitSwitch(props: {
  readonly thread: EnvironmentThreadShell;
  readonly forkSource: ModelListSource;
  readonly timing: {
    resetText: string | null;
    canSchedule: boolean;
    scheduled: boolean | undefined;
    resetPassed: boolean;
    snoozed: boolean;
    pending: boolean;
    toggle: (action: "resume" | "snooze") => Promise<void>;
  };
  readonly partner: {
    chatGptLimit: boolean;
    workspaceLimit: boolean;
    copied: boolean;
    actionPending: boolean;
    action: { label: string; role: "link" | "button"; run: () => void };
  };
  readonly error: string | null;
  readonly setError: (message: string | null) => void;
}) {
  const { thread, timing, partner } = props;
  const gt = useGT();
  const m = useMessages();
  const startTurn = useAtomCommand(threadEnvironment.startTurn, {
    label: "switch limited thread",
    reportFailure: false,
  });
  const [pending, setPending] = useState<LimitSwitch | null>(null);
  const [open, setOpen] = useState(false);
  const { choices, recommended } = limitSwitchChoices(
    thread.modelSelection,
    props.forkSource,
    useNowMinuteMs(),
    thread.projectId,
  );
  const offer = thread.settledOverride === "settled" ? null : recommended;
  const onPress = async (choice: LimitSwitch) => {
    setOpen(false);
    setPending(choice);
    props.setError(null);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        ...limitSwitchTurn(thread, choice.selection, MessageId.make(uuidv4())),
        creationSource: "mobile",
      },
    });
    if (AsyncResult.isFailure(result)) {
      setPending(null);
      props.setError(
        errorDisplayMessage(squashAtomCommandFailure(result), m) ?? gt`Could not switch models.`,
      );
      return;
    }
    // An earlier pick kept in the draft would send the next message back to the limited model.
    updateComposerDraftSettings(scopedThreadKey(thread.environmentId, thread.id), {
      modelSelection: undefined,
    });
  };
  const resume = timing.scheduled
    ? gt`Cancel auto-resume`
    : timing.resetPassed
      ? gt`Resume now`
      : gt`Resume at reset`;
  const snooze = timing.snoozed ? gt`Wake now` : gt`Snooze until reset`;
  const disabled = !!pending || timing.pending;
  const { action } = partner;
  return (
    <View
      accessibilityRole={partner.chatGptLimit ? "alert" : undefined}
      className="mx-3 mb-2 gap-3 rounded-2xl border border-border bg-screen p-3.5"
    >
      <View className="flex-row items-center gap-3">
        {partner.chatGptLimit ? (
          <ProviderIcon provider="codex" size={20} />
        ) : (
          <SymbolView name="clock" size={20} tintColorClassName="accent-warning-foreground" />
        )}
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="font-t3-medium text-base text-foreground">
            {partner.chatGptLimit ? gt`ChatGPT usage limit reached` : gt`Usage limit reached`}
          </Text>
          <Text className="text-sm tabular-nums text-foreground-muted">
            {timing.resetText?.replace(/\.$/u, "") ?? gt`Reset time unavailable`}
          </Text>
        </View>
        {offer && timing.canSchedule ? (
          <Menu
            accessible
            accessibilityRole="button"
            accessibilityLabel={gt`Resume and snooze options`}
            actions={[
              { id: "resume", title: resume, image: "alarm", attributes: { disabled } },
              {
                id: "snooze",
                title: snooze,
                image: "moon",
                attributes: { disabled: disabled || (!timing.snoozed && timing.resetPassed) },
              },
            ]}
            onPressAction={({ nativeEvent: { event } }) => {
              if (!disabled && (event === "resume" || event === "snooze"))
                void timing.toggle(event);
            }}
          >
            <View className="size-[44px] items-center justify-center">
              <SymbolView name="ellipsis" size={20} tintColorClassName="accent-icon-muted" />
            </View>
          </Menu>
        ) : null}
      </View>
      {partner.workspaceLimit && (
        <Text className="text-sm text-foreground-muted">
          {partner.copied
            ? gt`Request copied. Send it to your workspace admin.`
            : gt`You've reached your workspace's limit for using your ChatGPT plan in other apps. Copy a request to ask your workspace admin for increased usage limits.`}
        </Text>
      )}
      {offer ? (
        <View className="flex-row items-stretch rounded-xl bg-primary">
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => void onPress(offer)}
            className="min-h-[44px] flex-1 items-center justify-center px-3 py-2 active:opacity-70"
          >
            <Text className="text-center font-t3-medium text-base text-primary-foreground">
              {pending
                ? gt`Switching to ${{ model: pending.name }}…`
                : gt`Continue on ${{ model: offer.name }}`}
            </Text>
          </Pressable>
          {choices.length > 1 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Choose another model`}
              disabled={disabled}
              onPress={() => setOpen(true)}
              className="min-h-[44px] w-[48px] items-center justify-center border-l border-primary-foreground/30 active:opacity-70"
            >
              <SymbolView
                name="chevron.down"
                size={16}
                weight="medium"
                tintColorClassName="accent-primary-foreground"
              />
            </Pressable>
          )}
        </View>
      ) : timing.canSchedule ? (
        <View className="flex-row flex-wrap gap-x-5">
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            className="min-h-[44px] justify-center active:opacity-70"
            onPress={() => void timing.toggle("resume")}
          >
            <Text className="font-t3-medium text-sm text-primary-text">{resume}</Text>
          </Pressable>
          {(timing.snoozed || !timing.resetPassed) && (
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              className="min-h-[44px] justify-center active:opacity-70"
              onPress={() => void timing.toggle("snooze")}
            >
              <Text className="font-t3-medium text-sm text-primary-text">{snooze}</Text>
            </Pressable>
          )}
        </View>
      ) : null}
      {partner.chatGptLimit && (
        <Pressable
          accessibilityRole={action.role}
          disabled={partner.actionPending}
          onPress={action.run}
          className="min-h-[44px] items-center justify-center active:opacity-70"
        >
          <Text className="text-sm font-t3-medium text-primary-text">{action.label}</Text>
        </Pressable>
      )}
      {props.error && (
        <Text accessibilityRole="alert" className="text-sm text-danger-foreground">
          {props.error}
        </Text>
      )}
      {open && (
        <Sheet title={gt`Continue with another model`} onClose={() => setOpen(false)}>
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ paddingBottom: 48 }}
          >
            {choices.map((choice) => (
              <Pressable
                key={choice.key}
                accessibilityRole="button"
                onPress={() => void onPress(choice)}
                disabled={disabled}
                className="min-h-[52px] flex-row items-center gap-3 px-5 py-2 active:bg-subtle"
              >
                <ProviderIcon
                  provider={choice.provider.driver}
                  iconUrl={choice.provider.iconUrl}
                  size={20}
                />
                <Text className="flex-1 text-base text-foreground">{choice.modelName}</Text>
                {choice === offer && (
                  <Text className="text-sm text-foreground-muted">{gt`Recommended`}</Text>
                )}
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>
      )}
    </View>
  );
}
