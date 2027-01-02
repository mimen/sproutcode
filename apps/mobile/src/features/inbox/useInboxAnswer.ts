import { asksWords, lacksWords, pickedTags } from "@t3tools/client-runtime/state/fork-answering";
import { forkItemLead, splitForkShips } from "@t3tools/client-runtime/state/fork-item";
import { forkAccepts } from "@t3tools/client-runtime/state/fork-invite";
import { normalizeSelectedOptionValues } from "@t3tools/client-runtime/state/pending-user-input";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  takesReply,
  type ThreadPendingUserInput,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ForkInboxItemResult } from "@t3tools/contracts/forkInboxList";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { useLayoutEffect } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { letGoOfPick, pickBesideWords } from "../../state/fork-answer-drafts";
import { prepareAnswer } from "../../state/fork-answer-files";
import { mirrorReply, replyDraftKey } from "../../state/fork-question-replies";
import { setComposerDraftText } from "../../state/use-composer-drafts";
import { useThreadRequestsForInbox } from "../../state/use-selected-thread-requests";

/** What the user typed as a task's outcome, by request, until it goes out. */
export const inboxOutcomesAtom = Atom.make<Readonly<Record<string, string>>>({}).pipe(
  Atom.keepAlive,
);

/** An Inbox question as the request a thread would show, with what is answered so far. */
export function useInboxAnswer(input: {
  readonly item: ForkInboxQuestionItem;
  readonly detail: ForkInboxItemResult;
  readonly threadRef: ScopedThreadRef;
  readonly thread: EnvironmentThreadShell | null;
  readonly createdAt: string;
  readonly canOperate: boolean;
}) {
  const { item, detail, threadRef, thread } = input;
  const { environmentId, threadId } = threadRef;
  const gt = useGT();
  // The pull request's card has the button that ships it.
  const asked = item.questions.map((raw) => {
    const question = { ...raw, multiSelect: raw.multiSelect ?? false };
    return { ...splitForkShips(question), accepts: forkAccepts(question) };
  });
  const request: ThreadPendingUserInput = {
    requestId: item.requestId,
    createdAt: input.createdAt,
    questions: asked.map(({ question }) => question),
    ...(item.responseMode ? { responseMode: item.responseMode } : {}),
    responseCapability: detail.responseCapability ?? "message",
    // Dismissing sits with the page's own actions.
    dismissible: false,
  };
  const state = useThreadRequestsForInbox(
    {
      environmentId,
      id: threadId,
      ...(thread ? { modelSelection: thread.modelSelection } : {}),
    },
    { approvals: [], userInputs: [request] },
    true,
  );
  const single = item.questions.length === 1 ? request.questions[0]! : null;
  const draftKey =
    single && takesReply(request)
      ? replyDraftKey(threadRef, { requestId: item.requestId, questionId: single.id })
      : null;
  // The reply box edits a draft, and the card reads the answer, so the two follow each other.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the native editor's draft store and the answer store on the same text while the page is open
  useLayoutEffect(
    () => (draftKey === null ? undefined : mirrorReply(threadRef, request)),
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the key names the request and version, and a new object for the same one must not restart the mirror
    [draftKey],
  );
  const outcomeKey = userInputDraftKey(environmentId, threadId, item.requestId);
  const drafts = state.activePendingUserInputDrafts;
  const draft = single ? drafts[single.id] : undefined;
  const blocked = request.questions.some(({ id }) => drafts[id]?.attachmentsBlocked);
  const answerable = input.canOperate && request.responseCapability !== "not_resumable";
  const lead = forkItemLead({
    isPicked: request.questions.some(
      (question) =>
        normalizeSelectedOptionValues(question, drafts[question.id]?.selectedOptionValues).length >
        0,
    ),
    holdsUnsent: Object.values(drafts).some(
      (one) => !!one.customAnswer?.trim() || !!one.attachmentCount,
    ),
  });
  const picked = single ? normalizeSelectedOptionValues(single, draft?.selectedOptionValues) : [];
  return {
    request,
    picked,
    tags: single ? pickedTags(single, picked) : [],
    asks: single !== null && asksWords(single, picked),
    lacks:
      single !== null &&
      lacksWords(single, {
        picked,
        words: draft?.customAnswer ?? "",
        hasFiles: (draft?.attachmentCount ?? 0) > 0,
      }),
    lead,
    ships: single ? asked[0]!.ships : [],
    /** The answers that are buttons on an invite's day as well. */
    accepts: single ? asked[0]!.accepts : [],
    single,
    draftKey,
    drafts,
    draft,
    answers: state.activePendingUserInputAnswers,
    answerable,
    blocked,
    outcomeKey,
    typed: draft?.customAnswer?.trim() ?? "",
    files: draft?.attachmentCount ?? 0,
    select: (question: ThreadPendingUserInput["questions"][number], value: string) => {
      // The words stay and go out with it, as on the card in a thread.
      if (draftKey) return pickBesideWords(outcomeKey, question, value);
      if (letGoOfPick(outcomeKey, question, value)) return;
      state.onSelectUserInputOption(item.requestId, question, value);
      if (draftKey) setComposerDraftText(draftKey, "");
    },
    type: (questionId: string, value: string) =>
      state.onChangeUserInputCustomAnswer(item.requestId, questionId, value),
    /** The answer with its files, as data that can be stored and sent later. */
    prepare(answers: ProviderUserInputAnswers) {
      const prepared = prepareAnswer(threadRef, request, answers, thread?.modelSelection);
      if (!prepared)
        Dialog.alert(
          gt`Attachments are not ready`,
          gt`Wait for uploads to finish, or retry failed uploads.`,
        );
      return prepared;
    },
  };
}

export type InboxAnswer = ReturnType<typeof useInboxAnswer>;
