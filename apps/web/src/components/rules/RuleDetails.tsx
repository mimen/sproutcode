import {
  FORK_RULE_UNDO_MS,
  forkRuleDays,
  forkRuleWords,
} from "@t3tools/client-runtime/state/fork-rules";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkRuleDetail, ForkRuleUse } from "@t3tools/contracts/forkRules";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useLocale } from "gt-react";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { openAssistantCitation } from "../../lib/assistantCitationNavigation";
import { cn } from "../../lib/utils";
import { useForkBotsQuery } from "../../state/forkBots";
import { type ForkRulePlace, useForkRule, useStopForkRule } from "../../state/forkRules";
import { useEnvironmentScope } from "../../state/session";
import { formatShortTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { RuleBadge } from "./RuleBadge";

const LINK =
  "inline-flex items-center gap-1 rounded-sm text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** A day as people write it. Anything else the file says stays as it is. */
function useDay() {
  const locale = useLocale();
  return (value: string, year = true) => {
    const date = /^\d{4}-\d\d-\d\d$/.test(value) ? new Date(`${value}T00:00`) : new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleDateString(locale, {
          month: "short",
          day: "numeric",
          ...(year ? { year: "numeric" } : {}),
        });
  };
}

/** Goes to the reply that names the use, and marks the words there. */
function useOpenUse(environmentId: EnvironmentId, onOpen: () => void) {
  const navigate = useNavigate();
  return ({ threadId, messageId, passage }: ForkRuleUse) => {
    onOpen();
    // Only an update told of it, so there is no reply to go to.
    if (!messageId)
      return void navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId, threadId },
      });
    openAssistantCitation(
      navigate,
      {
        version: 1,
        environmentId,
        threadId,
        messageId,
        text: passage,
        start: 0,
        end: passage.length,
        prefix: "",
        suffix: "",
      },
      null,
    );
  };
}

/** What backs it: GitHub, or nobody but the agent. */
function Outcome({ use, stacked }: { use: ForkRuleUse; stacked?: boolean }) {
  const gt = useGT();
  const source = "text-xs text-muted-foreground";
  return (
    <span
      className={cn(
        "flex shrink-0",
        stacked ? "flex-col items-end" : "w-40 items-baseline justify-between gap-2",
      )}
    >
      <span>{use.landed ? gt`Landed` : gt`Done`}</span>
      {use.landed && use.about ? (
        <a
          href={use.about.url}
          target="_blank"
          rel="noreferrer"
          className={cn(source, "hover:text-foreground hover:underline")}
        >
          GitHub
        </a>
      ) : (
        <span className={source}>{gt`Agent's word`}</span>
      )}
    </span>
  );
}

function AllUses(props: {
  rule: ForkRuleDetail;
  place: ForkRulePlace;
  nameOf: (use: ForkRuleUse) => string;
  onOpen: (use: ForkRuleUse) => void;
  onBack: () => void;
}) {
  const gt = useGT();
  const day = useDay();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const record = useForkRule(props.place, true);
  const uses = record.data?.uses ?? props.rule.uses;
  return (
    <div className="flex min-h-0 flex-col text-sm">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border/60 ps-2 pe-4">
        <Button size="icon-sm" variant="ghost-muted" aria-label={gt`Back`} onClick={props.onBack}>
          <ChevronLeftIcon className="rtl:rotate-180" />
        </Button>
        <span className="font-medium">{gt`All uses`}</span>
        <span className="text-muted-foreground tabular-nums">{props.rule.useCount}</span>
        <span dir="auto" className="ms-auto truncate ps-3 text-xs text-muted-foreground">
          {props.rule.name}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        {forkRuleDays(uses, (iso) => day(iso)).map(({ day: date, entries }) => (
          <section key={date}>
            <h3 className="pt-3 pb-1 text-xs text-muted-foreground">{date}</h3>
            {entries.map((use) => (
              <div key={use.key} className="flex items-center gap-3 border-t border-border/60 py-2">
                <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">
                  {formatShortTimestamp(use.at, timestampFormat)}
                </span>
                <button
                  type="button"
                  onClick={() => props.onOpen(use)}
                  className="min-w-0 flex-1 rounded-sm text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span dir="auto" className="block truncate">
                    {use.about?.label ?? use.passage}
                  </span>
                  <span dir="auto" className="block truncate text-xs text-muted-foreground">
                    {props.nameOf(use)}
                  </span>
                </button>
                <Outcome use={use} stacked />
              </div>
            ))}
          </section>
        ))}
        {record.error && (
          <p className="pt-3 text-xs text-muted-foreground">{gt`Older uses could not be read.`}</p>
        )}
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-14 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

function Footer({ rule, place }: { rule: ForkRuleDetail; place: ForkRulePlace }) {
  const gt = useGT();
  const day = useDay();
  const canStop = useEnvironmentScope(place.environmentId, AuthOrchestrationOperateScope);
  const stop = useStopForkRule(place);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [undoable, setUndoable] = useState(false);
  const active = rule.state === "active";
  const press = (stopped: boolean) => {
    setBusy(true);
    setFailed(false);
    void stop(stopped).then((saved) => {
      setBusy(false);
      setFailed(!saved);
      setUndoable(saved && stopped);
      if (saved && stopped) setTimeout(() => setUndoable(false), FORK_RULE_UNDO_MS);
    });
  };
  const ended = rule.endedAt ? day(rule.endedAt) : null;
  return (
    <div className="flex min-h-12 shrink-0 items-center gap-3 border-t border-border/60 py-1.5 ps-4 pe-2.5 text-xs text-muted-foreground">
      <span role="status" className="min-w-0 flex-1">
        {failed
          ? gt`That did not work. Try again.`
          : active
            ? gt`Other devices stop when they sync.`
            : undoable
              ? gt`Stopped. Agents at work here were told.`
              : ended
                ? gt`Stopped ${{ day: ended }}. What was done before still names it.`
                : gt`No longer in force. What was done before still names it.`}
      </span>
      {active && canStop ? (
        <Button size="sm" variant="destructive-outline" disabled={busy} onClick={() => press(true)}>
          {gt`Stop rule`}
        </Button>
      ) : undoable ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => press(false)}>
          {gt`Undo`}
        </Button>
      ) : null}
    </div>
  );
}

/** Fork: a rule in the user's own words, what it was used for, and Stop. */
export function RuleDetails(props: { place: ForkRulePlace; name: string; onClose: () => void }) {
  const gt = useGT();
  const day = useDay();
  const { place } = props;
  const { environmentId } = place;
  const query = useForkRule(place);
  const bots = useForkBotsQuery(environmentId).data?.bots;
  const [showsAll, setShowsAll] = useState(false);
  const [showsToday, setShowsToday] = useState(false);
  const [showsAnswer, setShowsAnswer] = useState(false);
  const openUse = useOpenUse(environmentId, props.onClose);
  const rule = query.data;
  const botName = (id: string) => bots?.find((bot) => bot.id === id)?.name ?? id;
  const nameOf = (use: ForkRuleUse) => (use.botId ? botName(use.botId) : use.by);
  if (rule && showsAll)
    return (
      <AllUses
        rule={rule}
        place={place}
        nameOf={nameOf}
        onOpen={openUse}
        onBack={() => setShowsAll(false)}
      />
    );
  const active = rule?.state === "active";
  const shown = rule && forkRuleWords(rule, showsToday);
  return (
    <div className="flex min-h-0 flex-col text-sm">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3.5">
        <div className="flex h-12 items-center gap-2">
          <RuleBadge
            inert
            name={shown?.name ?? props.name}
            stopped={rule ? !active : false}
            stoppedLabel={gt`Stopped`}
          />
          {active && <span className="ms-auto text-xs text-muted-foreground">{gt`Active`}</span>}
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt({ context: "button, closes the panel" })`Close`}
            onClick={props.onClose}
            className={cn("-me-1.5", !active && "ms-auto")}
          >
            <XIcon />
          </Button>
        </div>
        {!rule || !shown ? (
          query.error ? (
            <p className="pb-2 text-muted-foreground">{gt`This rule could not be read.`}</p>
          ) : (
            <div className="space-y-2 pb-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          )
        ) : (
          <>
            <p dir="auto" className="text-base/snug wrap-break-word">
              “{shown.words}”
            </p>
            {rule.before && (
              <p className="pt-1.5 text-xs text-muted-foreground">
                {showsToday ? gt`How it reads today.` : gt`How it read back then.`}{" "}
                <button type="button" className={LINK} onClick={() => setShowsToday(!showsToday)}>
                  {showsToday ? gt`Show back then` : gt`Show today`}
                </button>
              </p>
            )}
            {shown.limits.length > 0 && (
              <>
                <h3 className="pt-3 pb-1 font-medium">{gt`Limits`}</h3>
                <ul className="list-disc space-y-1 ps-4 marker:text-muted-foreground">
                  {shown.limits.map((limit) => (
                    <li key={limit} dir="auto">
                      {limit}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <dl className="space-y-1 pt-3 text-sm">
              {(rule.since || rule.answer) && (
                <Fact label={gt`Since`}>
                  {rule.since && day(rule.since)}{" "}
                  {rule.answer && (
                    <button
                      type="button"
                      aria-expanded={showsAnswer}
                      className={cn(LINK, rule.since && "ms-1")}
                      onClick={() => setShowsAnswer(!showsAnswer)}
                    >
                      {gt`Your answer`}
                      <ChevronDownIcon
                        aria-hidden
                        className={cn("size-3", showsAnswer && "rotate-180")}
                      />
                    </button>
                  )}
                  {showsAnswer && (
                    <p dir="auto" className="pt-1 wrap-break-word text-muted-foreground">
                      “{rule.answer}”
                    </p>
                  )}
                </Fact>
              )}
              <Fact label={gt`For`}>
                <span dir="auto">
                  {rule.followers ? rule.followers.map(botName).join(", ") : gt`Every agent`}
                </span>
              </Fact>
            </dl>
            <div className="mt-3 border-t border-border/60 pt-3">
              <div className="flex items-center pb-1">
                <h3 className="flex-1 font-medium">{gt`Recent uses`}</h3>
                {rule.useCount > rule.uses.length && (
                  <button
                    type="button"
                    className={cn(LINK, "text-sm")}
                    onClick={() => setShowsAll(true)}
                  >
                    {gt`All ${{ count: rule.useCount }}`}
                    <ChevronRightIcon aria-hidden className="size-3 rtl:rotate-180" />
                  </button>
                )}
              </div>
              {rule.uses.length === 0 && (
                <p className="text-sm text-muted-foreground">{gt`None yet.`}</p>
              )}
              {rule.uses.map((use) => (
                <div key={use.key} className="flex items-baseline gap-3 py-1 text-sm">
                  <button
                    type="button"
                    dir="auto"
                    onClick={() => openUse(use)}
                    className="min-w-0 flex-1 truncate rounded-sm text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {use.about?.label ?? use.passage}
                  </button>
                  <Outcome use={use} />
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {rule && <Footer rule={rule} place={place} />}
    </div>
  );
}
