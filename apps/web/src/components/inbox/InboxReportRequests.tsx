import type { ForkInboxBriefingRequest } from "@t3tools/client-runtime/state/fork-inbox-requests";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxClosing,
  type ForkInboxQuestionItem,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { useGT, useMessages } from "gt-react";
import { AlarmClockIcon, InboxIcon, Undo2Icon } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useRef } from "react";

import type { useInboxBots } from "../../state/forkInbox";
import { BackgroundThreadContext } from "../chat/backgroundThread";
import { ForkCardChromeContext } from "../chat/ForkDecisionPrompt";
import { isAnsweredOnCard } from "@t3tools/contracts/forkInbox";
import { QuestionBody } from "../chat/ForkQuestionBody";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { ForkPullRequestCard } from "./ForkPullRequestCard";
import { useCalendarWords } from "./InboxCalendar";
import { ClosedCard, InboxItemFacts, InboxProse, ItemError, ShowInChat } from "./InboxItem";
import { InboxQuestionReply } from "./InboxQuestionReply";
import { ShipAction } from "./ItemAction";
import { inboxSession } from "./inboxSession";
import { InboxMedia } from "./InboxMedia";
import { InboxTalk, useInboxExchange } from "./InboxTalk";
import type { InboxActions } from "./useInboxActions";
import { useInboxQuestion } from "./useInboxQuestion";
import { useInboxSeen } from "./useInboxSeen";

type OpenRequest = Extract<ForkInboxBriefingRequest, { state: "open" }>;
type ClosedRequest = Extract<ForkInboxBriefingRequest, { state: "closed" }>;
const stay = () => undefined;

/** A week only fits on a page of its own. */
const hasOwnPage = (question: ForkInboxQuestionItem["questions"][number]) =>
  question.forkCalendar !== undefined ||
  question.forkClash !== undefined ||
  question.forkFacts?.accepts !== undefined;

/** Its question and options go on the report's reply box. */
export const goesOnReplyBox = (question: ForkInboxQuestionItem["questions"][number]) =>
  !hasOwnPage(question) && !isAnsweredOnCard(question);

/** How many of a report's questions are open, on its row. */
export function InboxOpenRequests({ count }: { count: number }) {
  const gt = useGT();
  return (
    <Badge size="sm" variant="input" aria-label={gt`Open requests: ${{ count }}`}>
      <InboxIcon />
      <span className="tabular-nums">{count}</span>
    </Badge>
  );
}

/** The questions a report leads to, under its page. */
export function InboxReportRequests({
  ref,
  ...props
}: {
  ref: Ref<HTMLElement>;
  requests: readonly ForkInboxBriefingRequest[];
  bots: ReturnType<typeof useInboxBots>;
  bot: string;
  nowMs: number;
  actions: InboxActions;
  /** The question the reply box is pointed at. */
  replyTo: string | null;
  onReply: (id: string) => void;
  /** Opens a question on its own page. */
  onOpen: (entry: ForkInboxEntry) => void;
}) {
  const gt = useGT();
  const { requests } = props;
  if (requests.length === 0) return null;
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label={gt`Requests`}
      className="flex scroll-mt-5 flex-col gap-4 pt-4 outline-none"
    >
      <h3 className="text-lg/6.5 font-semibold">{gt`Requests`}</h3>
      <div className="flex flex-col gap-7">
        {requests.map((request) =>
          request.state === "open" ? (
            <OpenCard
              key={request.id}
              request={request}
              nowMs={props.nowMs}
              bots={props.bots}
              actions={props.actions}
              onOpen={() => props.onOpen(request.entry)}
              attached={request.id === props.replyTo}
              onReply={() => props.onReply(request.id)}
            />
          ) : request.state === "closed" ? (
            <ClosedRequestCard
              key={request.id}
              request={request}
              bots={props.bots}
              bot={props.bot}
              actions={props.actions}
              nowMs={props.nowMs}
            />
          ) : request.state === "failed" ? (
            <p key={request.id} role="status" className="text-sm text-muted-foreground">
              {gt`Could not load this request.`}
            </p>
          ) : (
            <Skeleton key={request.id} className="h-40 w-full" />
          ),
        )}
      </div>
    </section>
  );
}

function Request({
  ref,
  ...props
}: {
  ref?: Ref<HTMLElement>;
  title: string;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article ref={ref} aria-label={props.title} className="flex scroll-my-5 flex-col gap-3">
      <div className="flex min-h-6 flex-wrap items-center gap-x-5 gap-y-1">
        <h4 dir="auto" className="min-w-0 text-base/5.5 font-semibold wrap-anywhere">
          {props.title}
        </h4>
        {props.end}
      </div>
      {props.children}
    </article>
  );
}

function OpenCard(props: {
  request: OpenRequest;
  nowMs: number;
  bots: ReturnType<typeof useInboxBots>;
  actions: InboxActions;
  onOpen: () => void;
  attached: boolean;
  onReply: () => void;
}) {
  const { entry, item, detail, current } = props.request;
  const { attached } = props;
  const gt = useGT();
  const m = useMessages();
  const question = useInboxQuestion({
    entry,
    item,
    detail,
    actions: props.actions,
    onClosed: stay,
  });
  const card = useRef<HTMLElement>(null);
  const { single } = question;
  useInboxSeen(entry, props.actions);
  const unsent = question.exchange.unsent.at(-1)?.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- words that did not go out are drawn under the card, which can be past the end of the page
  useEffect(() => {
    if (unsent) card.current?.scrollIntoView({ block: "nearest" });
  }, [unsent]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the reply box grows by the question it now holds, over the end of what was on screen
  useEffect(() => {
    if (attached) card.current?.scrollIntoView({ block: "nearest" });
  }, [attached]);
  if (!single) return null;
  const disabled = !question.answerable || !current;
  return (
    <Request
      ref={card}
      title={entry.title}
      end={
        <>
          <InboxItemFacts due={single.forkReportDue} facts={question.facts} nowMs={props.nowMs} />
          {entry.snoozedUntil && (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <AlarmClockIcon aria-hidden className="size-3 shrink-0" />
              {gt`Snoozed ${{
                time: snoozeWakeLabel(
                  entry.snoozedUntil,
                  { now: new Date(props.nowMs).toISOString() },
                  m,
                ),
              }}`}
            </span>
          )}
        </>
      }
    >
      <ItemError entry={entry} />
      {hasOwnPage(single) ? (
        <div className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-sm shadow-xs">
          <span dir="auto" className="min-w-0 flex-1 wrap-anywhere">
            {single.question}
          </span>
          <Button size="sm" onClick={props.onOpen}>
            {gt`Pick the times`}
          </Button>
        </div>
      ) : goesOnReplyBox(single) ? (
        <>
          {single.forkContext && (
            <InboxProse text={single.forkContext} threadRef={question.threadRef} />
          )}
          <InboxMedia
            key={single.id}
            media={single.forkFacts?.media}
            environmentId={entry.environmentId}
            threadRef={question.threadRef}
          />
          <ForkPullRequestCard
            threadRef={question.threadRef}
            item={item}
            action={
              question.ships.length > 0 && (
                <ShipAction
                  ships={question.ships}
                  lead={question.lead}
                  disabled={disabled}
                  onShip={question.ship}
                />
              )
            }
          />
          <div className="flex min-h-7 flex-wrap items-center justify-end gap-x-2 gap-y-1 text-sm">
            {!attached && !question.isNamed && (
              <span dir="auto" className="me-auto min-w-0 font-medium wrap-anywhere">
                {single.question}
              </span>
            )}
            {!attached && question.canSubmit && (
              <span className="text-xs text-muted-foreground">{gt`Not sent`}</span>
            )}
            <ShowInChat entry={entry} itemId={item.id} />
            {!attached && (
              <Button
                size="xs"
                variant="outline"
                disabled={!question.canOperate || !current}
                onClick={props.onReply}
              >
                {gt({ context: "verb, puts the question on the reply box" })`Answer`}
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-xs">
          {/* Several cards share the page, so the number keys belong to none of them. */}
          <BackgroundThreadContext value>
            <ForkCardChromeContext value={false}>
              <QuestionBody
                attached={attached}
                request={question.request}
                disabled={disabled}
                context={single.forkContext}
                footer={<ShowInChat entry={entry} itemId={item.id} />}
                questions={{
                  threadRef: question.threadRef,
                  cwd: question.cwd,
                  supportsAttachments: question.supportsAttachments,
                  sending: new Set(),
                  conflict: null,
                  onSelect: () => false,
                  onDismiss: stay,
                  onReply: props.onReply,
                  onAnswer: (_, task) => task && question.finish(task.done),
                }}
              />
            </ForkCardChromeContext>
          </BackgroundThreadContext>
        </div>
      )}
      <InboxTalk
        entry={entry}
        exchange={question.exchange}
        run={question.run}
        bots={props.bots}
        onEdit={(words) => {
          question.type(single, words);
          props.onReply();
        }}
      />
    </Request>
  );
}

function ClosedRequestCard(props: {
  request: ClosedRequest;
  bots: ReturnType<typeof useInboxBots>;
  bot: string;
  nowMs: number;
  actions: InboxActions;
}) {
  const { request, bot } = props;
  const { entry, item, undo } = request;
  const question = item.questions[0];
  const gt = useGT();
  const m = useMessages();
  const exchange = useInboxExchange(entry, item);
  const { chosen, typed, ending, ended } = forkInboxClosing(item, {
    bot,
    fromHistory: false,
    m,
    clock: useCalendarWords(),
  });
  return (
    <Request
      title={entry.title}
      end={
        <>
          {item.forkExpired ? (
            <InboxItemFacts
              due={question?.forkReportDue}
              facts={question?.forkFacts}
              nowMs={props.nowMs}
              expired
            />
          ) : (
            (item.status !== "completed" || ended) &&
            ending && <span className="text-sm text-muted-foreground">{ending.text}</span>
          )}
          {undo && (
            <Button
              size="xs"
              variant="outline"
              className="ms-auto"
              onClick={() => inboxSession.undoLatest()}
            >
              <Undo2Icon />
              {gt`Undo`}
            </Button>
          )}
        </>
      }
    >
      <ClosedCard entry={entry} item={item} chosen={chosen} typed={typed} actions={props.actions} />
      <InboxTalk
        entry={entry}
        exchange={exchange}
        run={undefined}
        bots={props.bots}
        onEdit={() => undefined}
      />
    </Request>
  );
}

/** The report's reply box while it is pointed at one of its questions: it answers that one. */
export function InboxRequestReply(props: {
  request: OpenRequest;
  bot: string;
  actions: InboxActions;
  onShow: () => void;
  /** It was answered or written about. */
  onClosed: () => void;
  /** Points the box back at the report. */
  onClear: () => void;
}) {
  const { entry, item, detail, current } = props.request;
  const question = useInboxQuestion({
    entry,
    item,
    detail,
    actions: props.actions,
    onClosed: props.onClosed,
  });
  return (
    <InboxQuestionReply
      entry={entry}
      question={question}
      bot={props.bot}
      disabled={!current}
      pointed={{ onShow: props.onShow, onClear: props.onClear }}
    />
  );
}
