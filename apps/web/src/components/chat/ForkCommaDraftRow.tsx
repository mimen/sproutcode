// fork: comma-drafts. A draft in its thread. Elsewhere, as in a parent's timeline, it is only its words.
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react";
import { AlarmClockOffIcon, ChevronRightIcon } from "lucide-react";
import { use } from "react";

import { cn } from "../../lib/utils";
import { useInboxActions } from "../inbox/useInboxActions";
import { snoozeWakeLabel } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import { DRAFT_LINE } from "./CommaClosedDraft";
import { CommaDraftCard } from "./CommaDraftCard";
import { CommaDraftRecipient } from "./CommaDraftRecipient";
import { useForkInputColor } from "./forkInputColor";
import { snoozedDraftUntil } from "./ForkInboxSnooze.logic";
import { UnsentReply } from "./ForkRequestRow";
import { ForkShownFrom } from "./ForkShownFrom";
import { TimelineRowCtx, type TimelineRow } from "./timelineRowContext";
import type { CommaDraftItem } from "./useCommaDraft";
import { type ForkQuestions, ForkQuestionsContext } from "./useForkQuestions";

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
  // The row clips at its edges, so the line's border needs room inside it.
  return (
    <div className="p-px">
      {isShown && (
        <div className="pb-2">
          <ForkShownFrom
            threadRef={{ environmentId: ctx.activeThreadEnvironmentId, threadId: item.threadId }}
          />
        </div>
      )}
      {item.draftStatus === "open" && item.forkSettledAs === undefined ? (
        <OpenDraft item={item} questions={questions} />
      ) : (
        <CommaDraftCard
          environmentId={ctx.activeThreadEnvironmentId}
          item={item}
          answeredIn={isShown ? ctx.threadRef.threadId : undefined}
          onActed={isShown ? () => questions.answers.reread(requestId) : undefined}
        />
      )}
      {!questions?.inline.some((request) => request.requestId === requestId) && (
        <UnsentReply item={{ requestId }} questions={questions} />
      )}
      {shownAs !== null && shownAs !== requestId && (
        <UnsentReply item={{ requestId: shownAs }} questions={questions} />
      )}
    </div>
  );
}

/** One line where the agent wrote it. The message itself is on the composer. */
function OpenDraft(props: { item: CommaDraftItem; questions: ForkQuestions | null }) {
  const { item, questions } = props;
  const gt = useGT();
  const m = useMessages();
  const tone = useForkInputColor();
  const actions = useInboxActions();
  const request = questions?.inline.find((one) => String(one.requestId) === item.id);
  const entry = request && questions?.answers.entryOf(request);
  const wakes = questions && snoozedDraftUntil(item, Date.parse(questions.now));
  const done = request && questions?.answers.doneAs(request);
  const isWithAgent = request !== undefined && questions?.answers.isWithAgent(request) === true;
  const isOnComposer = questions?.current?.key === item.id && !questions.isShelved;
  const isFailed = item.draftDelivery?.state === "failed";
  const status =
    done === "dismiss"
      ? gt`Discarded`
      : done
        ? gt`Sending…`
        : isWithAgent
          ? gt`With the agent`
          : wakes
            ? snoozeWakeLabel(wakes, { now: questions.now }, m)
            : isFailed
              ? gt`Not sent`
              : gt`Not sent yet`;
  const canOpen = request !== undefined && !done && !isWithAgent && !wakes;
  const line = (
    <>
      <CommaDraftRecipient item={item}>
        <span dir="auto" className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          {item.subject || item.text}
        </span>
      </CommaDraftRecipient>
      <span
        className={cn(
          "flex shrink-0 items-center gap-1 ps-1 text-sm tabular-nums",
          isFailed && canOpen
            ? "text-destructive-foreground"
            : isOnComposer
              ? tone
              : "text-muted-foreground",
        )}
      >
        {status}
        {canOpen && <ChevronRightIcon aria-hidden className="size-3.5 rtl:rotate-180" />}
      </span>
    </>
  );
  const className = "flex min-h-11 w-full min-w-0 items-center gap-2 py-2 ps-2.5 pe-3 text-start";
  return (
    <section
      data-v2-item-type={item.type}
      data-active={isOnComposer || undefined}
      className={cn("@container/draft flex items-center", DRAFT_LINE)}
    >
      {canOpen ? (
        <button
          type="button"
          onClick={() => questions?.onReply(request)}
          className={cn(
            className,
            "cursor-pointer rounded-xl outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          )}
        >
          {line}
        </button>
      ) : (
        <div className={className}>{line}</div>
      )}
      {wakes && entry && !done && (
        <Button
          size="sm"
          variant="ghost-muted"
          className="me-2"
          onClick={() => void actions.snooze(entry, item, null)}
        >
          <AlarmClockOffIcon aria-hidden />
          {gt({ context: "verb, end a snooze now" })`Wake`}
        </Button>
      )}
    </section>
  );
}
