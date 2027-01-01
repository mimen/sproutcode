import { useGT } from "gt-react";
import type { ComponentProps } from "react";

import { ChatComposer } from "./ChatComposer";
import { ForkAnswerPanel } from "./ForkAnswerPanel";
import { ForkRequestsButton } from "./ForkRequestsButton";
import { useForkThreadName } from "./ForkShownFrom";
import type { useForkQuestions } from "./useForkQuestions";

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
  const { attached, conflict, guard, answers } = forkQuestions;
  const other =
    attached && answers.isShown(attached.requestId) ? answers.ownerOf(attached.requestId) : null;
  const thread = useForkThreadName(other);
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
        forkReplyPlaceholder={other ? gt`Reply to ${{ thread }}` : gt`Reply to the agent`}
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
