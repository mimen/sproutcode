import {
  forkClashCalendar,
  forkClashDays,
  forkClashSays,
} from "@t3tools/client-runtime/state/fork-clash";
import type { ForkClash } from "@t3tools/contracts/forkClash";
import { useGT } from "gt-react";
import { useState } from "react";

import { useCalendarWords } from "./InboxCalendar";
import { InboxDayCard, roomIn } from "./InboxInvite";
import { HOUR } from "./InboxCalendarWeek";
import { usePageRoom } from "./usePageRoom";

/** Hours that fit: fewer look empty, and with more the answers leave the page. */
const ROOM = { least: 6.5, most: 9 };

/** The same as on the phone. Any lower, and half an hour holds no name. */
const LOWEST_HOUR = 24;

/**
 * The days of events that are in each other's way. The answers stand below, as for any question.
 * Picking one shows here what it would move. Nothing moves until the scheduler takes it from there.
 */
export function InboxClash(props: {
  clash: ForkClash;
  /** The answer that is picked, by its label. */
  pick: string | undefined;
  /** Where an answer stands that was given already. */
  progress?: string | null;
  nowMs: number;
  /**
   * What the composer has for the hours, in pixels. There one line has to do for where something
   * goes. A page takes the height it needs.
   */
  space?: number | undefined;
}) {
  const { clash, pick, progress, nowMs, space } = props;
  const gt = useGT();
  const words = useCalendarWords();
  const { calendar, days, hours, moved } = forkClashCalendar(
    clash,
    pick,
    space ? roomIn(space) : ROOM,
  );
  const [card, setCard] = useState<HTMLElement | null>(null);
  const left = usePageRoom(space === undefined ? card : null);
  const { lines, warning, note } = forkClashSays(clash, pick, words, space !== undefined);
  return (
    <div ref={setCard} className="contents">
      <InboxDayCard
        label={gt`What is in the way`}
        title={forkClashDays(days, words)}
        calendar={calendar}
        days={days}
        hours={hours}
        moved={moved}
        nowMs={nowMs}
        words={words}
        onComposer={space && space / hours.count}
        hourHeight={
          left === null
            ? undefined
            : Math.floor(Math.min(HOUR, Math.max(LOWEST_HOUR, left / hours.count)))
        }
        lead={
          // Above the calendar: the answers can cover what is below it.
          <div role="status" className="flex min-h-11 min-w-0 flex-col text-sm leading-5">
            {lines.map((line) => (
              <span
                key={line}
                dir="auto"
                className="text-base leading-6 font-medium tracking-tight tabular-nums wrap-anywhere"
              >
                {line}
              </span>
            ))}
            {progress ? (
              <span className="wrap-anywhere">{progress}</span>
            ) : warning ? (
              <span dir="auto" className="text-warning-foreground tabular-nums wrap-anywhere">
                {warning}
              </span>
            ) : (
              note && <span className="text-muted-foreground">{note}</span>
            )}
          </div>
        }
      />
    </div>
  );
}
