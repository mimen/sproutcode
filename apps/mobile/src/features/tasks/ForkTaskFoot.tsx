import {
  FORK_TASK_REASONS,
  forkTaskReasonLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskAction, ForkTaskHandBackReason } from "@t3tools/contracts/forkTasks";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { InboxPill } from "../inbox/InboxRow";

function Quiet(props: {
  readonly label: string;
  readonly icon?: AppSymbolName;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled === true }}
      disabled={props.disabled}
      className={cn(
        "min-h-[44px] flex-row items-center gap-1.5 px-3 active:opacity-60",
        props.disabled && "opacity-45",
      )}
      onPress={props.onPress}
    >
      {props.icon ? (
        <SymbolView
          name={props.icon}
          size={15}
          weight="medium"
          tintColorClassName="accent-foreground-muted"
        />
      ) : null}
      <AppText textRole="footnote" className="font-t3-medium text-foreground-muted">
        {props.label}
      </AppText>
    </Pressable>
  );
}

/** How it went, and the three ways to be finished with a task. */
export function ForkTaskFoot(props: {
  readonly bot: string;
  readonly note: string;
  readonly onNote: (note: string) => void;
  readonly answers: readonly string[];
  readonly error: string | null;
  /** The buttons, not the text: that can be written before the machine is back. */
  readonly disabled: boolean;
  readonly sending: boolean;
  readonly onEnd: (action: Exclude<ForkTaskAction, { readonly type: "undo" }>) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [handingBack, setHandingBack] = useState(false);
  const [reason, setReason] = useState<ForkTaskHandBackReason | null>(null);
  const { answers, disabled, sending } = props;
  const note = props.note.trim() ? { note: props.note } : {};
  return (
    <View className="gap-2.5">
      {props.error ? (
        <AppText accessibilityRole="alert" textRole="footnote" className="text-danger-foreground">
          {props.error}
        </AppText>
      ) : null}
      {handingBack ? (
        <>
          <AppText accessibilityRole="header" textRole="footnote" className="font-t3-medium">
            {gt`Hand back to ${{ bot: props.bot }}`}
          </AppText>
          <View className="flex-row flex-wrap gap-2">
            {FORK_TASK_REASONS.map((id) => (
              <InboxPill
                key={id}
                label={forkTaskReasonLabel(id, m)}
                selected={id === reason}
                disabled={sending}
                onPress={() => setReason(id === reason ? null : id)}
              />
            ))}
          </View>
        </>
      ) : null}
      <AppTextInput
        multiline
        maxLength={4000}
        className="max-h-32 min-h-11 rounded-[14px] py-2.5"
        accessibilityLabel={handingBack ? gt`Reason (optional)` : gt`How did it go? (optional)`}
        placeholder={handingBack ? gt`Reason (optional)` : gt`How did it go?`}
        value={props.note}
        editable={!sending}
        onChangeText={props.onNote}
      />
      <View className="flex-row flex-wrap items-center justify-end gap-x-1 gap-y-2">
        {handingBack ? (
          <>
            <Quiet
              label={gt`Cancel`}
              disabled={sending}
              onPress={() => {
                setHandingBack(false);
                setReason(null);
              }}
            />
            <Button
              tone="primary"
              label={gt`Hand back`}
              disabled={disabled}
              loading={sending}
              onPress={() =>
                props.onEnd({ type: "hand-back", ...(reason ? { reason } : {}), ...note })
              }
            />
          </>
        ) : (
          <>
            <View className="-ms-3 grow flex-row flex-wrap">
              <Quiet
                label={gt`Hand back`}
                icon="arrow.uturn.backward"
                disabled={disabled || sending}
                onPress={() => setHandingBack(true)}
              />
              <Quiet
                label={gt({ context: "verb, stop doing a task" })`Drop`}
                disabled={disabled || sending}
                onPress={() => props.onEnd({ type: "drop" })}
              />
            </View>
            <Button
              tone="contrast"
              icon="checkmark"
              label={gt({ context: "a task the user finished" })`Done`}
              disabled={disabled}
              loading={sending}
              onPress={() =>
                props.onEnd({ type: "done", ...(answers.length ? { answers } : {}), ...note })
              }
            />
          </>
        )}
      </View>
    </View>
  );
}
