import { forkCalendarNow, isForkCalendarOld } from "@t3tools/client-runtime/state/fork-calendar";
import {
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
import { useClientSettings } from "../../hooks/useSettings";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { useCalendarWords } from "./InboxCalendar";
import { InboxCalendarWeek } from "./InboxCalendarWeek";
import { ItemActionButton, ItemActionHint } from "./ItemAction";

const nothing = () => undefined;
/** Hours that fit: fewer look empty, and with more the button leaves the page. */
const ROOM = { least: 5, most: 9 };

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

/** When, where and with whom, under the title, and what is at the same time, which has to be seen. */
export function InviteFacts({ invite, nowMs }: { invite: ForkInvite; nowMs: number }) {
  const gt = useGT();
  const over = isForkInviteOver(invite, nowMs) ? [] : forkInviteOver(invite);
  const { place, people = [], by, repeats } = invite;
  return (
    <>
      <Fact icon={<ClockIcon aria-hidden />}>{forkInviteTime(invite, useCalendarWords())}</Fact>
      {repeats && <Fact icon={<RepeatIcon aria-hidden />}>{repeats}</Fact>}
      {place && <Fact icon={<MapPinIcon aria-hidden />}>{place}</Fact>}
      <Fact icon={<UserIcon aria-hidden />}>{[by, ...people].join(", ")}</Fact>
      {over.length > 0 && (
        <span dir="auto" className="basis-full text-warning-foreground wrap-anywhere">
          {gt`At the same time as ${{ events: over.join(", ") }}`}
        </span>
      )}
    </>
  );
}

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
  nowMs: number;
  words: ForkCalendarWords;
  children?: ReactNode;
}) {
  const { calendar, days, nowMs, words, lead } = props;
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  // Columns have a place of their own for it.
  const zone = days.length === 1 && forkForeignZone(calendar.timeZone, days[0]!, words.locale);
  return (
    <section
      aria-label={props.label}
      className="flex min-w-0 shrink-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-xs"
    >
      <div className="flex min-h-11 items-center gap-2 px-4 py-2">
        {lead}
        {(!lead || days.length === 1) && (
          <h3
            className={cn(
              "tabular-nums",
              lead
                ? "ms-auto shrink-0 self-start text-sm leading-6 text-muted-foreground"
                : "text-base font-medium tracking-tight",
            )}
          >
            {props.title}
          </h3>
        )}
        {zone && <span className="text-xs text-muted-foreground">{zone}</span>}
        {isForkCalendarOld(calendar, nowMs) && (
          <span className="text-xs text-muted-foreground">
            {gt`As of ${{ time: formatDayAwareTimestamp(calendar.readAt, timestampFormat) }}`}
          </span>
        )}
      </div>
      <div className="flex flex-col border-t">
        <InboxCalendarWeek
          calendar={calendar}
          days={days}
          windows={[]}
          hours={props.hours}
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

/**
 * The day of an invite with the invite in it, and what accepts it. The press goes to the scheduler,
 * which answers in the user's calendar. T3 changes nothing there itself.
 */
export function InboxInvite(props: {
  invite: ForkInvite;
  nowMs: number;
  disabled: boolean;
  lead: ForkItemLead;
  /** Where an answer stands that was given already. */
  progress: string | null;
  /** The scheduler has it now, so there is nothing to press. */
  isWaiting: boolean;
  /** The answers that accept it. The first is the one most people want. */
  accepts: readonly string[];
  onAccept: (label: string) => void;
}) {
  const { invite, nowMs, progress, isWaiting } = props;
  const gt = useGT();
  const words = useCalendarWords();
  const { calendar, days } = forkInviteCalendar(invite);
  const isPast = isForkInviteOver(invite, nowMs);
  return (
    <InboxDayCard
      label={gt`Invite`}
      title={forkInviteDays(days, words)}
      calendar={calendar}
      days={days}
      hours={forkInviteHours(invite, ROOM)}
      nowMs={nowMs}
      words={words}
    >
      <div className="me-auto flex min-w-48 flex-1 flex-col gap-0.5">
        <span className="font-medium tabular-nums">{forkInviteWhen(invite, words)}</span>
        {progress ? (
          <span role="status" className={isWaiting ? "text-muted-foreground" : undefined}>
            {progress}
          </span>
        ) : (
          <span className="text-muted-foreground">
            {isPast ? gt`This is already over` : forkInviteTells(invite, props.accepts, words.m)}
          </span>
        )}
      </div>
      {!isWaiting && !isPast && (
        <>
          <ItemActionHint lead={props.lead} />
          {props.accepts.toReversed().map((label) => (
            <ItemActionButton
              key={label}
              lead={props.lead}
              isSecond={label !== props.accepts[0]}
              disabled={props.disabled}
              onPress={() => props.onAccept(label)}
            >
              {label}
              {label === props.accepts[0] && <CheckIcon aria-hidden />}
            </ItemActionButton>
          ))}
        </>
      )}
    </InboxDayCard>
  );
}
