import {
  type ForkInboxBriefingEntry,
  forkInboxBriefingDate,
  forkInboxBriefingId,
  forkInboxBriefingLines,
  forkInboxBriefingPage,
  forkInboxBriefingReply,
  forkInboxBriefingSubject,
  groupForkInboxBriefings,
  matchesForkInboxBriefing,
} from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxBriefingOpen,
  nextForkReportRequest,
} from "@t3tools/client-runtime/state/fork-inbox-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { useAtomValue } from "@effect/atom-react";
import { useGT, useLocale } from "gt-react";
import { ArrowLeftIcon, CheckIcon, FileTextIcon, HistoryIcon } from "lucide-react";
import { type MouseEvent, useRef, useState } from "react";

import { inboxThreadRef, useForkReportRequests, type useInboxBots } from "../../state/forkInbox";
import { useEnvironmentScope } from "../../state/session";
import { HtmlRenderFrame } from "../chat/HtmlRenderFrame";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { INBOX_LANE, MessageReply } from "./InboxItem";
import { spendInboxClicks } from "./inboxClicks";
import {
  InboxOpenRequests,
  InboxReportRequests,
  InboxRequestReply,
  goesOnReplyBox,
} from "./InboxReportRequests";
import { InboxFoldLine, InboxHeading, InboxLine, walkInboxLines } from "./InboxList";
import { InboxReaderTop, InboxReaderUndo, InboxSourceCrumbs } from "./InboxReader";
import { InboxSource } from "./InboxSource";
import { inboxSession } from "./inboxSession";
import type { InboxActions } from "./useInboxActions";

type Bots = ReturnType<typeof useInboxBots>;

/** Unread reports, for the row that opens them. */
export function InboxReports(props: {
  briefings: readonly ForkInboxBriefingEntry[];
  bots: Bots;
  search: string;
  /** Everything the Inbox counts, for how much of it belongs to each report. */
  requests: readonly ForkInboxEntry[];
  selected: string | null;
  onSelect: (briefing: ForkInboxBriefingEntry) => void;
  onContextMenu: (briefing: ForkInboxBriefingEntry, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { bots, search } = props;
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const shown = props.briefings.filter(
    (briefing) =>
      search === "" ||
      matchesForkInboxBriefing(briefing, bots.name(forkInboxBotKey(briefing)), search),
  );
  if (shown.length === 0) return null;
  return (
    <section aria-label={gt`Reports`}>
      {forkInboxBriefingLines(shown, open || search !== "").map((line) => {
        const requests =
          line.type === "briefing" ? forkInboxBriefingOpen(line.briefing, props.requests) : 0;
        return line.type === "briefing" ? (
          <InboxLine
            key={line.id}
            icon={<FileTextIcon aria-hidden className="size-4" />}
            title={line.briefing.report}
            takeaway={line.briefing.takeaway}
            source={<InboxSource source={forkInboxBotKey(line.briefing)} bots={bots} />}
            end={requests > 0 && <InboxOpenRequests count={requests} />}
            selected={line.id === props.selected}
            onClick={() => props.onSelect(line.briefing)}
            onContextMenu={(event) => props.onContextMenu(line.briefing, event)}
          />
        ) : search === "" ? (
          <InboxFoldLine
            key={line.id}
            open={line.open}
            label={line.open ? gt`Show fewer` : gt`${{ count: line.count }} more`}
            onClick={() => setOpen(!open)}
          />
        ) : null;
      })}
    </section>
  );
}

/** Names what the list shows instead of the open requests, and leads back to them. */
export function InboxListBack(props: { label: string; onBack: () => void }) {
  const gt = useGT();
  return (
    <div className="flex h-9 shrink-0 items-center gap-1.5 px-3 text-sm">
      <Button size="icon-sm" variant="ghost-muted" aria-label={gt`Back`} onClick={props.onBack}>
        <ArrowLeftIcon />
      </Button>
      <h2 dir="auto" className="min-w-0 truncate font-medium">
        {props.label}
      </h2>
    </div>
  );
}

/** One bot's past reports, newest first, under the name of each. */
export function InboxPastReports(props: {
  bot: string;
  briefings: readonly ForkInboxBriefingEntry[];
  pending: boolean;
  failed: boolean;
  nowMs: number;
  selected: string | null;
  onSelect: (briefing: ForkInboxBriefingEntry) => void;
  onBack: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  return (
    <>
      <InboxListBack label={props.bot} onBack={props.onBack} />
      {props.briefings.length === 0 ? (
        <p role="status" className="min-h-0 flex-1 p-5 text-sm text-muted-foreground">
          {props.pending
            ? gt`Loading past reports…`
            : props.failed
              ? gt`Could not load past reports.`
              : gt`No past reports.`}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2" onKeyDown={walkInboxLines}>
          {groupForkInboxBriefings(props.briefings).map(({ report, issues }) => (
            <section key={report} aria-label={report}>
              <InboxHeading label={report} count={issues.length} />
              {issues.map((briefing) => {
                const id = forkInboxBriefingId(briefing);
                return (
                  <InboxLine
                    key={id}
                    icon={<FileTextIcon aria-hidden className="size-4" />}
                    title={forkInboxBriefingDate(briefing.at, {
                      nowMs: props.nowMs,
                      locale,
                      weekday: true,
                    })}
                    takeaway={briefing.takeaway}
                    selected={id === props.selected}
                    onClick={() => props.onSelect(briefing)}
                  />
                );
              })}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

/** A report open to read: the page scrolls between its bar and the reply box. */
export function InboxReport(props: {
  briefing: ForkInboxBriefingEntry;
  bots: Bots;
  nowMs: number;
  actions: InboxActions;
  /** How many of its questions the Inbox counts as open. */
  openRequests: number;
  /** Opens one of its questions on a page of its own. */
  onOpen: (entry: ForkInboxEntry) => void;
  /** Set where the page takes the whole width. */
  onBack: (() => void) | undefined;
  onPast?: (() => void) | undefined;
  /** Absent on a past report. */
  onDone?: (() => void) | undefined;
}) {
  const { briefing, onBack, onPast, onDone } = props;
  const gt = useGT();
  const locale = useLocale();
  const threadRef = inboxThreadRef(briefing);
  const bot = props.bots.name(forkInboxBotKey(briefing));
  const canOperate = useEnvironmentScope(briefing.environmentId, AuthOrchestrationOperateScope);
  const error = useAtomValue(inboxSession.stateAtom, (state) =>
    state.errors.get(forkInboxBriefingId(briefing)),
  );
  const past = gt`Past reports`;
  const [replyId, setReplyId] = useState<string | null>(null);
  const requests = useForkReportRequests(briefing);
  // One that was undone is back on the box, as it was.
  const returned = useAtomValue(inboxSession.stateAtom, (state) => state.returned);
  const [seenReturn, setSeenReturn] = useState(returned);
  if (returned !== seenReturn) {
    setSeenReturn(returned);
    const back = requests.find(
      (request) => "entry" in request && forkInboxVersionId(request.entry) === returned,
    );
    if (back) setReplyId(back.id);
  }
  const replyTo = requests.find((request) => request.state === "open" && request.id === replyId);
  const section = useRef<HTMLElement>(null);
  const showRequests = () => {
    section.current?.scrollIntoView({ block: "start" });
    section.current?.focus({ preventScroll: true });
  };
  return (
    <section aria-label={briefing.report} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <InboxReaderTop
        onBack={onBack}
        crumbs={<InboxSourceCrumbs entry={briefing} bots={props.bots} last={false} titled />}
        title={briefing.report}
        facts={
          <span className="tabular-nums">
            {forkInboxBriefingDate(briefing.at, { nowMs: props.nowMs, locale })}
          </span>
        }
        actions={
          <>
            {props.openRequests > 0 && (
              <Button
                size="xs"
                variant="ghost"
                aria-label={gt`Open requests: ${{ count: props.openRequests }}`}
                onClick={showRequests}
              >
                <span className="hidden @xl/reader:inline">{gt`Requests`}</span>
                <Badge size="sm" variant="input">
                  {props.openRequests}
                </Badge>
              </Button>
            )}
            {onPast && (
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={past}
                title={past}
                onClick={onPast}
              >
                <HistoryIcon />
              </Button>
            )}
            {onDone && (
              <Button size="xs" disabled={!canOperate} onClick={onDone}>
                <CheckIcon />
                {gt({ context: "a task the user finished" })`Done`}
              </Button>
            )}
          </>
        }
      />
      <ScrollArea className="h-auto min-h-0 flex-initial" observeContent>
        <div className={`${INBOX_LANE} py-5`}>
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
          {/* The page keeps 8px of its own at each side. */}
          <div className="-mx-2">
            <HtmlRenderFrame
              environmentId={briefing.environmentId}
              htmlRender={forkInboxBriefingPage(briefing)}
              threadRef={threadRef}
            />
          </div>
          <InboxReportRequests
            ref={section}
            requests={requests}
            bots={props.bots}
            bot={bot}
            nowMs={props.nowMs}
            actions={props.actions}
            onOpen={props.onOpen}
            replyTo={replyTo?.id ?? null}
            onReply={setReplyId}
          />
        </div>
      </ScrollArea>
      <div className={`${INBOX_LANE} shrink-0 pb-4 sm:pb-5`}>
        <InboxReaderUndo reading={briefing} />
        {replyTo?.state === "open" ? (
          <InboxRequestReply
            key={replyTo.item.requestId}
            request={replyTo}
            bot={bot}
            actions={props.actions}
            onShow={showRequests}
            onClosed={() => {
              spendInboxClicks(window, true);
              setReplyId(nextForkReportRequest(requests, replyTo.id, goesOnReplyBox));
            }}
            onClear={() => setReplyId(null)}
          />
        ) : (
          <MessageReply
            entry={forkInboxBriefingSubject(briefing)}
            actions={props.actions}
            bot={bot}
            write={(reply) => forkInboxBriefingReply(briefing, reply)}
          />
        )}
      </div>
    </section>
  );
}
