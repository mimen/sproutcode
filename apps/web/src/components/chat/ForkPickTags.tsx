import { asksWords, lacksWords, pickedTags } from "@t3tools/client-runtime/state/fork-answering";
import { sendName } from "@t3tools/client-runtime/state/fork-answers";
import { normalizeSelectedOptionValues } from "@t3tools/client-runtime/state/pending-user-input";
import { useGT, useMessages } from "gt-react";
import { XIcon } from "lucide-react";
import { createContext, type KeyboardEvent, use } from "react";

import type { PendingUserInput } from "../../session-logic";
import { Kbd } from "../ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useForkInputColor } from "./forkInputColor";
import { pickOption } from "./forkQuestionDrafts";
import type { ForkQuestions } from "./useForkQuestions";
import { usePendingUserInputDraft } from "./usePendingThreadRequests";

type Tag = ReturnType<typeof pickedTags>[number];

/** What goes out with the words in the reply box: the answer that is picked. */
export interface PickTagsProps {
  readonly tags: readonly Tag[];
  /** Lets go of it. What was typed stays. */
  readonly onClear: (value: string) => void;
  readonly disabled: boolean;
}

export function PickTags({ tags, onClear, disabled }: PickTagsProps) {
  const gt = useGT();
  const color = useForkInputColor();
  return tags.map(({ value, label }) => (
    <span
      key={value}
      data-fork-pick
      className={`inline-flex h-7 max-w-full min-w-0 shrink-0 items-center rounded-md bg-primary/10 ps-2 text-sm font-medium ${color}`}
    >
      <span dir="auto" className="min-w-0 truncate">
        {label}
      </span>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={gt`Clear ${{ answer: label }}`}
              disabled={disabled}
              // Pressed with the pointer, it leaves the caret in the box.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => onClear(value)}
              className="flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default"
            />
          }
        >
          <XIcon aria-hidden className="size-3.5" />
        </TooltipTrigger>
        <TooltipPopup>
          <span className="flex items-center gap-1.5">
            {gt({ context: "verb" })`Clear`}
            <Kbd>Esc</Kbd>
          </span>
        </TooltipPopup>
      </Tooltip>
    </span>
  ));
}

/** What is picked for the question on a thread's composer. */
export const ComposerPick = createContext<
  | (PickTagsProps & { readonly isNamed: boolean; readonly action: ReturnType<typeof sendName> })
  | null
>(null);

/** What the composer's send button does, where an answer is picked. */
export const useSendName = () => use(ComposerPick)?.action ?? null;

/** The same, above the words in upstream's composer. */
export function ComposerPickTags() {
  const pick = use(ComposerPick);
  // The arrow names a picked answer that goes out by itself.
  return pick && pick.tags.length > 0 && pick.isNamed ? (
    <div className="flex flex-wrap gap-1.5 pb-1.5">
      <PickTags {...pick} />
    </div>
  ) : null;
}

/** Escape, or Backspace where there is no word left to remove, lets go of the last one. */
export function clearsPick(
  event: KeyboardEvent,
  { tags, onClear, disabled }: PickTagsProps,
  words: string,
): boolean {
  const last = tags.at(-1);
  if (!last || disabled || event.nativeEvent.isComposing) return false;
  const inBox =
    event.target instanceof Element &&
    event.target.closest('[data-testid="composer-editor"]') !== null;
  // Menus and dictation take Escape first. The editor takes every Backspace, also in an empty box.
  const clears =
    event.key === "Escape"
      ? !event.defaultPrevented
      : event.key === "Backspace" && inBox && words === "";
  if (!clears) return false;
  event.preventDefault();
  event.stopPropagation();
  onClear(last.value);
  return true;
}

/** What is picked for the question on a thread's composer, and whether that needs words first. */
export function useThreadPick(
  { threadRef, attached, conflict }: Pick<ForkQuestions, "threadRef" | "attached" | "conflict">,
  supportsAttachments: boolean,
) {
  const m = useMessages();
  const question = attached?.questions[0];
  const draft = usePendingUserInputDraft({
    environmentId: threadRef?.environmentId ?? ("" as never),
    activeThreadId: threadRef?.threadId ?? null,
    activePendingUserInput: attached,
    supportsQuestionAttachments: supportsAttachments,
  }).activePendingDraftAnswers[question?.id ?? ""];
  if (!threadRef || !attached || !question) return null;
  const picked = normalizeSelectedOptionValues(question, draft?.selectedOptionValues);
  const words = draft?.customAnswer ?? "";
  const asks = asksWords(question, picked);
  return {
    isNamed: asks || words.trim() !== "",
    action: conflict === null ? sendName(question, picked, m) : null,
    words,
    asks,
    lacks: lacksWords(question, { picked, words, hasFiles: (draft?.attachmentCount ?? 0) > 0 }),
    tags: pickedTags(question, picked),
    onClear: (value: string) =>
      pickOption(
        threadRef,
        attached.requestId,
        question as PendingUserInput["questions"][number],
        value,
      ),
    disabled: conflict !== null,
  };
}
