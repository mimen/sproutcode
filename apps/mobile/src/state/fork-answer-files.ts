import {
  questionAnswerModel,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  ProviderUserInputAnswers,
  UserInputAttachments,
} from "@t3tools/contracts/providerPolicy";

import { scopedThreadKey } from "../lib/scopedEntities";
import { appAtomRegistry } from "./atom-registry";
import { replyDraftKey } from "./fork-question-replies";
import { questionAttachmentPreparationAtom } from "./question-attachments";
import { composerDraftsAtom, useComposerDraft } from "./use-composer-drafts";

/** The files of a draft as a server knows them, or null while one is not there yet. */
export function uploadedFiles(
  draftKey: string,
  environmentId: EnvironmentId,
): UserInputAttachments[string] | null {
  if ((appAtomRegistry.get(questionAttachmentPreparationAtom)[draftKey] ?? 0) > 0) return null;
  const files = appAtomRegistry.get(composerDraftsAtom)[draftKey]?.attachments ?? [];
  if (
    files.some((file) => !file.uploadedAttachmentId || file.uploadEnvironmentId !== environmentId)
  )
    return null;
  return files.map((file) => ({
    type: file.type,
    id: file.uploadedAttachmentId!,
    name: file.name,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
  }));
}

/** What a draft holds besides its text, and whether all of it is with the server. */
export function useDraftFiles(draftKey: string, environmentId: EnvironmentId) {
  const isPreparing = useAtomValue(
    questionAttachmentPreparationAtom,
    (counts) => (counts[draftKey] ?? 0) > 0,
  );
  const { attachments } = useComposerDraft(draftKey);
  return {
    count: attachments.length,
    isReady:
      !isPreparing &&
      attachments.every(
        (file) => file.uploadedAttachmentId && file.uploadEnvironmentId === environmentId,
      ),
  };
}

/** The answer with its files, as data that can be stored and sent later, or null as above. */
export function prepareAnswer(
  ref: ScopedThreadRef,
  request: ThreadPendingUserInput,
  answers: ProviderUserInputAnswers,
  savedModel: ModelSelection | undefined,
) {
  const attachments: Record<string, UserInputAttachments[string]> = {};
  for (const { id } of request.questions) {
    const files = uploadedFiles(
      replyDraftKey(ref, { requestId: request.requestId, questionId: id }),
      ref.environmentId,
    );
    if (files === null) return null;
    if (files.length > 0) attachments[id] = files;
  }
  const pick =
    appAtomRegistry.get(composerDraftsAtom)[scopedThreadKey(ref.environmentId, ref.threadId)]
      ?.modelSelection;
  return {
    answers,
    ...(Object.keys(attachments).length ? { attachmentsByQuestionId: attachments } : {}),
    ...questionAnswerModel(request, savedModel, pick),
  };
}
