// fork: access-card. A sign-in or a prepared command, which is a card of its own rather than a
// question in one.
import type { ThreadUserInputQuestion } from "@t3tools/client-runtime/state/thread-requests";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { ForkInboxSignIn } from "./ForkInboxSignIn.tsx";
import { type AccessPlace, ForkPreparedAction } from "./ForkPreparedAction.tsx";

export const asksForAccess = (question: ThreadUserInputQuestion | null | undefined) =>
  question?.forkSignInInstanceId !== undefined || question?.forkPreparedAction !== undefined;

export function ForkAccessQuestion(props: {
  readonly threadRef: ScopedThreadRef;
  readonly requestId: RuntimeRequestId;
  readonly question: ThreadUserInputQuestion;
  readonly place: AccessPlace;
}) {
  const { question, ...target } = props;
  return question.forkSignInInstanceId ? (
    <ForkInboxSignIn
      {...target}
      questionId={question.id}
      instanceId={question.forkSignInInstanceId}
    />
  ) : (
    <ForkPreparedAction {...target} question={question} />
  );
}
