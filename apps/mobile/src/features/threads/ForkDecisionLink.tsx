import { forkAnswerOutcome } from "@t3tools/client-runtime/state/fork-answering";
import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import type { getQuestionAnswerHistory } from "@t3tools/client-runtime/work-log/user-input";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { forkInboxTopic } from "@t3tools/contracts/forkInbox";
import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { QuestionAnswerHistory } from "./QuestionAnswerHistory";
import { WorkLogIconSlot } from "./work-log-layout";

type Props = { row: ThreadFeedActivity; environmentId: EnvironmentId };

/** What the line of a question says: what it was about, then its answer or how it closed. */
export function forkQuestionLead(
  item: ThreadFeedActivity["projectedItem"]["item"],
  answer: string | undefined,
  answered: boolean,
) {
  if (item.type !== "user_input_request" || !item.questions[0]?.forkRevision) return undefined;
  const [asked] = item.questions;
  const { question } = asked;
  const title = asked.forkFacts?.title ?? forkInboxTopic(item) ?? question;
  const preview = answered
    ? answer && forkAnswerOutcome(asked, answer)
    : item.status === "cancelled"
      ? item.title
      : undefined;
  const isOpen = !answered && item.status === "waiting";
  return {
    question,
    title,
    preview,
    answered,
    isOpen,
    label: [title, preview].filter(Boolean).join(": "),
  };
}

/** A question that is over is one line, and opens to all that was asked and said. */
export function ForkQuestionLead({
  question,
  title,
  preview,
  answered,
  isOpen,
  expanded,
}: {
  readonly question: string;
  readonly title: string;
  readonly preview: string | null | undefined;
  /** Otherwise the preview says how it closed, such as dismissed. */
  readonly answered: boolean;
  readonly isOpen: boolean;
  readonly expanded: boolean;
}) {
  const gt = useGT();
  const outcome = preview || (answered ? gt`Answered` : isOpen ? null : gt`Dismissed`);
  return (
    <View className="min-w-0 flex-1 flex-row items-start gap-1.5 py-1">
      <WorkLogIconSlot>
        <SymbolView
          name={answered ? "checkmark.circle" : isOpen ? "questionmark.bubble" : "slash.circle"}
          size={15}
          weight="medium"
          tintColorClassName={
            answered
              ? "accent-adaptive-emerald-600-400"
              : isOpen
                ? "accent-adaptive-indigo-600-300"
                : "accent-foreground-muted"
          }
        />
      </WorkLogIconSlot>
      <Text
        className="shrink font-t3-medium text-base text-foreground"
        {...(expanded ? {} : { numberOfLines: 1 })}
      >
        {expanded ? question : title}
      </Text>
      {!expanded && outcome ? (
        <Text className="min-w-[30%] flex-1 text-base text-foreground-muted" numberOfLines={1}>
          {outcome}
        </Text>
      ) : null}
    </View>
  );
}

export function ForkDecisionBody({
  row,
  entries = [],
  log: { environmentId, renderReasoning },
}: Pick<Props, "row"> & {
  entries: ReturnType<typeof getQuestionAnswerHistory>["entries"] | undefined;
  log: Pick<Props, "environmentId"> & {
    renderReasoning: (markdown: string) => ReactNode;
  };
}) {
  const gt = useGT();
  const { item } = row.projectedItem;
  if (item.type !== "user_input_request") return null;
  const answer = item.questionAnswer?.requestId === item.requestId;
  const context = item.questions[0]?.forkContext;
  const files = entries
    .filter((entry) => entry.attachments.length)
    .map((entry) => ({ ...entry, question: undefined, text: "" }));
  const text = entries
    .map((entry) => entry.text)
    .filter(Boolean)
    .join("\n");
  const response = (
    <>
      <WorkLogIconSlot>
        <SymbolView
          name="checkmark.circle"
          size={14}
          weight="medium"
          tintColorClassName="accent-adaptive-emerald-600-400"
        />
      </WorkLogIconSlot>
      <Text className="shrink text-base text-foreground">{text || gt`Answered`}</Text>
    </>
  );
  return (
    <View className="gap-1">
      {answer ? (
        <View className="flex-row items-center gap-1.5 px-0.5">{response}</View>
      ) : item.title ? (
        <Text className="ms-8 text-sm text-foreground-muted">{item.title}</Text>
      ) : null}
      {files.length > 0 ? (
        <QuestionAnswerHistory environmentId={environmentId} entries={files} />
      ) : null}
      {answer && context ? <View className="ms-8">{renderReasoning(context)}</View> : null}
    </View>
  );
}
