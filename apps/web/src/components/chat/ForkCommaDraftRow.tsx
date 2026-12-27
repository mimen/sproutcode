// fork: comma-drafts. A draft in its thread. Elsewhere, as in a parent's timeline, it is only its words.
import { use } from "react";

import { CommaDraftCard } from "./CommaDraftCard";
import { TimelineRowCtx, type TimelineRow } from "./timelineRowContext";
import type { CommaDraftItem } from "./useCommaDraft";

type EventRow = Extract<TimelineRow, { kind: "event" }>;

export function ForkCommaDraftRow({ row, item }: { row: EventRow; item: CommaDraftItem }) {
  const ctx = use(TimelineRowCtx);
  if (
    row.projectedItem.visibility !== "local" ||
    row.projectedItem.sourceThreadId !== item.threadId ||
    ctx.threadRef?.threadId !== item.threadId ||
    ctx.threadRef.environmentId !== ctx.activeThreadEnvironmentId
  ) {
    return (
      <p className="text-sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">
        {item.recipientName} · {item.text}
      </p>
    );
  }
  // The row clips at its edges, so the card's border and shadow need room inside it.
  return (
    <div className="pt-px pr-px pb-6 pl-4">
      <CommaDraftCard environmentId={ctx.activeThreadEnvironmentId} item={item} />
    </div>
  );
}
