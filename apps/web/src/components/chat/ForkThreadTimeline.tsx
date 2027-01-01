import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ComponentProps } from "react";

import { ForkAgentConversation } from "./ForkAgentConversation";
import {
  ForkAgentViewContext,
  useForkAgentConversation,
  useForkAgentMessages,
  useForkAgentView,
} from "./forkAgentView";
import { ForkComposerRequestsContext } from "./forkComposerRequests";
import type { ThreadTimeline } from "./ThreadTimeline";
import { type ForkQuestions, ForkQuestionsContext, useReleasingReply } from "./useForkQuestions";

type TimelineProps = ComponentProps<typeof ThreadTimeline>;
type ReplyToResponse = NonNullable<TimelineProps["onReplyToResponse"]>;

const ignoreReply: ReplyToResponse = () => false;

/** The open exchange with one agent, over the thread. */
function OpenConversation({
  threadRef,
  props,
}: {
  readonly threadRef: NonNullable<ReturnType<typeof parseScopedThreadKey>>;
  readonly props: TimelineProps;
}) {
  const { conversation, leave } = useForkAgentConversation(threadRef);
  const messages = useForkAgentMessages(threadRef).filter(
    ({ peer }) => peer.key === conversation?.peer,
  );
  if (conversation === null || messages.length === 0) return null;
  return (
    <ForkAgentConversation
      key={conversation.peer}
      threadRef={threadRef}
      messages={messages}
      openedFrom={conversation.item}
      leave={leave}
      history={props.historyControls}
      context={{
        environmentId: threadRef.environmentId,
        cwd: props.markdownCwd,
        timestampFormat: props.timestampFormat,
        onImageExpand: props.onImageExpand,
        onFileOpen: props.onFileOpen ?? ignoreFile,
      }}
    />
  );
}
const ignoreFile = () => {};

/**
 * The conversation without the questions the composer shows, and with the messages the header's
 * filter keeps. `timeline` is upstream's, so its import stays as is.
 */
export function ForkThreadTimeline({
  timeline: Timeline,
  questions,
  cwd,
  supportsQuestionAttachments,
  onDismissQuestion,
  onReplyToResponse,
  filterable,
  ...props
}: TimelineProps & {
  readonly timeline: typeof ThreadTimeline;
  readonly questions: Omit<
    ForkQuestions,
    "cwd" | "canOperate" | "supportsAttachments" | "onDismiss"
  >;
  readonly cwd: string | undefined;
  readonly supportsQuestionAttachments: boolean;
  readonly onDismissQuestion: ForkQuestions["onDismiss"];
  /** Whether a header above has the filter for messages between agents. */
  readonly filterable: boolean;
}) {
  const threadRef = filterable ? parseScopedThreadKey(props.routeThreadKey) : null;
  const { open } = useForkAgentConversation(threadRef);
  const agentView = useForkAgentView(threadRef && props.routeThreadKey, open);
  const replyToResponse = useReleasingReply(questions, onReplyToResponse ?? ignoreReply);
  return (
    <ForkQuestionsContext
      value={{
        ...questions,
        cwd,
        canOperate: props.canOperateThread === true,
        supportsAttachments: supportsQuestionAttachments,
        onDismiss: onDismissQuestion,
      }}
    >
      <ForkComposerRequestsContext value={questions.onComposerIds}>
        <ForkAgentViewContext value={agentView}>
          <Timeline
            {...props}
            {...(onReplyToResponse ? { onReplyToResponse: replyToResponse } : {})}
          />
        </ForkAgentViewContext>
        {threadRef ? <OpenConversation threadRef={threadRef} props={props} /> : null}
      </ForkComposerRequestsContext>
    </ForkQuestionsContext>
  );
}
