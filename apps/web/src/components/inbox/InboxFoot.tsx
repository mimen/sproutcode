import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxUpdateTalkId } from "@t3tools/client-runtime/state/fork-inbox-updates";
import { useGT } from "gt-react";
import {
  BellOffIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  EllipsisIcon,
  FileTextIcon,
  HistoryIcon,
  MoonIcon,
  NewspaperIcon,
  UserIcon,
} from "lucide-react";
import { type MouseEvent, type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import type { useForkInbox, useInboxBots } from "../../state/forkInbox";
import { Button } from "../ui/button";
import { InboxEntryLine, InboxFoldLine, InboxUpdateLine, walkInboxLines } from "./InboxList";

function FootRow(props: {
  icon: ReactNode;
  label: string;
  count?: number;
  selected?: boolean;
  expanded?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-inbox-line
      onClick={props.onClick}
      aria-current={props.selected || undefined}
      aria-expanded={props.expanded}
      className="flex h-8 w-full min-w-0 shrink items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 aria-current:bg-accent aria-current:text-foreground"
    >
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
        {props.icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-start">{props.label}</span>
      {props.count !== undefined && <span className="text-xs tabular-nums">{props.count}</span>}
      <ChevronRightIcon aria-hidden className={cn("size-3", props.expanded && "rotate-90")} />
    </button>
  );
}

/** Bots can send more than anyone scrolls through at once. */
const QUIET_SHOWN = 40;

type Opens =
  | "quiet"
  | "allQuiet"
  | "deprioritized"
  | "agents"
  | "more"
  | "reports"
  | "snoozed"
  | "others";

/** What is not in the list now: with an agent, put off, to read, or over. */
export function InboxFoot(props: {
  /** The page is about what there is to read, so all of it starts unfolded. */
  news: boolean;
  /** Already narrowed by the filter. */
  inbox: ReturnType<typeof useForkInbox>;
  bots: ReturnType<typeof useInboxBots>;
  selected: string | null;
  onSelect: (entry: ForkInboxEntry) => void;
  onWake: (entry: ForkInboxEntry) => void;
  onTakeBack: (entry: ForkInboxEntry) => void;
  /** Updates that can wait, and those with their bot. */
  quiet: readonly ForkInboxUpdateEntry[];
  asked: readonly ForkInboxUpdateEntry[];
  onUpdate: (update: ForkInboxUpdateEntry) => void;
  onReadQuiet: () => void;
  onUpdateContextMenu?:
    | ((update: ForkInboxUpdateEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  onEntryContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  /** The unread reports, one line each. */
  reports?: ReactNode;
  /** Unread reports from deprioritized bots, one line each. */
  deprioritizedReports?: ReactNode;
  history: boolean;
  onHistory: () => void;
}) {
  const { inbox } = props;
  const gt = useGT();
  const [open, setOpen] = useState<ReadonlySet<Opens>>(
    new Set(props.news ? ["quiet", "more", "reports"] : []),
  );
  const toggle = (id: Opens) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  const lines = (
    entries: readonly ForkInboxEntry[],
    action?: { readonly label: string; readonly run: (entry: ForkInboxEntry) => void },
    options?: { readonly working?: boolean },
  ) =>
    entries.map((entry) => (
      <div key={forkInboxEntryId(entry)} className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <InboxEntryLine
            entry={entry}
            bots={props.bots}
            nowMs={inbox.nowMs}
            working={options?.working ?? !action}
            selected={forkInboxEntryId(entry) === props.selected}
            onSelect={props.onSelect}
            onContextMenu={props.onEntryContextMenu}
          />
        </div>
        {action && (
          <Button size="xs" variant="ghost-muted" onClick={() => action.run(entry)}>
            {action.label}
          </Button>
        )}
      </div>
    ));
  const updateLines = (updates: readonly ForkInboxUpdateEntry[], working = false) =>
    updates.map((update) => (
      <InboxUpdateLine
        key={forkInboxUpdateTalkId(update)}
        update={update}
        bots={props.bots}
        nowMs={inbox.nowMs}
        working={working}
        selected={forkInboxUpdateTalkId(update) === props.selected}
        onSelect={props.onUpdate}
        onContextMenu={props.onUpdateContextMenu}
      />
    ));
  const { quiet, asked } = props;
  const { deprioritized } = inbox;
  const deprioritizedCount =
    deprioritized.open.length +
    deprioritized.bots.length +
    deprioritized.waiting.length +
    deprioritized.updates.length +
    deprioritized.briefings.length;
  return (
    <div
      data-testid="inbox-foot"
      className="max-h-3/5 shrink-0 overflow-y-auto border-t px-2 py-1.5"
      onKeyDown={walkInboxLines}
    >
      {deprioritizedCount > 0 && (
        <div data-testid="inbox-deprioritized-section">
          <FootRow
            icon={<BellOffIcon className="size-4" />}
            label={gt`Deprioritized`}
            count={deprioritizedCount}
            expanded={open.has("deprioritized")}
            onClick={() => toggle("deprioritized")}
          />
          {open.has("deprioritized") && (
            <>
              {lines(deprioritized.open, undefined, { working: false })}
              {lines(deprioritized.bots, undefined, { working: true })}
              {lines(deprioritized.waiting, { label: gt`Take back`, run: props.onTakeBack })}
              {updateLines(deprioritized.updates)}
              {deprioritized.briefings.length > 0 && props.deprioritizedReports}
            </>
          )}
        </div>
      )}
      {quiet.length > 0 && (
        <div className="flex items-center gap-1">
          <FootRow
            icon={<NewspaperIcon className="size-4" />}
            label={gt`Quiet updates`}
            count={quiet.length}
            expanded={open.has("quiet")}
            onClick={() => toggle("quiet")}
          />
          {open.has("quiet") && (
            <Button size="xs" variant="ghost-muted" onClick={props.onReadQuiet}>
              <CheckIcon />
              {gt`Got it, all ${{ count: quiet.length }}`}
            </Button>
          )}
        </div>
      )}
      {open.has("quiet") && updateLines(open.has("allQuiet") ? quiet : quiet.slice(0, QUIET_SHOWN))}
      {open.has("quiet") && quiet.length > QUIET_SHOWN && (
        <InboxFoldLine
          open={open.has("allQuiet")}
          label={
            open.has("allQuiet")
              ? gt`Show fewer`
              : gt`${{ count: quiet.length - QUIET_SHOWN }} more`
          }
          onClick={() => toggle("allQuiet")}
        />
      )}
      <FootRow
        icon={<ClockIcon className="size-4" />}
        label={gt`Waiting on agents`}
        count={inbox.bots.length + asked.length}
        expanded={open.has("agents")}
        onClick={() => toggle("agents")}
      />
      {open.has("agents") && updateLines(asked, true)}
      {open.has("agents") && lines(inbox.bots)}
      <FootRow
        icon={<EllipsisIcon className="size-4" />}
        label={gt({ context: "the rest of the inbox" })`More`}
        expanded={open.has("more")}
        onClick={() => toggle("more")}
      />
      {open.has("more") && (
        <>
          <FootRow
            icon={<FileTextIcon className="size-4" />}
            label={gt`Reports`}
            count={inbox.briefings.length}
            expanded={open.has("reports")}
            onClick={() => toggle("reports")}
          />
          {open.has("reports") && props.reports}
          <FootRow
            icon={<MoonIcon className="size-4" />}
            label={gt({ context: "sidebar section" })`Snoozed`}
            count={inbox.snoozed.length}
            expanded={open.has("snoozed")}
            onClick={() => toggle("snoozed")}
          />
          {open.has("snoozed") &&
            lines(inbox.snoozed, {
              label: gt({ context: "verb, end a snooze now" })`Wake`,
              run: props.onWake,
            })}
          {inbox.waiting.length > 0 && (
            <FootRow
              icon={<UserIcon className="size-4" />}
              label={gt`Waiting on others`}
              count={inbox.waiting.length}
              expanded={open.has("others")}
              onClick={() => toggle("others")}
            />
          )}
          {open.has("others") &&
            lines(inbox.waiting, { label: gt`Take back`, run: props.onTakeBack })}
          <FootRow
            icon={<HistoryIcon className="size-4" />}
            label={gt`History`}
            selected={props.history}
            onClick={props.onHistory}
          />
        </>
      )}
    </div>
  );
}
