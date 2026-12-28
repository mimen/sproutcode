// fork: access-card. A sign-in or a prepared command, which is a card of its own rather than a
// question in one.
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ComponentProps } from "react";

import type { PendingUserInput } from "../../session-logic";
import { ForkInboxSignIn } from "./ForkInboxSignIn";
import { ForkPreparedAction } from "./ForkPreparedAction";

export const asksForAccess = (
  question: Pick<OrchestrationV2UserInputQuestion, "forkSignInInstanceId" | "forkPreparedAction">,
) => question.forkSignInInstanceId !== undefined || question.forkPreparedAction !== undefined;

export function ForkAccessQuestion({
  threadRef,
  request,
  disabled,
  place,
}: {
  threadRef: ScopedThreadRef;
  request: PendingUserInput;
  disabled: boolean;
  place: ComponentProps<typeof ForkPreparedAction>["place"];
}) {
  const question = request.questions[0]!;
  return question.forkSignInInstanceId ? (
    <ForkInboxSignIn
      threadRef={threadRef}
      requestId={request.requestId}
      questionId={question.id}
      instanceId={question.forkSignInInstanceId}
      place={{ ...place, disabled }}
    />
  ) : (
    <ForkPreparedAction
      threadRef={threadRef}
      requestId={request.requestId}
      question={question}
      disabled={disabled}
      {...(place ? { place } : {})}
    />
  );
}
