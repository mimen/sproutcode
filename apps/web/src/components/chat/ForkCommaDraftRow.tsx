// fork: comma-drafts. A draft in its thread. Elsewhere, as in a parent's timeline, it is only its words.
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { use } from "react";

import { CommaDraftCard } from "./CommaDraftCard";
import { UnsentReply } from "./ForkRequestRow";
import { ForkShownFrom } from "./ForkShownFrom";
import { TimelineRowCtx, type TimelineRow } from "./timelineRowContext";
import type { CommaDraftItem } from "./useCommaDraft";
import { ForkQuestionsContext } from "./useForkQuestions";

type EventRow = Extract<TimelineRow, { kind: "event" }>;

export function ForkCommaDraftRow({ row, item }: { row: EventRow; item: CommaDraftItem }) {
  const ctx = use(TimelineRowCtx);
  const requestId = RuntimeRequestId.make(item.id);
  const questions = use(ForkQuestionsContext);
  // One of another thread, which this one shows. Everything done to it names its own thread.
  const isShown = questions?.answers.isShown(requestId) === true;
  // Words typed about the text it had when it was shown.
  const shownAs = questions?.answers.shownAs(requestId) ?? null;
  if (
    row.projectedItem.visibility !== "local" ||
    row.projectedItem.sourceThreadId !== item.threadId ||
    (ctx.threadRef?.threadId !== item.threadId && !isShown) ||
    ctx.threadRef?.environmentId !== ctx.activeThreadEnvironmentId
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
      {isShown && (
        <div className="pb-2">
          <ForkShownFrom
            threadRef={{ environmentId: ctx.activeThreadEnvironmentId, threadId: item.threadId }}
          />
        </div>
      )}
      <CommaDraftCard
        environmentId={ctx.activeThreadEnvironmentId}
        item={item}
        answeredIn={isShown ? ctx.threadRef.threadId : undefined}
        onActed={isShown ? () => questions.answers.reread(requestId) : undefined}
      />
      {isShown && !questions.inline.some((request) => request.requestId === requestId) && (
        <UnsentReply item={{ requestId }} questions={questions} />
      )}
      {shownAs !== null && shownAs !== requestId && (
        <UnsentReply item={{ requestId: shownAs }} questions={questions} />
      )}
    </div>
  );
}
