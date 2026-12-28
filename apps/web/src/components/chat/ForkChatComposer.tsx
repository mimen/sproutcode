import { useGT } from "gt-react";
import type { ComponentProps } from "react";

import { usePendingUserInputAnswers } from "../../questionAttachments";
import { userInputDraftKey } from "@t3tools/client-runtime/state/thread-requests";
import { ChatComposer } from "./ChatComposer";
import { ForkAnswerPanel } from "./ForkAnswerPanel";
import { ForkRequestsButton } from "./ForkRequestsButton";
import type { useForkQuestions } from "./useForkQuestions";
import { sendsChoice } from "./useForkThreadAnswers";

const NO_APPROVALS: ComponentProps<typeof ChatComposer>["pendingApprovals"] = [];
const isEditor = (target: EventTarget) =>
  target instanceof Element && target.closest('[data-testid="composer-editor"]') !== null;

/** The composer, with the request it answers on top of it. */
export function ForkChatComposer({
  forkQuestions,
  isServerThread,
  ...props
}: Omit<
  ComponentProps<typeof ChatComposer>,
  "forkReply" | "forkReplyBar" | "forkReplyPlaceholder" | "forkInboxMenu"
> & {
  readonly forkQuestions: ReturnType<typeof useForkQuestions>;
  readonly isServerThread: boolean;
}) {
  const gt = useGT();
  const { attached, conflict, guard, threadRef } = forkQuestions;
  const question = attached?.questions[0];
  const isPicked = usePendingUserInputAnswers(
    (state) =>
      threadRef !== null &&
      attached !== null &&
      question !== undefined &&
      Boolean(
        state[userInputDraftKey(threadRef.environmentId, threadRef.threadId, attached.requestId)]?.[
          question.id
        ]?.selectedOptionValues?.length,
      ),
  );
  return (
    // Its own box would take the composer out of the layout around it.
    <div
      className="contents"
      onFocusCapture={(event) => isEditor(event.target) && guard.onFocus()}
      onBlurCapture={(event) => isEditor(event.target) && guard.onBlur()}
      onKeyDown={(event) => {
        // Menus, dictation and the editor's own popups take Escape first.
        if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        if (forkQuestions.leave()) event.preventDefault();
      }}
    >
      <ChatComposer
        {...props}
        // One that waits for the user to finish typing a reply has not come up yet.
        pendingApprovals={attached ? NO_APPROVALS : props.pendingApprovals}
        forkReply={attached ? (conflict ? "held" : "open") : null}
        forkReplyPlaceholder={
          isPicked && question && sendsChoice(question)
            ? gt`Add a note to your choice`
            : gt`Reply to the agent`
        }
        forkReplyBar={
          isServerThread && (
            <ForkAnswerPanel
              questions={{
                ...forkQuestions,
                cwd: props.gitCwd ?? undefined,
                canOperate: props.canOperateThread,
                supportsAttachments: props.supportsQuestionAttachments,
              }}
            />
          )
        }
        forkInboxMenu={isServerThread && <ForkRequestsButton questions={forkQuestions} />}
      />
    </div>
  );
}
