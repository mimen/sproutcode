// fork: inbox. A message to send on its own page, under the days it is about.
import type { ForkDraftDays } from "@t3tools/contracts/forkDraftDays";
import { type ReactNode, use, useEffect, useState } from "react";
import { View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";

import { ForkDraftDaysLine } from "../threads/ForkDraftDaysLine";
import { InboxDraftDays } from "./InboxDraftDays";
import { InboxRoom } from "./InboxPageFrame";

/** Enough to see what is around the times. */
const DAYS_ROOM = 300;
/** Text and the reply box get their last height within this. */
const SETTLE_MS = 100;

/**
 * The days are open where the message and its Send still fit under them, above the reply box. Where
 * they do not, the days are the one line they are in the thread, and stay it until they are tapped.
 */
export function InboxMessageDays(props: {
  readonly days: ForkDraftDays | undefined;
  readonly nowMs: number;
  readonly children: ReactNode;
}) {
  const room = use(InboxRoom);
  const isTyping = useKeyboardState((state) => state.isVisible);
  const [bottom, setBottom] = useState<number | null>(null);
  const [fits, setFits] = useState<boolean | null>(null);
  const [isOpen, setOpen] = useState(false);
  const found = room === null || bottom === null ? null : bottom <= room;
  // The conversation over the message can arrive later. Nothing folds while someone writes.
  const next = fits === false || (fits === true && isTyping) ? fits : found;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- native layout arrives in several steps, and only the last one counts
  useEffect(() => {
    if (next === null || next === fits) return;
    const timer = setTimeout(() => setFits(next), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [next, fits]);
  return (
    <View
      className="gap-3.5"
      // Laid out and not shown until it is known which it is, so that nothing folds in sight.
      style={props.days && fits === null ? { opacity: 0 } : undefined}
      onLayout={({ nativeEvent: { layout } }) => setBottom(Math.round(layout.y + layout.height))}
    >
      {!props.days ? null : fits === false ? (
        <ForkDraftDaysLine
          isCard
          days={props.days}
          nowMs={props.nowMs}
          room={DAYS_ROOM}
          isOpen={isOpen}
          onOpen={setOpen}
        />
      ) : (
        <InboxDraftDays isCard days={props.days} nowMs={props.nowMs} room={DAYS_ROOM} />
      )}
      {props.children}
    </View>
  );
}
