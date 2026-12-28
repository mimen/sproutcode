import {
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
  type PendingUserInputQuestion,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { Answering } from "@t3tools/client-runtime/state/fork-answering";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  keepHeldReplies,
  type ThreadRequestsResolved,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { create } from "zustand";
import { type DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { threadContextsReferencedByAnswer } from "../../pendingUserInput";
import {
  clearQuestionAttachmentDraft,
  countQuestionAttachments,
  hasActiveVoiceInputForQuestionRequest,
  moveDraftAttachments,
  questionAttachmentDraftId,
  questionAttachmentDraftPrefix,
  returnUnsentAnswersToThreadDraft,
  usePendingUserInputAnswers,
  useQuestionAttachmentPreparation,
} from "../../questionAttachments";
import type { PendingUserInput } from "../../session-logic";
import { hasActiveVoiceInputMatching } from "../../speech/voiceInputSession";
import { pendingDraftWork } from "./pendingDraftWork";
import { hasPendingKeys } from "./pendingKeys";

/** What each thread's composer has open. A thread opens on its chat, so nothing of it is kept. */
export const useAnswering = create<Record<string, Answering<PendingUserInput> | undefined>>(
  () => ({}),
);

function questionHoldsText(
  { environmentId, threadId }: ScopedThreadRef,
  requestId: RuntimeRequestId,
  questionId: string,
): boolean {
  const answers =
    usePendingUserInputAnswers.getState()[userInputDraftKey(environmentId, threadId, requestId)];
  const draft = questionAttachmentDraftId(environmentId, threadId, requestId, questionId);
  return (
    Boolean(answers?.[questionId]?.customAnswer?.trim()) ||
    countQuestionAttachments([draft]) > 0 ||
    hasPendingKeys(draft) ||
    pendingDraftWork.has(draft) ||
    hasActiveVoiceInputForQuestionRequest(environmentId, threadId, requestId, [{ id: questionId }])
  );
}

export const requestHoldsText = (threadRef: ScopedThreadRef, request: PendingUserInput) =>
  questionHoldsText(threadRef, request.requestId, request.questions[0]!.id);

/** Answers this client got accepted, until the server reports the request closed. */
export const useSentAnswers = create<Record<string, true>>(() => ({}));
const keptReplies = new Set<string>();

const decodeQuestionKey = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String])),
);
const decodeAnswerKey = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String, Schema.String])),
);

function activeVoiceInputOwners() {
  const owners: string[] = [];
  hasActiveVoiceInputMatching((owner) => {
    owners.push(owner);
    return false;
  });
  return owners;
}

/** Every question version of the thread that has a stored answer, files or dictation. */
function storedQuestions({ environmentId, threadId }: ScopedThreadRef) {
  const questions: { requestId: RuntimeRequestId; questionId: string }[] = [];
  for (const [key, answers] of Object.entries(usePendingUserInputAnswers.getState())) {
    const decoded = decodeAnswerKey(key);
    if (decoded._tag === "None") continue;
    const [environment, thread, requestId] = decoded.value;
    if (environment === environmentId && thread === threadId)
      for (const questionId of Object.keys(answers))
        questions.push({ requestId: RuntimeRequestId.make(requestId), questionId });
  }
  const prefix = questionAttachmentDraftPrefix(environmentId, threadId);
  for (const key of new Set([
    ...Object.keys(useComposerDraftStore.getState().draftsByThreadKey),
    ...Object.keys(useQuestionAttachmentPreparation.getState().counts),
    // One that is only spoken so far.
    ...activeVoiceInputOwners(),
  ])) {
    if (!key.startsWith(prefix)) continue;
    const decoded = decodeQuestionKey(decodeURIComponent(key.slice(prefix.length)));
    if (decoded._tag === "Some")
      questions.push({
        requestId: RuntimeRequestId.make(decoded.value[0]),
        questionId: decoded.value[1],
      });
  }
  return questions;
}

/** Keeps a reply its question closed on, and forgets answers the server has now confirmed. */
export function keepUnsentReplies(event: ThreadRequestsResolved): ThreadRequestsResolved {
  const { environmentId, threadId } = event;
  const threadRef = { environmentId, threadId };
  const pending = new Set(event.pendingRequestIds);
  const draftKey = (requestId: RuntimeRequestId) =>
    userInputDraftKey(environmentId, threadId, requestId);
  const result = keepHeldReplies(event, {
    attached: useAnswering.getState()[scopedThreadKey(threadRef)]?.request ?? null,
    stored: storedQuestions(threadRef),
    sent: (requestId) => useSentAnswers.getState()[draftKey(requestId)] === true,
    holds: ({ requestId, questionId }) => questionHoldsText(threadRef, requestId, questionId),
  });
  for (const requestId of result.kept) keptReplies.add(draftKey(requestId));
  useSentAnswers.setState(
    (sent) =>
      Object.fromEntries(
        Object.entries(sent).filter(([key]) => {
          const decoded = decodeAnswerKey(key);
          return (
            decoded._tag === "Some" &&
            (decoded.value[0] !== environmentId ||
              decoded.value[1] !== threadId ||
              pending.has(RuntimeRequestId.make(decoded.value[2])))
          );
        }),
      ),
    true,
  );
  return result.event;
}

export function discardReply(threadRef: ScopedThreadRef, requestId: RuntimeRequestId): void {
  const { environmentId, threadId } = threadRef;
  const key = userInputDraftKey(environmentId, threadId, requestId);
  for (const question of storedQuestions(threadRef))
    if (question.requestId === requestId)
      clearQuestionAttachmentDraft(
        questionAttachmentDraftId(environmentId, threadId, requestId, question.questionId),
      );
  keptReplies.delete(key);
  usePendingUserInputAnswers.setState(({ [key]: _, ...rest }) => rest, true);
}

/** The server can report the request closed before or after it accepts this client's answer. */
export function settleSentAnswer(threadRef: ScopedThreadRef, requestId: RuntimeRequestId): void {
  const key = userInputDraftKey(threadRef.environmentId, threadRef.threadId, requestId);
  if (keptReplies.has(key)) discardReply(threadRef, requestId);
  else useSentAnswers.setState({ [key]: true });
}

export function moveReplyToMessage(threadRef: ScopedThreadRef, requestId: RuntimeRequestId): void {
  returnUnsentAnswersToThreadDraft(threadRef.environmentId, threadRef.threadId, [requestId]);
  discardReply(threadRef, requestId);
}

export function restoreReplyText(
  { environmentId, threadId }: ScopedThreadRef,
  requestId: RuntimeRequestId,
  from: string,
  question: PendingUserInputQuestion,
): void {
  const key = userInputDraftKey(environmentId, threadId, requestId);
  const answers = usePendingUserInputAnswers.getState()[key];
  const text = answers?.[from]?.customAnswer;
  if (!text?.trim() || question.allowCustomAnswer === false) return;
  const draftId = (id: string): DraftId =>
    questionAttachmentDraftId(environmentId, threadId, requestId, id);
  const store = useComposerDraftStore.getState();
  const contexts = threadContextsReferencedByAnswer(
    text,
    store.getComposerDraft(draftId(from))?.threadContexts ?? [],
  );
  if (contexts.length)
    store.addThreadContexts(draftId(question.id), contexts, { appendReference: false });
  const { [from]: _, ...rest } = answers ?? {};
  usePendingUserInputAnswers.setState({
    [key]: { ...rest, [question.id]: setPendingUserInputCustomAnswer(question, undefined, text) },
  });
}

/** Sets the words typed about a question. They go beside what was picked, not in its place. */
export function writeReply(
  threadRef: ScopedThreadRef,
  requestId: RuntimeRequestId,
  question: PendingUserInputQuestion,
  text: string,
): void {
  if (question.allowCustomAnswer !== false)
    changeDraft(threadRef, requestId, question, (draft) => ({ ...draft, customAnswer: text }));
}

export const readPicked = (
  { environmentId, threadId }: ScopedThreadRef,
  requestId: RuntimeRequestId,
  question: PendingUserInputQuestion,
) =>
  normalizeSelectedOptionValues(
    question,
    usePendingUserInputAnswers.getState()[userInputDraftKey(environmentId, threadId, requestId)]?.[
      question.id
    ]?.selectedOptionValues,
  );

export function pickOption(
  threadRef: ScopedThreadRef,
  requestId: RuntimeRequestId,
  question: PendingUserInputQuestion,
  value: string,
): void {
  changeDraft(threadRef, requestId, question, ({ customAnswer, ...draft }) => ({
    ...togglePendingUserInputOptionSelection(question, draft, value),
    ...(customAnswer === undefined ? {} : { customAnswer }),
  }));
}

function changeDraft(
  { environmentId, threadId }: ScopedThreadRef,
  requestId: RuntimeRequestId,
  question: PendingUserInputQuestion,
  change: (draft: PendingUserInputDraftAnswer) => PendingUserInputDraftAnswer,
) {
  const key = userInputDraftKey(environmentId, threadId, requestId);
  usePendingUserInputAnswers.setState((state) => ({
    [key]: { ...state[key], [question.id]: change(state[key]?.[question.id] ?? {}) },
  }));
}

/** Moves a held reply to the question's new version, unless that version already has one. */
export function carryReply(
  threadRef: ScopedThreadRef,
  requestId: RuntimeRequestId,
  from: string,
  question: PendingUserInputQuestion,
): void {
  const { environmentId, threadId } = threadRef;
  if (questionHoldsText(threadRef, requestId, question.id)) return;
  restoreReplyText(threadRef, requestId, from, question);
  moveDraftAttachments(
    questionAttachmentDraftId(environmentId, threadId, requestId, from),
    questionAttachmentDraftId(environmentId, threadId, requestId, question.id),
  );
}

/** What answering reads, pointed at one request: the attached question's, or a card's own. */
export function scopeToRequest<
  Scope extends { readonly environmentId: string; readonly activeThreadId: string | null },
>(scope: Scope, request: PendingUserInput | null) {
  return {
    activePendingUserInput: request,
    activePendingRequestKey: userInputDraftKey(
      scope.environmentId,
      scope.activeThreadId,
      request?.requestId,
    ),
    draftScope: { ...scope, activePendingUserInput: request },
  };
}

/** Words dictated for a request go beside what was picked. In a provider's form they replace it. */
export const setSpokenAnswer = (
  requestId: string,
  question: PendingUserInputQuestion,
  draft: PendingUserInputDraftAnswer | undefined,
  text: string,
): PendingUserInputDraftAnswer =>
  requestId.startsWith("fork:inbox:")
    ? { ...draft, customAnswer: text }
    : setPendingUserInputCustomAnswer(question, draft, text);
