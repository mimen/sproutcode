import { forkCalendarNow, isForkCalendarOld } from "@t3tools/client-runtime/state/fork-calendar";
import { forkForeignZone } from "@t3tools/client-runtime/state/fork-calendar-text";
import {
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
import type { ForkInvite } from "@t3tools/contracts/forkInvite";
import { useGT } from "gt-react";
import { CheckIcon, ClockIcon, MapPinIcon, RepeatIcon, UserIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useClientSettings } from "../../hooks/useSettings";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { useCalendarWords } from "./InboxCalendar";
import { InboxCalendarWeek } from "./InboxCalendarWeek";
import { ItemActionButton, ItemActionHint } from "./ItemAction";

/** A low window, or a list and a sidebar beside a narrow page. The answers then cover more of it. */
const SHORT = "(max-height: 859px), (min-width: 768px) and (max-width: 1199px)";
export const useIsInviteShort = () => useMediaQuery(SHORT);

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

/** When, where and with whom, under the title. */
export function InviteFacts({ invite }: { invite: ForkInvite }) {
  const { place, people = [], by, repeats } = invite;
  return (
    <>
      <Fact icon={<ClockIcon aria-hidden />}>{forkInviteTime(invite, useCalendarWords())}</Fact>
      {repeats && <Fact icon={<RepeatIcon aria-hidden />}>{repeats}</Fact>}
      {place && <Fact icon={<MapPinIcon aria-hidden />}>{place}</Fact>}
      <Fact icon={<UserIcon aria-hidden />}>{[by, ...people].join(", ")}</Fact>
    </>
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
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { calendar, days } = forkInviteCalendar(invite);
  const over = forkInviteOver(invite);
  const isShort = useIsInviteShort();
  // Columns have a place of their own for it.
  const zone = days.length === 1 && forkForeignZone(calendar.timeZone, days[0]!, words.locale);
  const isPast = isForkInviteOver(invite, nowMs);
  const clash = over.length > 0 && !isPast && (
    <span dir="auto" className="text-sm text-warning-foreground wrap-anywhere">
      {gt`At the same time as ${{ events: over.join(", ") }}`}
    </span>
  );
  return (
    <section
      aria-label={gt`Invite`}
      className="flex min-w-0 shrink-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-xs"
    >
      <div className="flex min-h-11 flex-wrap items-center gap-x-2 px-4 py-2">
        <h3 className="text-base font-medium tracking-tight tabular-nums">
          {forkInviteDays(days, words)}
        </h3>
        {zone && <span className="text-xs text-muted-foreground">{zone}</span>}
        {isForkCalendarOld(calendar, nowMs) && (
          <span className="text-xs text-muted-foreground">
            {gt`As of ${{ time: formatDayAwareTimestamp(calendar.readAt, timestampFormat) }}`}
          </span>
        )}
        {/* The foot can be behind the answers there, and this has to be seen. */}
        {isShort && clash}
      </div>
      <div className="flex flex-col border-t">
        <InboxCalendarWeek
          calendar={calendar}
          days={days}
          windows={[]}
          hours={forkInviteHours(invite, ROOM)}
          now={forkCalendarNow(calendar.timeZone, nowMs)}
          words={words}
          disabled
          focused={null}
          onChange={nothing}
          onKey={nothing}
        />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t py-2.5 ps-4 pe-3 text-sm">
        <div className="me-auto flex min-w-48 flex-1 flex-col gap-0.5">
          <span className="font-medium tabular-nums">{forkInviteWhen(invite, words)}</span>
          {!isShort && clash}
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
      </div>
    </section>
  );
}
