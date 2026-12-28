import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  NO_QUESTION_REPLY,
  forkInboxLabel,
  questionReply,
  questionReplyConflict,
  questionReplyPosition,
  splitQuestions,
  takesReply,
  type QuestionReplyEvent,
} from "@t3tools/client-runtime/state/thread-requests";
import { useAtomValue } from "@effect/atom-react";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import { useGT } from "gt-react";
import { createContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { inboxSession } from "../inbox/inboxSession";
import { type ComposerThreadTarget, useComposerDraftStore } from "../../composerDraftStore";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useThreadStructureValue } from "../../state/entities";
import { useStableCallback } from "../../hooks/useStableCallback";
import type { PendingUserInput } from "../../session-logic";
import { toastManager } from "../ui/toast";
import type { ChatComposerHandle } from "./ChatComposer";
import { selectForkPendingCards } from "./forkInboxCredentials";
import { snoozedDraftUntil, snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import {
  carryReply,
  isTypingMessage,
  messageHoldsText,
  moveReplyToMessage,
  readQuestionReply,
  requestHoldsText,
  scopeToRequest,
  useQuestionReplies,
  writeReply,
} from "./forkQuestionDrafts";
import type { ForkTaskClick } from "./forkThreadTask";
import { useForkThreadAnswers } from "./useForkThreadAnswers";

/** A sent answer lets go of the composer at once. */
const LETS_GO: ReadonlySet<RuntimeRequestId> = new Set();

type Conflict = { readonly kind: "revised" | "answered" | "closed" };

export function useForkQuestions(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly requests: readonly PendingUserInput[];
  readonly projection: Pick<ThreadStructure, "thread" | "runtimeRequests"> | null;
  readonly messageTarget: ComposerThreadTarget;
  readonly approvalOpen: boolean;
  readonly respondingIds: readonly RuntimeRequestId[];
  readonly composerRef: RefObject<ChatComposerHandle | null>;
}) {
  const { threadRef, requests, projection, messageTarget, approvalOpen, respondingIds } = input;
  const gt = useGT();
  const now = useNowMinute() + "Z";
  const nowMs = Date.parse(now);
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const { inline, forms } = splitQuestions(requests);
  const state = useQuestionReplies((replies) =>
    threadKey === null ? NO_QUESTION_REPLY : (replies[threadKey] ?? NO_QUESTION_REPLY),
  );
  const loaded = projection !== null && projection.thread.id === threadRef?.threadId;
  const answers = useForkThreadAnswers({
    threadRef,
    loaded,
    inline,
    attached: state.attached,
    savedModel: projection?.thread.modelSelection,
  });
  /** What the user is done with for now, whether it is on its way or with the agent. */
  const sending = new Set([
    ...respondingIds,
    ...[...inline, ...(state.attached ? [state.attached] : [])].flatMap((request) =>
      answers.isLeaving(request) ? [request.requestId] : [],
    ),
  ]);
  const live = inline.filter((request) => !sending.has(request.requestId));
  const awake = live.filter((request) => !snoozedQuestionUntil(request.questions[0], nowMs));
  const [reveal, setReveal] = useState<{ readonly id: RuntimeRequestId } | null>(null);

  const holds = () => {
    const { attached } = threadRef ? readQuestionReply(threadRef) : NO_QUESTION_REPLY;
    return {
      // Sent words stay in the box while they can be undone, and no longer hold the composer.
      reply: Boolean(
        threadRef &&
        attached &&
        !sending.has(attached.requestId) &&
        requestHoldsText(threadRef, attached),
      ),
      message: messageHoldsText(messageTarget),
    };
  };
  const send = (event: QuestionReplyEvent) => {
    if (!threadRef || threadKey === null) return NO_QUESTION_REPLY;
    const current = readQuestionReply(threadRef);
    const next = questionReply(current, event);
    if (next !== current) useQuestionReplies.setState({ [threadKey]: next });
    return next;
  };
  const sync = () => {
    const { reply, message } = holds();
    send({
      type: "questions",
      pending: live,
      awake,
      holds: { reply, message: message || isTypingMessage(messageTarget) },
      composerTaken: approvalOpen || forms.length > 0,
      sending: LETS_GO,
    });
  };
  const syncStable = useStableCallback(sync);
  // Read apart from the projection, whose outline leaves rows out. A draft has no detail to read.
  const pendingCards = useThreadStructureValue(loaded ? threadRef : null, selectForkPendingCards);
  const questionsKey = JSON.stringify([
    threadKey,
    inline.map((request) => [request.requestId, request.questions[0]?.id]),
    awake.map((request) => request.requestId),
    [...sending],
    approvalOpen,
    forms.length > 0,
  ]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- questions arrive, change and close on the server, and what is typed at that moment lives in stores this view does not subscribe to
  useLayoutEffect(() => {
    if (loaded) syncStable();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- The key is everything the server can change about the open questions.
  }, [loaded, questionsKey, syncStable]);

  const { attached } = state;
  const status = attached
    ? projection?.runtimeRequests.find((request) => request.id === attached.requestId)?.status
    : undefined;
  const mismatch =
    attached && !sending.has(attached.requestId) ? questionReplyConflict(state, inline) : null;
  const conflict: Conflict | null =
    mismatch === "closed"
      ? { kind: status === "resolved" ? "answered" : "closed" }
      : mismatch && { kind: mismatch };

  /** False when the composer holds text for something else, which it never lets go of. */
  const attach = (request: PendingUserInput) =>
    send({ type: "attach", question: request, holds: holds() }).attached?.requestId ===
    request.requestId;
  const explainHeld = () => {
    const current = threadRef ? readQuestionReply(threadRef).attached : null;
    toastManager.add({
      type: "info",
      title: current
        ? gt`Your reply to ${{ topic: forkInboxLabel(current) ?? "" }} is still in the composer`
        : gt`You have a message in the composer`,
      description: gt`Send it or clear it first.`,
      data: { threadRef },
    });
  };
  const focus = () => input.composerRef.current?.focusAtEnd();

  const { returned } = useAtomValue(inboxSession.stateAtom);
  // An undo from before this chat opened must not move it.
  const reopened = useRef(returned);
  const reopen = useStableCallback((version: string) => {
    const request = inline.find((one) => answers.versionOf(one) === version);
    if (!request) return;
    setReveal({ id: request.requestId });
    if (takesReply(request)) attach(request);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Undo is pressed on a line or a key that knows no thread, and what it brought back opens where it was
  useEffect(() => {
    if (returned === reopened.current) return;
    reopened.current = returned;
    if (returned !== null) reopen(returned);
  }, [returned, reopen]);

  return {
    threadRef,
    now,
    inline,
    awake,
    forms,
    // An open secret or draft already has its own card in the conversation.
    cards: pendingCards.filter(
      (card) => card.type !== "comma_draft" || !snoozedDraftUntil(card, nowMs),
    ),
    attached,
    conflict,
    sending,
    answers,
    position: questionReplyPosition(state, awake),
    reveal,
    show: useStableCallback((id: RuntimeRequestId) => setReveal({ id })),
    attach: useStableCallback(attach),
    explainHeld: useStableCallback(explainHeld),
    /** Goes to a question's card and takes it up, unless the composer is busy with something else. */
    onOpen: useStableCallback((request: PendingUserInput) => {
      setReveal({ id: request.requestId });
      if (approvalOpen || forms.length > 0 || !takesReply(request)) return;
      if (sending.has(request.requestId)) return;
      if (attach(request)) focus();
    }),
    /** Answered or closed as far as this thread knows, whatever another list still says. */
    isOver: (key: string) =>
      answers.isGone(key) ||
      inline.some((request) => request.requestId === key && sending.has(request.requestId)) ||
      projection?.runtimeRequests.some(({ id, status }) => id === key && status !== "pending") ===
        true,
    onReply: useStableCallback((request: PendingUserInput) => {
      if (!takesReply(request) || sending.has(request.requestId)) return;
      if (attach(request)) focus();
      else explainHeld();
    }),
    onStep: useStableCallback((by: 1 | -1) => {
      const { at } = send({ type: "step", by, pending: inline, awake, holds: holds() });
      if (at) setReveal({ id: at });
    }),
    submit: (
      request: PendingUserInput,
      resolved: ProviderUserInputAnswers,
      task: ForkTaskClick | undefined,
    ) => {
      const draft = useComposerDraftStore.getState().getComposerDraft(messageTarget);
      const pick =
        typeof messageTarget !== "string" && draft?.modelSelectionExplicit && draft.activeProvider
          ? draft.modelSelectionByProvider[draft.activeProvider]
          : undefined;
      return answers.submit(request, resolved, task, pick);
    },
    /** Puts words that did not go out back in the box. */
    onEditReply: useStableCallback((request: PendingUserInput, words: string) => {
      if (!threadRef) return;
      writeReply(threadRef, request.requestId, request.questions[0]!, words);
      if (attach(request)) focus();
    }),
    onClear: useStableCallback(() => {
      send({ type: "clear", pending: inline, awake });
      focus();
    }),
    holdsReply: () => holds().reply,
    /** Hands the composer back for something only a message can carry, unless a reply is started. */
    release: useStableCallback(() => {
      if (attached && !holds().reply)
        flushSync(() => void send({ type: "clear", pending: inline, awake }));
    }),
    onUseNewVersion: useStableCallback(() => {
      const live = inline.find((request) => request.requestId === attached?.requestId);
      const question = live?.questions[0];
      if (!threadRef || !attached || !live || !question) return;
      carryReply(threadRef, live.requestId, attached.questions[0]!.id, question);
      attach(live);
      focus();
    }),
    onMoveToMessage: useStableCallback((requestId: RuntimeRequestId) => {
      if (!threadRef) return;
      moveReplyToMessage(threadRef, requestId);
      sync();
      focus();
    }),
    /** Emptying a reply that can no longer be sent lets go of it. */
    replyChanges:
      (change: (questionId: string, value: string) => void) =>
      (questionId: string, value: string) => {
        change(questionId, value);
        if (conflict) sync();
      },
  };
}

export type ForkQuestions = ReturnType<typeof useForkQuestions> & {
  readonly cwd: string | undefined;
  readonly canOperate: boolean;
  readonly supportsAttachments: boolean;
  readonly onSelect: (request: PendingUserInput, questionId: string, value: string) => boolean;
  readonly onAnswer: (request: PendingUserInput, task?: ForkTaskClick) => void;
  readonly onDismiss: (requestId: RuntimeRequestId) => unknown;
};

export const ForkQuestionsContext = createContext<ForkQuestions | null>(null);

/** A callback that hands the composer back first, for something only a message can carry. */
export const useReleasingReply = <Args extends ReadonlyArray<unknown>, Result>(
  forkQuestions: Pick<ReturnType<typeof useForkQuestions>, "release">,
  callback: (...args: Args) => Result,
) =>
  useStableCallback((...args: Args) => {
    forkQuestions.release();
    return callback(...args);
  });

interface DraftScope {
  readonly environmentId: EnvironmentId;
  readonly activeThreadId: ThreadId | null;
}

/** Answering from a question's own card, with the composer's handlers pointed at that card. */
export function useForkCardAnswers<Scope extends DraftScope>(
  forkQuestions: Pick<ReturnType<typeof useForkQuestions>, "attach" | "explainHeld">,
  draftScope: Scope,
  handlers: {
    readonly select: (
      questionId: string,
      value: string,
      scope: ReturnType<typeof scopeToRequest<Scope>>,
    ) => boolean;
    readonly advance: (
      taskClick: ForkTaskClick | undefined,
      scope: ReturnType<typeof scopeToRequest<Scope>>,
    ) => void;
  },
) {
  const { environmentId, activeThreadId } = draftScope;
  return {
    onSelect: useStableCallback((request: PendingUserInput, questionId: string, value: string) => {
      if (
        !forkQuestions.attach(request) &&
        activeThreadId &&
        requestHoldsText({ environmentId, threadId: activeThreadId }, request)
      ) {
        forkQuestions.explainHeld();
        return false;
      }
      return handlers.select(questionId, value, scopeToRequest(draftScope, request));
    }),
    onAnswer: useStableCallback((request: PendingUserInput, taskClick?: ForkTaskClick) =>
      handlers.advance(taskClick, scopeToRequest(draftScope, request)),
    ),
  };
}
