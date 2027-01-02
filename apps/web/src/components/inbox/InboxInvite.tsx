import {
  type ForkWindows,
  forkCalendarNow,
  isForkCalendarOld,
} from "@t3tools/client-runtime/state/fork-calendar";
import {
  forkReadLabel,
  type ForkCalendarWords,
  forkForeignZone,
} from "@t3tools/client-runtime/state/fork-calendar-text";
import type { ForkMoved } from "@t3tools/client-runtime/state/fork-clash";
import {
  type ForkHours,
  forkInviteCalendar,
  forkInviteDays,
  forkInviteHours,
  forkInviteOver,
  forkInviteTells,
  forkInviteTime,
  forkInviteWhen,
  isForkInviteOver,
} from "@t3tools/client-runtime/state/fork-invite";
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import type { ForkCalendar } from "@t3tools/contracts/forkCalendar";
import type { ForkInvite } from "@t3tools/contracts/forkInvite";
import { useGT } from "gt-react";
import { CheckIcon, ClockIcon, MapPinIcon, RepeatIcon, UserIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { useCalendarWords } from "./InboxCalendar";
import { HOUR, InboxCalendarWeek } from "./InboxCalendarWeek";
import { ItemActionButton, ItemActionHint } from "./ItemAction";

const nothing = () => undefined;
/** Hours that fit: fewer look empty, and with more the button leaves the page. */
const ROOM = { least: 6.5, most: 9 };

function Fact({ icon, children }: { icon: ReactNode; children: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0">
      {icon}
      <span dir="auto" className="min-w-0 wrap-anywhere">
        {children}
      </span>
    </span>
  );
}

/** When, where and with whom, under the title. */
export function InviteFacts({
  invite,
  isTimed = true,
}: {
  invite: ForkInvite;
  /** Left out where the time stands beside the button, in the same view. */
  isTimed?: boolean;
}) {
  const { place, people = [], by, repeats } = invite;
  const words = useCalendarWords();
  return (
    <>
      {isTimed && <Fact icon={<ClockIcon aria-hidden />}>{forkInviteTime(invite, words)}</Fact>}
      {repeats && <Fact icon={<RepeatIcon aria-hidden />}>{repeats}</Fact>}
      {place && <Fact icon={<MapPinIcon aria-hidden />}>{place}</Fact>}
      <Fact icon={<UserIcon aria-hidden />}>{[by, ...people].join(", ")}</Fact>
    </>
  );
}

/** Under this an hour holds no name for what takes half of it. */
const LOWEST = 17;
/** The hours that fit a height: at their usual size, or as many as can still be read. */
export const roomIn = (space: number) => ({
  least: Math.min(24, space / HOUR),
  most: Math.min(24, space / LOWEST),
});

const NO_WINDOWS: ForkWindows = [];

/** The day something is about, as the calendar has it, and below it what can be said or done. */
export function InboxDayCard(props: {
  label: string;
  /** Over the calendar. */
  title: string;
  /** Takes the title's place. That then stands beside it, unless the days below name themselves. */
  lead?: ReactNode;
  calendar: ForkCalendar;
  days: readonly string[];
  hours: ForkHours;
  moved?: ForkMoved;
  /** Times to show on the days, only to look at. */
  windows?: ForkWindows;
  nowMs: number;
  words: ForkCalendarWords;
  /** On the composer, which has its own frame and little height: how tall an hour is there. */
  onComposer?: number | undefined;
  children?: ReactNode;
}) {
  const { calendar, days, nowMs, words, lead, onComposer } = props;
  const gt = useGT();
  // Columns have a place of their own for it.
  const zone = days.length === 1 && forkForeignZone(calendar.timeZone, days[0]!, words.locale);
  return (
    <section
      aria-label={props.label}
      className={cn(
        "flex min-w-0 shrink-0 flex-col overflow-hidden",
        !onComposer && "rounded-2xl border bg-card shadow-xs",
      )}
    >
      <div
        className={cn(
          "flex items-center gap-2 px-4",
          onComposer
            ? cn("flex-wrap gap-y-0 pb-1", lead ? "min-h-11" : "min-h-8")
            : "min-h-11 py-2",
        )}
      >
        {lead}
        {(!lead || days.length === 1) && (
          <h3
            className={cn(
              "tabular-nums",
              lead
                ? "ms-auto shrink-0 self-start text-sm leading-6 text-muted-foreground"
                : cn("font-medium tracking-tight", onComposer ? "text-sm" : "text-base"),
            )}
          >
            {props.title}
          </h3>
        )}
        {zone && <span className="text-xs text-muted-foreground">{zone}</span>}
        {isForkCalendarOld(calendar, nowMs) && (
          <span className="text-xs text-muted-foreground">
            {gt`As of ${{ time: forkReadLabel(calendar, nowMs, words) }}`}
          </span>
        )}
      </div>
      <div className="flex flex-col border-t">
        <InboxCalendarWeek
          calendar={calendar}
          days={days}
          windows={props.windows ?? NO_WINDOWS}
          isFixed
          hours={props.hours}
          {...(onComposer ? { hourHeight: onComposer, isLow: true } : {})}
          {...(props.moved ? { moved: props.moved } : {})}
          now={forkCalendarNow(calendar.timeZone, nowMs)}
          words={words}
          disabled
          focused={null}
          onChange={nothing}
          onKey={nothing}
        />
      </div>
      {props.children && (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t py-2.5 ps-4 pe-3 text-sm">
          {props.children}
        </div>
      )}
    </section>
  );
}

interface InviteProps {
  invite: ForkInvite;
  nowMs: number;
  disabled: boolean;
  lead: ForkItemLead;
  /** Where an answer stands that was given already. */
  progress: string | null;
  /** The scheduler has it now, so there is nothing to press. */
  isWaiting: boolean;
  /** The button's own word. */
  label: string;
  onAccept: () => void;
}

/**
 * The day of an invite with the invite in it, and the button that accepts it. The press goes to the
 * scheduler, which answers in the user's calendar. T3 changes nothing there itself.
 */
export function InboxInvite(props: InviteProps) {
  return (
    <InviteDay invite={props.invite} nowMs={props.nowMs}>
      <InviteAccept {...props} />
    </InviteDay>
  );
}

export function InviteDay(props: {
  invite: ForkInvite;
  nowMs: number;
  /** What the composer has for the hours, in pixels. A page takes the height it needs. */
  space?: number | undefined;
  children?: ReactNode;
}) {
  const { invite, nowMs, space } = props;
  const gt = useGT();
  const words = useCalendarWords();
  const { calendar, days } = forkInviteCalendar(invite);
  const hours = forkInviteHours(invite, space ? roomIn(space) : ROOM);
  return (
    <InboxDayCard
      label={gt`Invite`}
      title={forkInviteDays(days, words)}
      calendar={calendar}
      days={days}
      hours={hours}
      nowMs={nowMs}
      words={words}
      onComposer={space && space / hours.count}
    >
      {props.children}
    </InboxDayCard>
  );
}

/** When it is, what it is over, who sees the answer, and the button. */
export function InviteAccept(props: InviteProps) {
  const { invite, nowMs, progress, isWaiting } = props;
  const gt = useGT();
  const words = useCalendarWords();
  const over = forkInviteOver(invite);
  const isPast = isForkInviteOver(invite, nowMs);
  return (
    <>
      <div className="me-auto flex min-w-40 flex-1 flex-col gap-0.5">
        <span className="font-medium tabular-nums">{forkInviteWhen(invite, words)}</span>
        {over.length > 0 && !isPast && (
          <span dir="auto" className="text-warning-foreground wrap-anywhere">
            {gt`At the same time as ${{ events: over.join(", ") }}`}
          </span>
        )}
        {progress ? (
          <span role="status" className={isWaiting ? "text-muted-foreground" : undefined}>
            {progress}
          </span>
        ) : (
          <span className="text-muted-foreground">
            {isPast ? gt`This is already over` : forkInviteTells(invite, words.m)}
          </span>
        )}
      </div>
      {!isWaiting && !isPast && (
        <>
          <ItemActionHint lead={props.lead} />
          <ItemActionButton lead={props.lead} disabled={props.disabled} onPress={props.onAccept}>
            {props.label}
            <CheckIcon aria-hidden />
          </ItemActionButton>
        </>
      )}
    </>
  );
}
