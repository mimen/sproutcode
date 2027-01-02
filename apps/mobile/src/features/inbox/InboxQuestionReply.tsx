import { forkItemTopic } from "@t3tools/client-runtime/state/fork-item";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react-native";
import { useRef } from "react";
import { Keyboard } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSharedValue } from "react-native-reanimated";

import type { ComposerEditorHandle } from "../../components/ComposerEditor";
import { AnswerPreview } from "../threads/ForkAnswerCard";
import { ForkAttachedAnswers, useAnswerFold } from "../threads/ForkAttachedAnswers";
import { QuestionMarkdown } from "../threads/ForkQuestionCard";
import { inboxClashKeeps } from "./InboxClash";
import { InboxKindIcon, useInboxKinds } from "./InboxFacts";
import type { useInboxPictures } from "./InboxQuestionCard";
import { InboxReplyBox } from "./InboxReplyBox";
import type { InboxQuestion } from "./useInboxQuestion";

/** The reply box of a question, with the question and its answers on top. Its arrow sends both. */
export function InboxQuestionReply(props: {
  readonly entry: ForkInboxEntry;
  readonly question: InboxQuestion;
  readonly asked: NonNullable<InboxQuestion["single"]>;
  readonly images: ReturnType<typeof useInboxPictures>;
  readonly thread: EnvironmentThreadShell;
  readonly draftKey: string;
  readonly bot: string;
  readonly ready: boolean;
  readonly disabled: boolean;
  readonly onStop: (() => void) | undefined;
  readonly onHeight: (height: number) => void;
  /** What the page leaves free for the box. */
  readonly room: number | null;
}) {
  const { entry, question, asked, images } = props;
  const gt = useGT();
  const kinds = useInboxKinds();
  const editor = useRef<ComposerEditorHandle | null>(null);
  const rowHeight = useSharedValue<number | null>(null);
  const isTyping = useKeyboardState((keyboard) => keyboard.isVisible);
  const isShip = question.ships.length > 0;
  const hasAction = isShip || question.accept !== null;
  const { isFolded, onFold, onHeight } = useAnswerFold({
    hasAction,
    room: props.room,
    isTouched:
      isTyping || question.picked.length > 0 || question.typed !== "" || question.files > 0,
  });
  const select = (value: string) => question.select(asked, value);
  return (
    <InboxReplyBox
      thread={props.thread}
      bot={props.bot}
      draftKey={props.draftKey}
      editorRef={editor}
      ready={props.ready}
      asksWords={question.asks}
      disabled={props.disabled}
      onStop={props.onStop}
      rowHeight={rowHeight}
      onHeightChange={(height) => {
        onHeight(height);
        props.onHeight(height);
      }}
      onSend={question.reply}
      target={
        <ForkAttachedAnswers
          icon={<InboxKindIcon of={entry} size={16} />}
          topic={
            isShip
              ? gt`Instead of shipping`
              : question.accept
                ? gt`Instead of accepting`
                : forkItemTopic(question.request) || kinds(entry.category ?? "decision")
          }
          isFolded={isFolded}
          onFold={onFold}
          question={asked}
          named={question.isNamed}
          picked={question.picked}
          disabled={!question.answerable}
          onRead={() => {
            // `Keyboard.dismiss` does not reach the native editor.
            editor.current?.blur();
            Keyboard.dismiss();
          }}
          onSelect={select}
          renderPreview={(preview, value) => (
            <AnswerPreview
              picture={images.pictures.get(value)}
              onOpen={() => images.open(value)}
              otherwise={<QuestionMarkdown value={preview} {...question.place} />}
            />
          )}
          // The page says what went wrong.
          error={null}
          sends={null}
          tags={question.tags}
          onClear={select}
          rowHeight={rowHeight}
          hasFiles={question.files > 0}
          keep={asked.forkClash ? inboxClashKeeps(asked.forkClash) : undefined}
        />
      }
    />
  );
}
