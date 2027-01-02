import type { ForkDraftDays } from "@t3tools/contracts/forkDraftDays";
import { type ReactNode, useState } from "react";

import { observeResize } from "../../lib/observeResize";
import { InboxDraftDays } from "../inbox/InboxDraftDays";

/** From here the days stand beside the message. Below, they are over it and scroll with the chat. */
const BESIDE = 580;
/** The least height worth drawing days in, and what they take over a message. */
const LEAST = 240;
const OVER = 204;
/** The lines over the days with their names, and each row of what lasts all day. */
const HEAD = 46 + 28;
const ROW = 22;

/** A message on the composer with the days it is about, which are only there to look at. */
export function ForkDraftBesideDays(props: {
  days: ForkDraftDays;
  nowMs: number;
  /** The message. `above` is what stands over it where there is no room beside it. */
  renderDraft: (above: ReactNode) => ReactNode;
}) {
  const { days, nowMs } = props;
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
  const head = HEAD + Math.min(allDay, 4) * ROW;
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
        {props.renderDraft(!isBeside && size && <div className="border-b">{draw(OVER)}</div>)}
      </div>
    </div>
  );
}
