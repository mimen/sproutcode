import {
  FORK_TASK_NOTE_LIMIT,
  readForkTaskDraft,
} from "@t3tools/client-runtime/state/fork-task-answer";
import { type ForkTaskEntry, ofForkTaskKind } from "@t3tools/client-runtime/state/fork-tasks";
import { useGT, useMessages } from "gt-react-native";
import { useLayoutEffect, useRef, useState } from "react";
import { Keyboard, Pressable, useWindowDimensions, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { useSharedValue } from "react-native-reanimated";

import type { ComposerEditorHandle } from "../../components/ComposerEditor";
import { useComposerBottomInset } from "../../components/ComposerSurface";
import { SymbolView } from "../../components/ui/AppSymbol";
import * as Dialog from "../../components/ui/Dialog";
import { useStableCallback } from "../../lib/useStableCallback";
import { useThreadShell } from "../../state/entities";
import { pickBesideWords } from "../../state/fork-answer-drafts";
import { uploadedFiles } from "../../state/fork-answer-files";
import { mirrorReply } from "../../state/fork-question-replies";
import { forkTaskCard } from "../../state/fork-tasks";
import { useThreadRequestsForInbox } from "../../state/use-selected-thread-requests";
import { InboxReplyBox } from "../inbox/InboxReplyBox";
import { ANSWER_CARD_HEAD, answerCardStartsFolded } from "../threads/forkAnswerCardLayout";
import {
  AnswerCardBody,
  AnswerCardControl,
  AnswerCardError,
  AnswerCardNote,
  AnswerCardTopic,
  useAnswerCardHeight,
} from "../threads/ForkAnswerCardParts";
import { FILES_HEIGHT } from "../threads/ForkReplyComposer";
import { FORK_TASK_KIND_ICONS } from "./ForkTaskRow";

/** A task on the question card: how it turned out, with words and files, or only those. */
export function ForkTaskAnswerCard(props: {
  readonly task: ForkTaskEntry;
  readonly bot: string;
  /** The card, not the text: that can be written before the machine is back. */
  readonly disabled: boolean;
  readonly error: string | null;
  readonly onSend: () => void;
  readonly onHeight: (height: number) => void;
}) {
  const { task, bot, disabled } = props;
  const gt = useGT();
  const m = useMessages();
  const { ref, asked, requestKey, draftKey } = forkTaskCard(task, m, bot);
  const { request, question, lastOutcome } = asked;
  const thread = useThreadShell(ref);
  const state = useThreadRequestsForInbox(
    { environmentId: ref.environmentId, id: ref.threadId },
    { approvals: [], userInputs: [request] },
    true,
  );
  // The box edits a draft of its own, and the card reads the answer, so the two follow each other.
  const mirror = useStableCallback(() => mirrorReply(ref, request));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the native editor's draft store and the answer store on the same text while the page is open
  useLayoutEffect(() => mirror(), [mirror]);
  const drafts = state.activePendingUserInputDrafts;
  const { picked, label, words } = readForkTaskDraft(asked, drafts);
  const files = drafts[question.id]?.attachmentCount ?? 0;
  const hasSaid = words.trim() !== "" || files > 0;
  const isTooLong = words.trim().length > FORK_TASK_NOTE_LIMIT;
  const isBlocked = drafts[question.id]?.attachmentsBlocked === true;

  const editor = useRef<ComposerEditorHandle | null>(null);
  const putAway = () => {
    // `Keyboard.dismiss` does not reach the native editor.
    editor.current?.blur();
    Keyboard.dismiss();
  };
  const isTyping = useKeyboardState((keyboard) => keyboard.isVisible);
  const window = useWindowDimensions();
  const [isFolded, setFolded] = useState(
    () =>
      picked === null &&
      !hasSaid &&
      answerCardStartsFolded({
        isReadMeanwhile: task.script !== undefined,
        options: question.options.length,
        windowHeight: window.height,
        fontScale: window.fontScale,
      }),
  );
  const rowHeight = useSharedValue<number | null>(null);
  const { style, resting } = useAnswerCardHeight({
    rowHeight,
    filesHeight: files > 0 && isTyping ? FILES_HEIGHT : 0,
    bottomInset: useComposerBottomInset(),
  });
  if (!thread) return null;
  const sends = isTooLong
    ? gt`Too long to send. Up to ${{ limit: FORK_TASK_NOTE_LIMIT }} characters go with it.`
    : !hasSaid
      ? null
      : picked === null
        ? gt`Goes to ${{ bot }}. The task stays open.`
        : words.trim()
          ? gt`Your words go out with “${{ choice: label ?? "" }}”`
          : null;
  // Folded, the card still says what Send would send.
  const folded = sends ?? label;
  const toggle = () => setFolded(!isFolded);
  const fold = isFolded ? gt`Show answers` : gt`Hide answers`;
  return (
    <InboxReplyBox
      thread={thread}
      bot={bot}
      draftKey={draftKey}
      editorRef={editor}
      ready={!disabled && !isBlocked && !isTooLong && (picked !== null || hasSaid)}
      disabled={disabled}
      rowHeight={rowHeight}
      onHeightChange={props.onHeight}
      onSend={() => {
        if (uploadedFiles(draftKey, task.environmentId) === null)
          return Dialog.alert(
            gt`Attachments are not ready`,
            gt`Wait for uploads to finish, or retry failed uploads.`,
          );
        putAway();
        props.onSend();
      }}
      target={
        <Animated.View testID="fork-answer-card" style={style}>
          <View className="flex-row items-start pl-4 pr-1" style={{ minHeight: ANSWER_CARD_HEAD }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={question.question}
              accessibilityHint={fold}
              accessibilityState={{ expanded: !isFolded }}
              className="min-h-[44px] min-w-0 flex-1 flex-row items-center gap-2 py-2 active:opacity-60"
              onPress={toggle}
            >
              <AnswerCardTopic
                icon={
                  <SymbolView
                    name={ofForkTaskKind(FORK_TASK_KIND_ICONS, task.kind, "checkmark.square")}
                    size={16}
                    weight="medium"
                    tintColorClassName="accent-adaptive-indigo-600-300"
                  />
                }
                topic={question.question}
                whole={!isFolded}
              />
            </Pressable>
            <AnswerCardControl
              icon={isFolded ? "chevron.up" : "chevron.down"}
              label={fold}
              expanded={!isFolded}
              width={44}
              onPress={toggle}
            />
          </View>
          {isFolded ? (
            <>
              {props.error ? <AnswerCardError>{props.error}</AnswerCardError> : null}
              {folded ? <AnswerCardNote>{folded}</AnswerCardNote> : null}
              <View className="h-px bg-border" />
            </>
          ) : (
            <AnswerCardBody
              key={question.id}
              named
              question={question}
              picked={picked === null ? [] : [picked]}
              disabled={disabled}
              isTyping={isTyping}
              maxHeight={resting}
              onRead={putAway}
              onSelect={(value) => pickBesideWords(requestKey, question, value)}
              renderPreview={() => null}
              error={props.error}
              sends={sends}
              lastOutcome={lastOutcome}
            />
          )}
        </Animated.View>
      }
    />
  );
}
