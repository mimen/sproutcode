import {
  FORK_TASK_REASONS,
  forkTaskReasonLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import {
  forkTaskAnswers,
  type ForkTaskEntry,
  forkTaskKey,
} from "@t3tools/client-runtime/state/fork-tasks";
import type { ForkTaskAction, ForkTaskHandBackReason } from "@t3tools/contracts/forkTasks";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";
import { type ReactNode, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { useBottomInset } from "../../ui/bottomInsets.ts";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { useTheme } from "../../ui/theme.ts";
import { InboxFootAction } from "../inbox/InboxCard.tsx";
import { InboxPill } from "../inbox/InboxRow.tsx";
import { readTaskDraft, TaskNoteField } from "./TaskFields.tsx";

/** Rides above the keyboard, on the page's own color so nothing shows through. */
export function TaskFootFrame({ children }: { readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ background: theme.screen }}>
      <View layout={{ height: 1 }} style={{ background: theme.border }} />
      <View layout={{ gap: 8, paddingHorizontal: 16, paddingTop: 10 }}>{children}</View>
      <View layout={{ height: Math.max(useBottomInset(), 8) }} />
    </View>
  );
}

const ACTIONS = {
  flexDirection: "row",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
} as const;

/** How the user ends a task: done with a note, handed back with a reason, or dropped. */
export function TaskFoot(props: {
  readonly task: ForkTaskEntry;
  readonly bot: string;
  readonly disabled: boolean;
  /** An action is on its way, which clears the note once it is through. */
  readonly busy: boolean;
  readonly failure: string | null;
  readonly onAct: (action: ForkTaskAction) => void;
}) {
  const { bot, disabled, busy, onAct } = props;
  const taskKey = forkTaskKey(props.task);
  const m = useMessages();
  const theme = useTheme();
  const [handingBack, setHandingBack] = useState(false);
  const [reason, setReason] = useState<ForkTaskHandBackReason | null>(null);
  const noted = () => {
    const note = readTaskDraft(taskKey).note.trim();
    return note ? { note } : {};
  };
  const failure = props.failure ? (
    <Text fontSize={14} lineHeight={20} color={theme.danger} numberOfLines={0}>
      {props.failure}
    </Text>
  ) : null;
  if (handingBack)
    return (
      <TaskFootFrame key="hand-back">
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="arrow.uturn.backward" size={14} color={theme.muted} />
          <Text
            fontSize={16}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={0}
            layout={{ flex: 1 }}
          >
            {m(msg`Hand back to ${{ bot }}`)}
          </Text>
        </View>
        <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {FORK_TASK_REASONS.map((each) => (
            <InboxPill
              key={each}
              label={forkTaskReasonLabel(each, m)}
              selected={each === reason}
              disabled={disabled}
              onPress={() => setReason(each === reason ? null : each)}
            />
          ))}
        </View>
        <TaskNoteField taskKey={taskKey} placeholder={m(msg("Note (optional)"))} disabled={busy} />
        {failure}
        <View layout={{ ...ACTIONS, justifyContent: "flex-end" }}>
          <Button
            compact
            tone="text"
            label={m(msg("Cancel"))}
            onPress={() => setHandingBack(false)}
          />
          <Button
            compact
            tone="primary"
            label={m(msg("Hand back"))}
            disabled={disabled}
            onPress={() => onAct({ type: "hand-back", ...(reason ? { reason } : {}), ...noted() })}
          />
        </View>
      </TaskFootFrame>
    );
  return (
    <TaskFootFrame key="finish">
      <TaskNoteField taskKey={taskKey} placeholder={m(msg("How did it go?"))} disabled={busy} />
      {failure}
      <View layout={ACTIONS}>
        <View layout={{ flexDirection: "row", flexWrap: "wrap", marginLeft: -10 }}>
          <InboxFootAction
            icon="arrow.uturn.backward"
            label={m(msg("Hand back"))}
            disabled={disabled}
            onPress={() => setHandingBack(true)}
          />
          <InboxFootAction
            icon="xmark"
            label={m(msg({ context: "verb, give up a task" })`Drop`)}
            disabled={disabled}
            onPress={() => onAct({ type: "drop" })}
          />
        </View>
        <Button
          compact
          tone="primary"
          icon="checkmark"
          label={m(msg({ context: "a task the user finished" })`Done`)}
          disabled={disabled}
          onPress={() => {
            const answers = forkTaskAnswers(props.task, readTaskDraft(taskKey));
            onAct({ type: "done", ...(answers.length ? { answers } : {}), ...noted() });
          }}
        />
      </View>
    </TaskFootFrame>
  );
}
