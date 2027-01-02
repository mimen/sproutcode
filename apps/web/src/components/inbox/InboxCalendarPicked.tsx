import type { ForkPlacedOffer } from "@t3tools/client-runtime/state/fork-calendar";
import {
  type ForkCalendarWords,
  forkShortRange,
  forkWindowLabel,
} from "@t3tools/client-runtime/state/fork-calendar-text";

/** A time the user picked before, only to look at: one block, since nobody chooses a start here. */
export function InboxCalendarPicked(props: {
  placed: ForkPlacedOffer;
  hour: number;
  words: ForkCalendarWords;
}) {
  const { hour, words } = props;
  const { window, from, to, lane, lanes } = props.placed;
  return (
    <div
      data-inbox-time
      role="img"
      aria-label={forkWindowLabel(window, words)}
      className="absolute z-10 overflow-hidden rounded-md border border-primary bg-card text-2xs leading-4 font-medium tracking-tighter whitespace-nowrap text-primary tabular-nums dark:border-info-foreground dark:text-foreground"
      style={{
        top: (from / 60) * hour,
        height: ((to - from) / 60) * hour,
        insetInlineStart: `${(lane / lanes) * 100}%`,
        width: `calc(${100 / lanes}% - ${lane === lanes - 1 ? 8 : 2}px)`,
      }}
    >
      {/* Over the card's own color, or the lines of the hours would show through. */}
      <span className="absolute inset-0 bg-primary/15 px-1 dark:bg-info-foreground/30">
        {forkShortRange(window, words)}
      </span>
    </div>
  );
}
