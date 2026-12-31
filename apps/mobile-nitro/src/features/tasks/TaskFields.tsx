import type { ForkTaskDraft } from "@t3tools/client-runtime/state/fork-tasks";
import { TextInput } from "nitro-ui-renderer";
import { useState } from "react";

import { taskDrafts } from "../../state/forkTasks.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { useTheme } from "../../ui/theme.ts";

// What the server takes, see ForkTaskAction.
const NOTE_MAX = 4_000;
const ANSWER_MAX = 2_000;

export const readTaskDraft = (taskKey: string): ForkTaskDraft =>
  taskDrafts.of(appAtomRegistry.get(taskDrafts.draftsAtom), taskKey);

/** The native field owns its text. It starts from the draft and writes every edit back to it. */
function DraftField(props: {
  readonly initial: () => string;
  readonly max: number;
  readonly placeholder: string;
  readonly disabled: boolean;
  readonly onChange: (text: string) => void;
}) {
  const theme = useTheme();
  const [initial] = useState(props.initial);
  return (
    <TextInput
      multiline
      placeholder={props.placeholder}
      defaultValue={initial}
      onBeforeTextChange={(edit) =>
        props.disabled ? edit.text : edit.proposedText.slice(0, props.max)
      }
      onTextChanged={(change) => props.onChange(change.text)}
      layout={{ minHeight: 44, maxHeight: 120, padding: 10, borderWidth: 1 }}
      style={{
        background: theme.inputBackground,
        borderColor: theme.inputBorder,
        cornerRadius: 14,
      }}
    />
  );
}

interface FieldProps {
  readonly taskKey: string;
  readonly placeholder: string;
  readonly disabled: boolean;
}

export function TaskNoteField({ taskKey, ...field }: FieldProps) {
  return (
    <DraftField
      {...field}
      max={NOTE_MAX}
      initial={() => readTaskDraft(taskKey).note}
      onChange={(text) =>
        appAtomRegistry.update(taskDrafts.draftsAtom, (drafts) =>
          taskDrafts.note(drafts, taskKey, text),
        )
      }
    />
  );
}

export function TaskAnswerField({
  taskKey,
  question,
  ...field
}: FieldProps & { readonly question: string }) {
  return (
    <DraftField
      {...field}
      max={ANSWER_MAX}
      initial={() => readTaskDraft(taskKey).answers[question] ?? ""}
      onChange={(text) =>
        appAtomRegistry.update(taskDrafts.draftsAtom, (drafts) =>
          taskDrafts.answer(drafts, taskKey, question, text),
        )
      }
    />
  );
}
