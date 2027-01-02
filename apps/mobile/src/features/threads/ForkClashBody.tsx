// fork: inbox. Events in each other's way, on the composer: their days, and the answers under them.
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import { type ReactNode, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { ClashDays, ClashSays, inboxClashKeeps } from "../inbox/InboxClash";
import { ANSWER_CARD_HEAD, daysOverAnswers } from "./forkAnswerCardLayout";

/** How the answers stand under the days. */
export interface AnswersUnderDays {
  readonly maxHeight: number;
  readonly onHeight: (height: number) => void;
  /** Only their names, as there is little room. */
  readonly isBrief: boolean;
  /** In place of the days. The question itself then follows the answers. */
  readonly lead?: ReactNode;
}

const LOADING = 200;

export function ForkClashBody(props: {
  /** The question with its days, which a thread never carries. Undefined until it is read. */
  readonly opened: OrchestrationV2UserInputQuestion | undefined;
  readonly pick: string | undefined;
  readonly nowMs: number;
  /** The keyboard is up for the reply, so the days make room for what is written. */
  readonly isTyping: boolean;
  /** With the keyboard down, and with the card's name. */
  readonly maxHeight: number;
  readonly children: (around: AnswersUnderDays) => ReactNode;
}) {
  const { opened, pick, maxHeight } = props;
  const { fontScale } = useWindowDimensions();
  const [answers, setAnswers] = useState(0);
  const [drawn, setDrawn] = useState(0);
  const clash = opened?.forkClash;
  const room = daysOverAnswers({
    body: maxHeight - ANSWER_CARD_HEAD,
    least: clash ? inboxClashKeeps(clash) : LOADING,
    answers,
    fontScale,
  });
  const isLoading = !opened;
  const days = !props.isTyping && (isLoading || clash !== undefined) ? room.days : null;
  return (
    <View className="shrink">
      {days === null ? null : (
        <View
          // Its words can take another line than it counts with.
          onLayout={({ nativeEvent }) => setDrawn(nativeEvent.layout.height)}
          className={clash ? "border-b border-border" : "items-center justify-center"}
          style={clash ? undefined : { height: LOADING }}
        >
          {clash ? (
            <ClashDays clash={clash} pick={pick} nowMs={props.nowMs} room={days} />
          ) : (
            <AppActivityIndicator colorClassName="accent-icon" />
          )}
        </View>
      )}
      {props.children({
        maxHeight: days === null ? maxHeight : maxHeight - Math.max(days, drawn),
        onHeight: setAnswers,
        isBrief: clash !== undefined && room.isBrief,
        ...(clash && room.days === null
          ? {
              lead: (
                <View className="px-4 pb-1">
                  <ClashSays clash={clash} pick={pick} isSmall />
                </View>
              ),
            }
          : {}),
      })}
    </View>
  );
}
