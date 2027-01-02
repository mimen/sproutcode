import { forkInboxReplyParts } from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { ThreadFeedMessage } from "@t3tools/client-runtime/work-log/thread-feed";
import { type ComponentProps, type ReactNode, use } from "react";

import { ForkQuestionsContext } from "../../state/fork-questions-context";
import { ForkAccessLine } from "./ForkAccessLine";
import { CommaDraftCard } from "./CommaDraftCard";
import { ForkDraftLine } from "./ForkDraftLine";
import { ForkAgentMessageRow, ForkInboxReplyRow, ForkStretchLine } from "./ForkAgentRows";
import type { ForkAgentRow, ForkStretchRow } from "./forkAgentFeedRows";
import { ForkQuestionMark, ForkQuestionRow } from "./ForkQuestionCard";

type Passages = ComponentProps<typeof ForkQuestionMark>["passages"];
type FeedRow = ComponentProps<typeof ForkQuestionRow>["row"] & {
  readonly id: string;
  readonly message?: object;
  readonly forkAgent?: ForkAgentRow;
  readonly forkStretch?: ForkStretchRow;
};
type FeedProps = ComponentProps<typeof ForkInboxReplyRow>["feed"] & {
  readonly workflowOpening: { readonly messageId: string } | null;
};

const rewritten = new WeakMap<object, unknown>();

/** The same row around a changed message, and the same object each time so it is drawn once. */
function withMessage<Row extends FeedRow>(row: Row, change: Partial<ThreadFeedMessage>): Row {
  const known = rewritten.get(row);
  if (known) return known as Row;
  const changed = { ...row, message: { ...row.message, ...change } };
  rewritten.set(row, changed);
  return changed;
}

/** fork: agent-messages. Null for a row that is not one of these. */
function agentRow<Info extends { readonly item: FeedRow }, Props extends FeedProps>(
  info: Info,
  props: Props,
  render: (info: Info, props: Props) => ReactNode,
): ReactNode {
  const row = info.item;
  const message = row.type === "message" ? (row.message as ThreadFeedMessage) : undefined;
  if (row.forkStretch)
    return <ForkStretchLine rowId={row.id} stretch={row.forkStretch} feed={props} />;
  // A workflow's first message shows as the script it runs.
  if (row.forkAgent && (!message || props.workflowOpening?.messageId !== message.id))
    return (
      <ForkAgentMessageRow
        rowId={row.id}
        row={row.forkAgent}
        feed={props}
        attachments={
          message?.attachments.length
            ? render({ ...info, item: withMessage(row, { text: "", createdBy: "user" }) }, props)
            : null
        }
      />
    );
  const reply = message?.role === "user" ? forkInboxReplyParts(message) : null;
  if (!reply) return null;
  const status = message?.projectedItem?.item.status;
  return (
    <ForkInboxReplyRow
      rowId={row.id}
      title={reply.title}
      words={reply.words}
      failed={status === "failed" || status === "cancelled"}
      feed={props}
    >
      {render({ ...info, item: withMessage(row, { text: reply.words }) }, props)}
    </ForkInboxReplyRow>
  );
}

/** An open draft is on the composer, so here it is a line. One that is over keeps its own row. */
function DraftRow(props: ComponentProps<typeof CommaDraftCard>) {
  const questions = use(ForkQuestionsContext);
  const { item, visibility, sourceThreadId } = props.projectedItem;
  const isOpen =
    item.type === "comma_draft" &&
    item.draftStatus === "open" &&
    item.forkSettledAs === undefined &&
    visibility === "local" &&
    sourceThreadId === props.threadId &&
    item.threadId === props.threadId;
  return isOpen && questions?.ref ? (
    <ForkDraftLine item={item} questions={questions} />
  ) : (
    <CommaDraftCard {...props} />
  );
}

/** A password or a code that is open on the composer, which is the one place it is typed in. */
function SecretRow(props: {
  readonly item: SecretRequestItem;
  readonly threadId: string;
  readonly children: ReactNode;
}) {
  const questions = use(ForkQuestionsContext);
  const open = questions?.items.find(({ secret }) => secret?.id === props.item.id);
  return questions?.ref && open ? (
    <ForkAccessLine open={open} questions={questions} />
  ) : (
    props.children
  );
}

/**
 * fork: inbox, comma-drafts, agent-messages. Draws a feed row with its question's mark and card, a
 * draft's card, or what agents sent each other.
 */
export const renderForkFeedRow =
  <Info extends { readonly item: FeedRow }, Props extends FeedProps>(
    passages: Passages,
    render: (info: Info, props: Props) => ReactNode,
  ) =>
  (info: Info, props: Props) => {
    const row = info.item;
    const only =
      row.type === "activity-group" && row.activities?.length === 1
        ? row.activities[0]?.projectedItem
        : undefined;
    return (
      <>
        <ForkQuestionMark passages={passages} rowId={row.id} />
        <ForkQuestionRow
          row={row}
          explained={passages.explained}
          workspaceRoot={props.workspaceRoot ?? null}
        >
          {only?.item.type === "comma_draft" ? (
            <DraftRow
              threadId={props.threadId}
              environmentId={props.environmentId}
              projectedItem={only}
            />
          ) : only?.item.type === "secret_request" ? (
            <SecretRow item={only.item} threadId={props.threadId}>
              {render(info, props)}
            </SecretRow>
          ) : (
            (agentRow(info, props, render) ?? render(info, props))
          )}
        </ForkQuestionRow>
      </>
    );
  };
