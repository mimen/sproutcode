import { forkAccepts, forkInviteProgress } from "@t3tools/client-runtime/state/fork-invite";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { type ForkItemLead, forkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { forkWindowLabel } from "@t3tools/client-runtime/state/fork-calendar-text";
import type { ForkCalendar } from "@t3tools/contracts/forkCalendar";
import { useGT, useMessages } from "gt-react";
import { type ReactNode, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import type { PendingUserInput } from "../../session-logic";
import { useForkTimes } from "../../state/forkTimes";
import { InboxCalendar, OfferTimes, useCalendarWords } from "../inbox/InboxCalendar";
import { InboxClash } from "../inbox/InboxClash";
import { InviteAccept, InviteDay, InviteFacts } from "../inbox/InboxInvite";
import { Spinner } from "../ui/spinner";
import { ComposerBanner } from "./ComposerBanner";
import { useForkCardHeight } from "./forkCardRoom";
import type { ForkQuestions } from "./useForkQuestions";

type Questions = Omit<ForkQuestions, "onDismiss">;

/** From here the day stands beside what it is about. Below, it stays on top while that scrolls. */
const BESIDE = 580;
/** From here the answers have room for a line under each. */
const WIDE = 660;
/** Under this the answers of an invite go without their small lines, which say what the label does. */
const TALL = 320;
/** The least height worth drawing days in. */
const LEAST = 220;
/** What the answers keep for themselves where the days are over them. */
const UNDER = { pinned: 118, scrolled: 136 };

/**
 * A request about the user's days, on the composer: the day on one side, what it is about and what
 * can be said on the other. A thread never carries someone's days, so they are read like the Inbox
 * reads them, once the request is open.
 */
export function ForkCalendarAnswer(props: {
  questions: Questions;
  request: PendingUserInput;
  entry: ForkInboxEntry;
  isPicked: boolean;
  picked: string | undefined;
  holdsUnsent: boolean;
  /** What it is about, and the answers. */
  about: ReactNode;
  /** With an action of its own, its other answers can be headed as such. */
  renderAnswers: (
    question: PendingUserInput["questions"][number],
    over: { readonly hasAction: boolean; readonly isHeaded: boolean },
  ) => ReactNode;
}) {
  const { questions, request, entry } = props;
  const item = questions.answers.openedOf(request);
  const [content, setContent] = useState<HTMLElement | null>(null);
  const height = Math.max(LEAST, useForkCardHeight(content) ?? LEAST);
  return (
    <div
      ref={setContent}
      data-fork-card-scroll
      className="@container/days flex min-w-0 flex-col overflow-hidden"
      style={{ height }}
    >
      {item ? (
        <Opened {...props} key={item.questions[0]!.id} item={item} entry={entry} height={height} />
      ) : (
        <Spinner className="m-auto" />
      )}
    </div>
  );
}

function Opened({
  questions,
  request,
  entry,
  item,
  height,
  picked,
  ...props
}: Parameters<typeof ForkCalendarAnswer>[0] & {
  item: ForkInboxQuestionItem;
  height: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const raw = item.questions[0]!;
  const question = { ...raw, multiSelect: raw.multiSelect ?? false };
  const accepts = forkAccepts(question);
  const { forkInvite: invite, forkClash: clash, forkCalendar: calendar } = question;
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  const lead = forkItemLead(props);
  const disabled =
    !questions.canOperate ||
    questions.conflict !== null ||
    request.responseCapability === "not_resumable";
  /** The hours get what the date, the names of the days and what lasts all day leave. */
  const spaceIn = (room: number) => {
    const events = invite ? [...invite.others, invite.event] : (clash?.events ?? []);
    const names = clash || invite?.from !== invite?.to ? 28 : 0;
    const allDay = events.filter(({ start }) => start.length === 10).length;
    return Math.max(50, room - (clash ? 46 : 34) - names - Math.min(allDay, 4) * 22);
  };
  return (
    <Halves
      height={height}
      renderDays={(room) =>
        calendar ? (
          <Times calendar={calendar} entry={entry} item={item} nowMs={nowMs} disabled={disabled} />
        ) : invite ? (
          <InviteDay invite={invite} nowMs={nowMs} space={spaceIn(room)} />
        ) : (
          clash && <InboxClash clash={clash} pick={picked} nowMs={nowMs} space={spaceIn(room)} />
        )
      }
      about={
        <>
          {invite && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 pb-1.5 text-xs text-muted-foreground">
              <InviteFacts invite={invite} isTimed={false} />
            </div>
          )}
          {props.about}
        </>
      }
      foot={invite ? 77 : calendar ? 49 : 0}
      // The answers of an invite are as much in sight as its buttons.
      isPinned={accepts.length > 0 && question.options.length <= 4}
      rows={question.options.length > 3 ? 2 : 1}
      renderAnswers={(isShort, isHeaded) =>
        calendar ? (
          <Picked entry={entry} item={item} />
        ) : (
          props.renderAnswers(
            isShort && accepts.length > 0
              ? {
                  ...question,
                  options: question.options.map(({ label }) => ({ label, description: "" })),
                }
              : question,
            { hasAction: accepts.length > 0, isHeaded },
          )
        )
      }
      action={
        calendar ? (
          <Offer
            calendar={calendar}
            entry={entry}
            item={item}
            disabled={disabled}
            lead={lead}
            onWrite={(windows, labels) => questions.offerTimes(request, windows, labels)}
          />
        ) : invite && accepts.length > 0 ? (
          <InviteAccept
            invite={invite}
            nowMs={nowMs}
            disabled={disabled}
            lead={lead}
            progress={forkInviteProgress(
              { talk: item.forkTalk, accepts, bot: gt`The scheduler`, revision: raw.forkRevision },
              m,
            )}
            isWaiting={false}
            accepts={accepts}
            onAccept={(label) => questions.accept(request, label)}
          />
        ) : null
      }
    />
  );
}

/** The days beside everything else, or over it where the chat is narrow. */
function Halves(props: {
  height: number;
  renderDays: (room: number) => ReactNode;
  about: ReactNode;
  renderAnswers: (isShort: boolean, isHeaded: boolean) => ReactNode;
  /** The answers stay, and only what it is about scrolls. */
  isPinned: boolean;
  /** How many rows they take under the days. */
  rows: number;
  action: ReactNode;
  /** How tall the action is under the days. */
  foot: number;
}) {
  const [width, setWidth] = useState<number | null>(null);
  const measure = (element: HTMLDivElement | null) => {
    if (!element) return;
    setWidth(element.clientWidth);
    return observeResize(element, () => setWidth(element.clientWidth));
  };
  const isBeside = width !== null && width >= BESIDE;
  // Under the days, the answers and the buttons stay in sight.
  const least = props.isPinned ? 90 : 150;
  const under = props.isPinned || props.foot > 0 ? UNDER.pinned : UNDER.scrolled;
  const room = isBeside
    ? props.height
    : Math.max(
        least,
        props.height - under - props.foot - (props.isPinned ? props.rows - 1 : 0) * 36,
      );
  const isNarrow = isBeside && width < WIDE;
  const isShort = !isBeside || isNarrow || props.height < TALL;
  const answers = props.renderAnswers(isShort, isBeside && props.height >= TALL);
  return (
    <div ref={measure} className={cn("flex min-h-0 flex-1", !isBeside && "flex-col")}>
      {width !== null && (
        <>
          <div
            className={cn(
              "flex min-w-0 flex-col overflow-hidden",
              isBeside ? "min-h-0 flex-1 border-e" : "shrink-0 border-b",
            )}
            style={{ height: room }}
          >
            {props.renderDays(room)}
          </div>
          <div
            className={cn(
              "flex min-h-0 min-w-0 flex-col",
              isBeside ? cn("shrink-0", isNarrow ? "w-72" : "w-80") : "flex-1",
            )}
          >
            <ComposerBanner.Scroll
              className={cn(
                "max-h-none min-h-0 flex-1 overscroll-contain text-sm",
                // So low that the usual edge would fade a whole answer.
                !isBeside && "*:[--fade-size:0.5rem]",
              )}
            >
              <div className="px-4 pt-1.5">
                {props.about}
                {!props.isPinned && answers}
              </div>
            </ComposerBanner.Scroll>
            {props.isPinned && (
              <div
                className={cn(
                  "shrink-0 px-4 pb-1.5 text-sm",
                  !isBeside && "[&_[role=group]]:grid",
                  !isBeside &&
                    (props.rows > 1
                      ? "[&_[role=group]]:grid-cols-2"
                      : "[&_[role=group]]:grid-cols-3"),
                )}
              >
                {answers}
              </div>
            )}
            {props.action && (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1.5 border-t px-4 py-2 text-sm">
                {props.action}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Times(props: {
  calendar: ForkCalendar;
  entry: ForkInboxEntry;
  item: ForkInboxQuestionItem;
  nowMs: number;
  disabled: boolean;
}) {
  return (
    <InboxCalendar
      calendar={props.calendar}
      times={useForkTimes(props.entry, props.item)}
      nowMs={props.nowMs}
      disabled={props.disabled}
    />
  );
}

/** The times in words, as they will reach the bot. */
function Picked(props: { entry: ForkInboxEntry; item: ForkInboxQuestionItem }) {
  const words = useCalendarWords();
  return (
    <ul className="flex flex-col gap-1 pt-2 tabular-nums">
      {useForkTimes(props.entry, props.item).windows.map((window) => (
        <li key={window.start} className="font-medium">
          {forkWindowLabel(window, words)}
        </li>
      ))}
    </ul>
  );
}

/** The button that hands them to the bot. */
function Offer(props: {
  calendar: ForkCalendar;
  entry: ForkInboxEntry;
  item: ForkInboxQuestionItem;
  disabled: boolean;
  lead: ForkItemLead;
  onWrite: Parameters<typeof OfferTimes>[0]["onWrite"];
}) {
  return <OfferTimes {...props} windows={useForkTimes(props.entry, props.item).windows} />;
}
