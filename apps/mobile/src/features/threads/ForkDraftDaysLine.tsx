// fork: comma-drafts. The days a message is about, over its conversation: one line, which opens to them.
import { forkDraftDaysLine } from "@t3tools/client-runtime/state/fork-draft-days";
import type { ForkDraftDays } from "@t3tools/contracts/forkDraftDays";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useCalendarWords } from "../inbox/InboxCalendar";
import { InboxDraftDays } from "../inbox/InboxDraftDays";
import { QUESTION_CARD } from "./forkQuestionPlaces";

export function ForkDraftDaysLine(props: {
  readonly days: ForkDraftDays;
  readonly nowMs: number;
  /** What the open days have. Null where they stay one line. */
  readonly room: number | null;
  readonly isOpen: boolean;
  readonly onOpen: (isOpen: boolean) => void;
  /** On its Inbox page, where nothing is around it. */
  readonly isCard?: boolean;
}) {
  const { days, room } = props;
  const isOpen = props.isOpen && room !== null;
  const line = forkDraftDaysLine(days, useCalendarWords());
  return (
    <View className={props.isCard ? QUESTION_CARD : "border-y border-border"}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={line}
        accessibilityState={{ expanded: isOpen, disabled: room === null }}
        disabled={room === null}
        className="min-h-[44px] flex-row items-center gap-2 px-4 py-1.5 active:opacity-60"
        onPress={() => props.onOpen(!isOpen)}
      >
        <SymbolView name="calendar" size={16} tintColorClassName="accent-foreground-muted" />
        <AppText
          textRole="footnote"
          numberOfLines={2}
          className="min-w-0 flex-1 font-t3-medium tabular-nums"
        >
          {line}
        </AppText>
        {room === null ? null : (
          <SymbolView
            name={isOpen ? "chevron.up" : "chevron.down"}
            size={12}
            weight="semibold"
            tintColorClassName="accent-foreground-muted"
          />
        )}
      </Pressable>
      {isOpen ? <InboxDraftDays days={days} nowMs={props.nowMs} room={room} /> : null}
    </View>
  );
}
