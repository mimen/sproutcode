import { useGT } from "gt-react";
import type { ComponentProps } from "react";

import { ChatComposer } from "./ChatComposer";
import { ForkAnswerPanel } from "./ForkAnswerPanel";
import { clearsPick, ComposerPick, useThreadPick } from "./ForkPickTags";
import { ForkRequestsButton } from "./ForkRequestsButton";
import { useForkThreadName } from "./ForkShownFrom";
import type { ForkQuestions, useForkQuestions } from "./useForkQuestions";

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
  readonly forkQuestions: ReturnType<typeof useForkQuestions> & Pick<ForkQuestions, "onAnswer">;
  readonly isServerThread: boolean;
}) {
  const gt = useGT();
  const { attached, conflict, guard, answers } = forkQuestions;
  const other =
    attached && answers.isShown(attached.requestId) ? answers.ownerOf(attached.requestId) : null;
  const thread = useForkThreadName(other);
  const pick = useThreadPick(forkQuestions, props.supportsQuestionAttachments);
  return (
    // Its own box would take the composer out of the layout around it.
    <div
      className="contents"
      onFocusCapture={(event) => isEditor(event.target) && guard.onFocus()}
      onBlurCapture={(event) => isEditor(event.target) && guard.onBlur()}
      onKeyDown={(event) => {
        if (pick && clearsPick(event, pick, pick.words)) return;
        // Menus, dictation and the editor's own popups take Escape first.
        if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        if (forkQuestions.leave()) event.preventDefault();
      }}
    >
      <ComposerPick value={pick}>
        <ChatComposer
          {...props}
          // One that waits for the user to finish typing a reply has not come up yet.
          pendingApprovals={attached ? NO_APPROVALS : props.pendingApprovals}
          forkReply={attached ? (conflict || pick?.lacks ? "held" : "open") : null}
          forkReplyPlaceholder={
            pick?.asks
              ? gt`Add the details`
              : other
                ? gt`Reply to ${{ thread }}`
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
      </ComposerPick>
    </div>
  );
}
