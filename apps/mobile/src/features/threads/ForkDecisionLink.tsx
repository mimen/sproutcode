import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import type { getQuestionAnswerHistory } from "@t3tools/client-runtime/work-log/user-input";
import { MessageId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { QuestionAnswerHistory } from "./QuestionAnswerHistory";
import { requestThreadMessageJump } from "@t3tools/client-runtime/thread-message-jump";
import { WorkLogIconSlot, WorkLogPressable } from "./work-log-layout";

type Props = { row: ThreadFeedActivity; environmentId: EnvironmentId };

/** What a question's row says: the question, then its answer or how it closed, such as dismissed. */
export function forkQuestionLead(
  item: ThreadFeedActivity["projectedItem"]["item"],
  answer: string | undefined,
  answered: boolean,
) {
  if (item.type !== "user_input_request" || !item.questions[0]?.forkRevision) return undefined;
  const { question } = item.questions[0];
  const preview = answer ?? (item.status === "cancelled" ? item.title : undefined);
  return { question, preview, answered, label: [question, preview].filter(Boolean).join(": ") };
}

export function ForkQuestionLead({
  question,
  preview,
  answered,
  expanded,
}: {
  question: string;
  preview: string | null | undefined;
  /** Otherwise the preview says how it closed, such as dismissed. */
  answered: boolean;
  expanded: boolean;
}) {
  return (
    <View className="flex-1 gap-1 py-1">
      <View className="flex-row items-start gap-1.5">
        <WorkLogIconSlot>
          <SymbolView
            name="questionmark.bubble"
            size={15}
            weight="medium"
            tintColorClassName="accent-adaptive-indigo-600-300"
          />
        </WorkLogIconSlot>
        <Text
          className="flex-1 font-t3-medium text-base text-foreground"
          numberOfLines={expanded ? 0 : 1}
        >
          {question}
        </Text>
      </View>
      {!expanded && preview ? (
        <View className="flex-row items-start gap-1.5">
          <WorkLogIconSlot>
            <SymbolView
              name={answered ? "checkmark.circle" : "slash.circle"}
              size={15}
              tintColorClassName={
                answered ? "accent-adaptive-emerald-600-400" : "accent-foreground-muted"
              }
            />
          </WorkLogIconSlot>
          <Text
            className={
              answered ? "flex-1 text-base text-foreground" : "flex-1 text-sm text-foreground-muted"
            }
            numberOfLines={1}
          >
            {preview}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function ForkDecisionLink({ row, environmentId }: Props) {
  const link = row.forkLink;
  if (!link) return null;
  const key = scopedThreadKey(environmentId, row.projectedItem.sourceThreadId);
  return (
    <WorkLogPressable
      accessibilityRole="link"
      onPress={() => requestThreadMessageJump(key, MessageId.make(link.target))}
    >
      <WorkLogIconSlot>
        <SymbolView
          name="arrow.up"
          size={13}
          type="monochrome"
          tintColorClassName="accent-foreground-muted"
        />
      </WorkLogIconSlot>
      <Text numberOfLines={1} className="shrink text-sm text-foreground-muted">
        {link.topic}
      </Text>
    </WorkLogPressable>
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
