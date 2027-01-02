import { useAtomValue } from "@effect/atom-react";
import { asksWords, pickedTags } from "@t3tools/client-runtime/state/fork-answering";
import {
  FORK_TASK_NOTE_LIMIT,
  readForkTaskDraft,
} from "@t3tools/client-runtime/state/fork-task-answer";
import {
  enterForkGroup,
  FORK_GROUP_SETTLE_MS,
  type ForkGroupDraft,
  readForkGroup,
  startForkGroup,
} from "@t3tools/client-runtime/state/fork-question-group";
import { type ForkTaskEntry, ofForkTaskKind } from "@t3tools/client-runtime/state/fork-tasks";
import { normalizeSelectedOptionValues } from "@t3tools/client-runtime/state/pending-user-input";
import { useGT, useMessages } from "gt-react-native";
import { useLayoutEffect, useRef, useState } from "react";
import { Keyboard, Pressable, useWindowDimensions, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { useSharedValue } from "react-native-reanimated";

import type { ComposerEditorHandle } from "../../components/ComposerEditor";
import { useComposerBottomInset } from "../../components/ComposerSurface";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { cn } from "../../lib/cn";
import { useStableCallback } from "../../lib/useStableCallback";
import { useThreadShell } from "../../state/entities";
import { appAtomRegistry } from "../../state/atom-registry";
import { pickBesideWords, userInputDraftsByRequestKeyAtom } from "../../state/fork-answer-drafts";
import { uploadedFiles, useDraftFiles } from "../../state/fork-answer-files";
import { mirrorAnswer } from "../../state/fork-question-replies";
import { adoptTaskWords, forkTaskCard } from "../../state/fork-tasks";
import { ForkPickTags, PICK_TAGS_HEIGHT } from "../threads/ForkPickTags";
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

const NOTHING: ForkGroupDraft = {};
/** As much as the server takes for one question. */
const FORK_GROUP_ANSWER_LIMIT = 2000;

/** A task on the question card: how it turned out, what its bot asks with that, with words and files, or only those. */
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
  const { group, lastOutcome } = asked;
  const thread = useThreadShell(ref);
  const stored = useAtomValue(userInputDraftsByRequestKeyAtom, (all) => all[requestKey]) ?? NOTHING;
  /** The question that is open, by its key. */
  const [at, setAt] = useState(() => startForkGroup(group, stored));
  const { open, isFirst, back, count } = readForkGroup(group, stored, at);
  const question = open.card;
  // The box edits a draft of its own, and the card reads the answer, so the two follow each other.
  const mirror = useStableCallback((key: string) => {
    if (key === group.first.key) adoptTaskWords(task, m);
    return mirrorAnswer({
      draftKey,
      requestKey,
      question,
      requestId: asked.request.requestId,
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the native editor's draft store and the open question's answer on the same text while the page is open
  useLayoutEffect(() => mirror(open.key), [mirror, open.key]);
  const { picked, words } = readForkTaskDraft(asked, stored);
  // The files belong to the whole task, so they stay in the box from one question to the next.
  const { count: files, isReady: hasUploaded } = useDraftFiles(draftKey, task.environmentId);
  const hasSaid = words.trim() !== "" || files > 0;
  const limit = isFirst ? FORK_TASK_NOTE_LIMIT : FORK_GROUP_ANSWER_LIMIT;
  const isTooLong = (stored[open.key]?.customAnswer ?? "").trim().length > limit;
  const step = enterForkGroup(group, stored, at, files > 0);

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
      stored === NOTHING &&
      files === 0 &&
      answerCardStartsFolded({
        // The button of a payment is on the page, where these answers would lie over it.
        isReadMeanwhile: task.script !== undefined || task.payment !== undefined,
        options: question.options.length,
        windowHeight: window.height,
        fontScale: window.fontScale,
      }),
  );
  const movedAt = useRef(Number.NEGATIVE_INFINITY);
  const rowHeight = useSharedValue<number | null>(null);
  const { style, resting } = useAnswerCardHeight({
    rowHeight,
    filesHeight: files > 0 && isTyping ? FILES_HEIGHT : 0,
    bottomInset: useComposerBottomInset(),
  });
  if (!thread) return null;
  const sends = isTooLong
    ? gt`Too long to send. Up to ${{ limit }} characters go with it.`
    : !isFirst || !hasSaid
      ? null
      : picked === null
        ? gt`Goes to ${{ bot }}. The task stays open.`
        : null;
  const moved = (to: string) => {
    movedAt.current = performance.now();
    setAt(to);
    setFolded(false);
  };
  /** What a second tap on the last question's button would do to this one. */
  const isSettling = () => performance.now() - movedAt.current < FORK_GROUP_SETTLE_MS;
  const enter = () => {
    if (isSettling()) return;
    // The last words typed reach the draft as this is pressed.
    const now = appAtomRegistry.get(userInputDraftsByRequestKeyAtom)[requestKey] ?? NOTHING;
    const then = enterForkGroup(group, now, at, files > 0);
    if (!then) return;
    if (then.type === "next") {
      moved(then.to);
      // One without options is answered by typing.
      if (readForkGroup(group, now, then.to).open.card.options.length === 0)
        editor.current?.focus();
      return;
    }
    if (uploadedFiles(draftKey, task.environmentId) === null)
      return Dialog.alert(
        gt`Attachments are not ready`,
        gt`Wait for uploads to finish, or retry failed uploads.`,
      );
    putAway();
    props.onSend();
  };
  // Folded, the card still says what Send would send.
  const folded = sends;
  const pickedHere = normalizeSelectedOptionValues(
    question,
    stored[open.key]?.selectedOptionValues,
  );
  const tags = pickedTags(question, pickedHere);
  const toggle = () => setFolded(!isFolded);
  const hasBack = back !== null && !isFolded;
  const fold = isFolded ? gt`Show answers` : gt`Hide answers`;
  return (
    <InboxReplyBox
      thread={thread}
      bot={bot}
      draftKey={draftKey}
      editorRef={editor}
      asksWords={asksWords(question, pickedHere)}
      ready={!disabled && !isTooLong && step !== null && (step.type === "next" || hasUploaded)}
      next={
        step?.type === "next"
          ? gt({ context: "goes to the next question of several" })`Next`
          : undefined
      }
      placeholder={
        isFirst
          ? undefined
          : question.options.length > 0
            ? gt`Or type your answer`
            : gt`Type your answer`
      }
      disabled={disabled}
      rowHeight={rowHeight}
      onHeightChange={props.onHeight}
      onSend={enter}
      target={
        <Animated.View testID="fork-answer-card" style={style}>
          <View
            className={cn("flex-row items-start pr-1", hasBack ? "pl-1" : "pl-4")}
            style={{ minHeight: ANSWER_CARD_HEAD }}
          >
            {hasBack ? (
              <AnswerCardControl
                icon="chevron.left"
                label={gt`Previous question`}
                width={36}
                onPress={() => moved(back)}
              />
            ) : null}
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
            {count ? (
              <View className="h-[44px] justify-center pl-2">
                <AppText
                  accessibilityLiveRegion="polite"
                  textRole="footnote"
                  className="tabular-nums text-foreground-muted"
                >
                  {gt`${{ at: count.at }} of ${{ total: count.of }}`}
                </AppText>
              </View>
            ) : null}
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
              picked={pickedHere}
              disabled={disabled}
              isTyping={isTyping}
              maxHeight={resting - (tags.length > 0 ? PICK_TAGS_HEIGHT : 0)}
              onRead={putAway}
              onSelect={(value) => {
                if (!isSettling()) pickBesideWords(requestKey, question, value);
              }}
              renderPreview={() => null}
              error={props.error}
              sends={sends}
              lastOutcome={isFirst ? lastOutcome : undefined}
            />
          )}
          <ForkPickTags
            tags={tags}
            disabled={disabled}
            onClear={(value) => pickBesideWords(requestKey, question, value)}
          />
        </Animated.View>
      }
    />
  );
}
