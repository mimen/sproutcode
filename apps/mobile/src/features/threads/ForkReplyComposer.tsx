import { nextPastedTextFileName } from "@t3tools/client-runtime/text-paste";
import { clampFileAttachmentUploadBytes } from "@t3tools/client-runtime/state/attachments";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import {
  type ComponentProps,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Pressable, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import {
  type ComposerMediaSource,
  convertPastedImagesToAttachments,
  createPastedTextComposerAttachment,
} from "../../lib/composerImages";
import { loadResizeImageAttachments } from "../../state/preferences";
import { noteReplyKey } from "../../state/fork-answering-state";
import { questionReplies } from "../../state/fork-question-replies";
import {
  pickQuestionAttachments,
  startQuestionImagePreparation,
} from "../../state/question-attachment-preparation";
import {
  appendComposerDraftAttachments,
  getComposerDraftSnapshot,
  removeComposerDraftAttachment,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { type ForkQuestions, useForkQuestionAnswer } from "../../state/use-fork-questions";
import { ForkAnswerCard, ForkRequestsButton } from "./ForkAnswerCard";
import { leaveCardField } from "./useCardWriting";
import { ForkRequestsSheet } from "./ForkRequestsSheet";
import { useThreadListActions } from "../home/useThreadListActions";
import { ThreadComposer, type ThreadComposerProps } from "./ThreadComposer";
import { threadTakesListActions } from "@t3tools/client-runtime/state/thread-list";

type Props = ThreadComposerProps & {
  readonly questions: ForkQuestions | undefined;
  /** A command about the thread, such as `/settle`, can run now. */
  readonly canRunThreadCommand: boolean;
};

/** Brings up the keyboard once an answer that needs words is picked, and not when one is restored. */
export function useFocusForWords(asks: boolean, focus: () => void) {
  const before = useRef(asks);
  const open = useEffectEvent(focus);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the native editor takes the focus once the pick is drawn, which can be made on any of several cards
  useEffect(() => {
    if (asks && !before.current) open();
    before.current = asks;
  }, [asks]);
}

/** The composer's own strip of files, which takes room from what is over it. */
export const FILES_HEIGHT = 84;

/** The thread's composer. While a question is open on it, what it holds is the answer to that. */
export function ForkReplyComposer({ questions, canRunThreadCommand, ...props }: Props) {
  const gt = useGT();
  const { settleThread } = useThreadListActions();
  const settles = canRunThreadCommand && threadTakesListActions(props.selectedThread);
  const attached = questions?.draftKey ? questions.attached : null;
  const answer = useForkQuestionAnswer(questions ?? null, attached);
  const files = useReplyFiles(questions?.draftKey ?? null, props.serverConfig);
  const { editorRef, onEditorFocusChange } = props;
  const [isFocused, setFocused] = useState(false);
  const hasKeyboard = useKeyboardState((state) => state.isVisible);
  const setComposer = questions?.setComposer;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets a card in the conversation focus the native editor
  useLayoutEffect(() => {
    setComposer?.({
      focus: () => editorRef?.current?.focus(),
      // `Keyboard.dismiss` does not reach the native editor.
      blur: () => {
        editorRef?.current?.blur();
        leaveCardField();
      },
    });
    return () => setComposer?.(null);
  }, [setComposer, editorRef]);
  const isTyping = isFocused && hasKeyboard;
  /** In a field of the card, for which the row of the composer makes room. */
  const [isWriting, setWriting] = useState(false);
  useFocusForWords(answer.asks, () => editorRef?.current?.focus());
  const own = {
    ...props,
    onEditorFocusChange: (focused: boolean) => {
      setFocused(focused);
      onEditorFocusChange?.(focused);
    },
    // A password half typed stays, whatever else comes up.
    ...(questions?.ref && (!questions.isBlocked || questions.current?.secret)
      ? {
          forkAsks: {
            card:
              questions.current || questions.request ? (
                <ForkAnswerCard
                  questions={questions}
                  answer={answer}
                  workspaceRoot={props.projectCwd}
                  isTyping={isTyping}
                  rowHeight={props.rowHeight}
                  filesHeight={answer.draft?.attachmentCount && isFocused ? FILES_HEIGHT : 0}
                  bottomInset={props.bottomInset ?? 0}
                  isRowFolded={isWriting}
                  onWriting={(writing) => {
                    setWriting(writing);
                    onEditorFocusChange?.(writing);
                  }}
                  onShowReply={() => {
                    // Its row has to be there again before it can take the focus.
                    setWriting(false);
                    requestAnimationFrame(() => editorRef?.current?.focus());
                  }}
                />
              ) : null,
            isRowFolded: isWriting,
            button:
              questions.current ||
              questions.request ||
              questions.items.length + questions.snoozed.length === 0 ? null : (
                <ForkRequestsButton questions={questions} size={18} />
              ),
          },
        }
      : {}),
  };
  const sheet = questions ? <ForkRequestsSheet questions={questions} /> : null;
  if (!questions?.ref || !questions.draftKey || !attached) {
    const ref = questions?.ref;
    return (
      <>
        <ThreadComposer
          {...own}
          onSettleThread={settles ? () => void settleThread(props.selectedThread) : undefined}
          onChangeDraftMessage={(text) => {
            noteReplyKey();
            if (ref) questionReplies.noteMessageTyping(ref, true);
            props.onChangeDraftMessage(text);
          }}
          onSendMessage={async (...args) => {
            const sent = await props.onSendMessage(...args);
            if (ref && sent !== null) questionReplies.noteMessageTyping(ref, false);
            return sent;
          }}
        />
        {sheet}
      </>
    );
  }
  const { draftKey, conflict, ref } = questions;
  const isDone = questions.isDone(attached.requestId);
  return (
    <>
      <ThreadComposer
        {...own}
        draftKey={draftKey}
        placeholder={answer.asks ? gt`Add the details` : gt`Reply to the agent`}
        promptSuggestion={null}
        compactBeforeSend={null}
        onFreshSession={undefined}
        onForkLatest={undefined}
        onSettleThread={undefined}
        offersSideChat={false}
        hasCompactableConversation={false}
        queueCount={0}
        activeThreadBusy={false}
        redirectsApproval={false}
        canStopThread={false}
        onResumeQueue={null}
        sendBlockedReason={
          conflict
            ? gt`This question changed or closed`
            : isDone
              ? gt`Submitting...`
              : !questions.canOperate
                ? gt`This connection cannot submit answers.`
                : null
        }
        onChangeDraftMessage={(text) => {
          questionReplies.noteTyping(ref, true);
          setComposerDraftText(draftKey, text);
          questions.onReplyChange();
        }}
        onPickDraftMedia={(source) => files.pick(source)}
        onPickDraftFiles={() => files.pick("files")}
        onNativePasteImages={files.pasteImages}
        onNativePasteText={files.pasteText}
        onRemoveDraftImage={(id) => removeComposerDraftAttachment(draftKey, id)}
        forkReply={{
          settingsDraftKey: props.draftKey,
          ready: answer.ready,
          bar: null,
          send: async () => {
            // An answer needs no thread run to follow, so the conversation comes back into view.
            if (!answer.submit()) return;
            questionReplies.noteTyping(ref, false);
            editorRef?.current?.blur();
          },
        }}
      />
      {sheet}
    </>
  );
}

/** The question a reply goes to, and the way out of replying to it. */
export function ForkReplyTarget(props: {
  readonly topic: string;
  readonly onShow: () => void;
  readonly onClear: () => void;
}) {
  const gt = useGT();
  return (
    <View className="flex-row items-center pl-4 pr-1">
      <Pressable
        accessibilityRole="button"
        accessibilityHint={gt`Goes to the question`}
        className="min-h-[44px] min-w-0 flex-1 flex-row items-center gap-2 active:opacity-60"
        onPress={props.onShow}
      >
        <SymbolView
          name="arrow.turn.down.right"
          size={14}
          tintColorClassName="accent-adaptive-indigo-600-300"
        />
        <AppText
          textRole="footnote"
          numberOfLines={1}
          className="shrink font-t3-medium text-adaptive-indigo-600-300"
        >
          {gt`Reply to ${{ topic: props.topic }}`}
        </AppText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Stop replying to this question`}
        className="size-[44px] items-center justify-center active:opacity-60"
        onPress={props.onClear}
      >
        <SymbolView
          name="xmark"
          size={14}
          weight="semibold"
          tintColorClassName="accent-icon-muted"
        />
      </Pressable>
    </View>
  );
}

/** Files go beside an answer rather than into its text, unlike a message's. */
export function useReplyFiles(
  draftKey: string | null,
  serverConfig: ComponentProps<typeof ThreadComposer>["serverConfig"],
) {
  const gt = useGT();
  const maxUploadBytes = serverConfig?.environment.capabilities.fileAttachments?.maxUploadBytes;
  const report = (error: string | null, rejected: number) => {
    if (error || rejected > 0)
      Dialog.alert(gt`Could not attach file`, error ?? gt`Too many attachments.`);
  };
  const scope = (key: string) => ({
    // The question keeps a file picked for it even if the composer has moved on.
    isActive: () => true,
    append: (attachments: Parameters<typeof appendComposerDraftAttachments>[1]) =>
      appendComposerDraftAttachments(key, attachments),
  });
  return {
    pick: async (kind: ComposerMediaSource | "files") => {
      if (draftKey === null) return;
      const picked = await settlePromise(async () =>
        pickQuestionAttachments({
          key: draftKey,
          kind,
          maxUploadBytes,
          resizeImages: await loadResizeImageAttachments(),
          ...scope(draftKey),
        }),
      );
      if (AsyncResult.isFailure(picked)) Dialog.alert(gt`Could not attach file`, gt`Try again.`);
      else report(picked.value.error, picked.value.rejected);
    },
    pasteImages: async (uris: ReadonlyArray<string>) => {
      if (draftKey === null || uris.length === 0) return false;
      const preparation = startQuestionImagePreparation(draftKey);
      const pasted = await settlePromise(async () =>
        preparation.complete(
          await convertPastedImagesToAttachments({
            uris,
            resizeImages: await loadResizeImageAttachments(),
          }),
          scope(draftKey),
        ),
      );
      preparation.finish();
      if (AsyncResult.isFailure(pasted)) {
        Dialog.alert(gt`Could not paste image`, gt`Try again.`);
        return false;
      }
      report(pasted.value.error, pasted.value.rejected);
      return pasted.value.error === null && pasted.value.rejected === 0;
    },
    pasteText: async (paste: { readonly text: string }) => {
      if (draftKey === null || maxUploadBytes === undefined) return false;
      const attached = await settlePromise(async () =>
        createPastedTextComposerAttachment({
          text: paste.text,
          name: nextPastedTextFileName(
            getComposerDraftSnapshot(draftKey).attachments.map(({ name }) => name),
          ),
          maxBytes: clampFileAttachmentUploadBytes(maxUploadBytes),
        }),
      );
      if (AsyncResult.isFailure(attached)) {
        Dialog.alert(gt`Could not attach pasted text`, gt`Try again.`);
        return false;
      }
      const rejected = appendComposerDraftAttachments(draftKey, [attached.value]);
      report(null, rejected);
      return rejected === 0;
    },
  };
}
