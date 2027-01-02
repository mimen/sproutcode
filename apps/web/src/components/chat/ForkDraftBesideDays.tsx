import { isForkCalendarOld } from "@t3tools/client-runtime/state/fork-calendar";
import type { ForkDraftDays } from "@t3tools/contracts/forkDraftDays";
import { CalendarIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { observeResize } from "../../lib/observeResize";
import { InboxDraftDays, useDraftDaysLine } from "../inbox/InboxDraftDays";

/** From here the days stand beside the message. Below, they are a line over it, which opens them. */
const BESIDE = 580;
/** The least height worth drawing days in, and what they take over a message. */
const LEAST = 240;
const OVER = 204;
/** The lines over the days with their names, and each row of what lasts all day. */
const HEAD = 46 + 28;
const ROW = 22;
/** "As of Tuesday 4 PM" can take a line of its own. */
const READ = 14;

/** A message on the composer with the days it is about, which are only there to look at. */
export function ForkDraftBesideDays(props: {
  days: ForkDraftDays;
  /** The message. `above` stands over it where there is no room beside it, and little for the chat. */
  renderDraft: (above: ReactNode, isNarrow: boolean) => ReactNode;
}) {
  const { days } = props;
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const measure = (element: HTMLDivElement | null) => {
    if (!element) return;
    const read = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setSize((now) => (now?.width === width && now.height === height ? now : { width, height }));
    };
    read();
    return observeResize(element, read);
  };
  const events = days.clash?.clash.events ?? days.times?.calendar.events ?? [];
  const allDay = events.filter(({ start }) => start.length === 10).length;
  const calendar = days.clash?.clash ?? days.times?.calendar;
  const isOld = calendar !== undefined && isForkCalendarOld(calendar, nowMs);
  const head = HEAD + Math.min(allDay, 4) * ROW + (isOld ? READ : 0);
  const isBeside = size !== null && size.width >= BESIDE;
  const draw = (height: number) => (
    <InboxDraftDays days={days} nowMs={nowMs} space={Math.max(60, height - head)} />
  );
  return (
    <div ref={measure} className="flex" style={isBeside ? { minHeight: LEAST } : undefined}>
      {isBeside && (
        // As tall as the message makes the card, and never what makes it taller.
        <div className="relative w-[46%] shrink-0 overflow-hidden border-e">
          <div className="absolute inset-0">{draw(size.height)}</div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col justify-end">
        {/* Drawn once it is known which, since a conversation keeps how it was opened. */}
        {size &&
          props.renderDraft(
            !isBeside && <FoldedDays days={days}>{draw(OVER)}</FoldedDays>,
            !isBeside,
          )}
      </div>
    </div>
  );
}

/** The days as one line, which opens to them. With both open a narrow chat would be all composer. */
function FoldedDays({ days, children }: { days: ForkDraftDays; children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const Chevron = isOpen ? ChevronUpIcon : ChevronDownIcon;
  return (
    <div className="border-b">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
        className="flex min-h-9 w-full cursor-pointer items-center gap-2 px-4 py-1.5 text-start text-sm outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <CalendarIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span dir="auto" className="min-w-0 flex-1 font-medium tabular-nums wrap-anywhere">
          {useDraftDaysLine(days)}
        </span>
        <Chevron aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      {isOpen && children}
    </div>
  );
}
