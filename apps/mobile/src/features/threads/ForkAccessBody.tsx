// fork: access-card. A password, a code or a sign-in on the composer. What is typed in it never reaches
// the reply box, a draft or a log.
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { useEffect, useEffectEvent } from "react";
import { View } from "react-native";

import type { ForkQuestions, useForkQuestionAnswer } from "../../state/use-fork-questions";
import { ForkAccessCard } from "./ForkAccessCard";
import { ForkAccessQuestion } from "./ForkAccessQuestion";
import { AccessOnComposer, focusAccessField } from "./ForkAccessScroll";
import { isInCardField, useCardWriting } from "./useCardWriting";

/** Longer than a field takes to get the keyboard. */
const TAKEN_MS = 250;

export function ForkAccessBody(props: {
  readonly questions: ForkQuestions;
  readonly answer: ReturnType<typeof useForkQuestionAnswer>;
  readonly secret: SecretRequestItem | null;
  /** The reply box has the keyboard. */
  readonly isTyping: boolean;
  readonly maxHeight: number;
  readonly onWriting: (isWriting: boolean) => void;
}) {
  const { questions, answer, secret } = props;
  const { environmentId, threadId } = questions.ref!;
  const { watch } = useCardWriting(props.onWriting);
  const takeKeyboard = useEffectEvent(() => {
    if (!props.isTyping) return;
    focusAccessField();
    // A card without a field, or one the user may not fill in, takes none.
    const timer = setTimeout(() => {
      if (!isInCardField()) questions.blur();
    }, TAKEN_MS);
    return () => clearTimeout(timer);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the card can open by itself under a reply box that has the keyboard, and what is typed next would become a message
  useEffect(() => takeKeyboard(), []);
  const request = questions.request;
  const question = request?.questions[0];
  return (
    <View className="shrink" style={{ maxHeight: props.maxHeight }} {...watch("access")}>
      <AccessOnComposer value>
        {secret ? (
          <ForkAccessCard
            environmentId={environmentId}
            threadId={threadId}
            projectedItem={projected(secret)}
            iconColor="transparent"
          />
        ) : request && question ? (
          <ForkAccessQuestion
            threadRef={questions.ref!}
            requestId={request.requestId}
            question={question}
            place={{
              disabled: !questions.canOperate || questions.isDone(request.requestId),
              onDecline: request.dismissible ? () => void answer.dismiss() : undefined,
              onDone: question.forkTask ? () => void answer.submit(true) : undefined,
            }}
          />
        ) : null}
      </AccessOnComposer>
    </View>
  );
}

const projected = (item: SecretRequestItem) =>
  ({
    item,
    visibility: "local",
    sourceThreadId: item.threadId,
  }) as OrchestrationV2ProjectedTurnItem;
