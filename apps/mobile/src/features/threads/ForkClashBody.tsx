// fork: inbox. Events in each other's way, on the composer: their days, and the answers under them.
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import { type ReactNode, useState } from "react";
import { View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { ClashDays, inboxClashKeeps } from "../inbox/InboxClash";
import { ANSWER_CARD_HEAD } from "./forkAnswerCardLayout";

/** The days take what the answers leave. When both do not fit, the days are at their lowest and the answers scroll. */
export function ForkClashBody(props: {
  /** The question with its days, which a thread never carries. Undefined until it is read. */
  readonly opened: OrchestrationV2UserInputQuestion | undefined;
  readonly pick: string | undefined;
  readonly nowMs: number;
  /** The keyboard is up for the reply, so the days make room for what is written. */
  readonly isTyping: boolean;
  /** With the keyboard down, and with the card's name. */
  readonly maxHeight: number;
  readonly children: (maxHeight: number, onHeight: (height: number) => void) => ReactNode;
}) {
  const { opened, maxHeight } = props;
  const [answers, setAnswers] = useState(0);
  const clash = opened?.forkClash;
  const room = clash
    ? Math.max(inboxClashKeeps(clash), maxHeight - ANSWER_CARD_HEAD - answers)
    : LOADING;
  const hasDays = !props.isTyping && (!opened || clash !== undefined);
  return (
    <View className="shrink">
      {!hasDays ? null : clash ? (
        <View className="border-b border-border">
          <ClashDays clash={clash} pick={props.pick} nowMs={props.nowMs} room={room} />
        </View>
      ) : (
        <View className="items-center justify-center" style={{ height: LOADING }}>
          <AppActivityIndicator colorClassName="accent-icon" />
        </View>
      )}
      {props.children(hasDays ? maxHeight - room : maxHeight, setAnswers)}
    </View>
  );
}

const LOADING = 200;
