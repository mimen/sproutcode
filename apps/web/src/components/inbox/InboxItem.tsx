import type { ForkInboxFiled } from "@t3tools/client-runtime/state/fork-inbox-folders";
import { canShowForkInboxEntry } from "@t3tools/client-runtime/state/fork-shown-requests";
import { useAtomValue } from "@effect/atom-react";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type {
  ForkInboxPreparedReply,
  ForkInboxSubject,
} from "@t3tools/client-runtime/state/fork-inbox-actions";
import {
  forkInboxClosing,
  type ForkInboxDraftItem,
  type ForkInboxQuestionItem,
  type ForkInboxSecretItem,
  forkInboxThreadBrief,
  splitForkInboxPicture,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkBotDraftClarificationMessage } from "@t3tools/client-runtime/state/fork-bots";
import { forkItemLead } from "@t3tools/client-runtime/state/fork-item";
import {
  forkRequestReasons,
  isForkAccessCard,
  takesForkFeedback,
} from "@t3tools/client-runtime/state/fork-item-feedback";
import { forkQuestionCalendar } from "@t3tools/client-runtime/state/fork-times";
import { forkInvitePressed, forkInviteProgress } from "@t3tools/client-runtime/state/fork-invite";
import { takesReply } from "@t3tools/client-runtime/state/thread-requests";
import {
  buildPendingUserInputAnswers,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  seedUserInputDraftAnswers,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ForkInboxTalkItem } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { type ForkInboxFacts, withoutForkFacts } from "@t3tools/contracts/forkInboxFacts";
import {
  type ForkInboxItemResult,
  isForkInboxThreadSource,
} from "@t3tools/contracts/forkInboxList";
import { forkInboxReply } from "@t3tools/contracts/forkBots";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Link } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  ArrowUpRightIcon,
  CheckIcon,
  CircleCheckIcon,
  CircleMinusIcon,
  ClockIcon,
  EllipsisIcon,
  FileTextIcon,
  MessageSquarePlusIcon,
  MessageSquareShareIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/assistantInsights";
import { recommendedOption } from "@t3tools/client-runtime/work-log/thread-feed";

import { useThreadShell } from "../../state/entities";
import { inboxThreadRef, refreshForkInboxHistory, type useInboxBots } from "../../state/forkInbox";
import { useForkTimes } from "../../state/forkTimes";
import { useEnvironmentScope } from "../../state/session";
import { moveDraftAttachments, usePendingUserInputAnswers } from "../../questionAttachments";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useClientSettings } from "../../hooks/useSettings";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import ChatMarkdown from "../ChatMarkdown";
import { showInChat } from "../chat/forkChatPlace";
import { CommaDraftCard } from "../chat/CommaDraftCard";
import { useForkAnswerFiles } from "../chat/forkAnswerFiles";
import { ForkCredentialCard } from "../chat/ForkCredentialCard";
import { ForkCardChromeContext } from "../chat/ForkDecisionPrompt";
import { SnoozeMenu } from "../chat/ForkInboxSnooze";
import { accessRunsOut } from "@t3tools/client-runtime/fork-access-card";
import { ForkAccessQuestion } from "../chat/ForkAccessQuestion";
import { ForkPriorDrafts, ForkUnsentReply } from "../chat/ForkPriorDrafts";
import { discardReply, useSentAnswers } from "../chat/forkQuestionDrafts";
import { QuestionBody } from "../chat/ForkQuestionBody";
import { WorkspaceBreadcrumbItem, WorkspaceBreadcrumbText } from "../WorkspaceBreadcrumb";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { pickForkShowingThread } from "./ForkShowInThread";
import { ScrollArea } from "../ui/scroll-area";
import { Skeleton } from "../ui/skeleton";
import { InboxCalendar, OfferTimes, useCalendarWords } from "./InboxCalendar";
import { InboxDue, InboxKindIcon, InboxQuick, InboxWaiting, useInboxKinds } from "./InboxFacts";
import { ForkPullRequestCard } from "./ForkPullRequestCard";
import { InboxClash } from "./InboxClash";
import { InboxInvite, InviteFacts } from "./InboxInvite";
import { InboxMedia, InboxMediaTiles } from "./InboxMedia";
import { InboxQuestionPanel, InboxQuestionReply } from "./InboxQuestionReply";
import { InboxReply } from "./InboxReply";
import {
  CRUMB_LINK,
  InboxCrumbSlash,
  InboxReaderTop,
  InboxReaderUndo,
  InboxSourceCrumbs,
  useTitleScrolledAway,
} from "./InboxReader";
import { InboxTalk, useInboxExchange, useInboxReplyBox } from "./InboxTalk";
import { inboxSession, useInboxOutcomes } from "./inboxSession";
import { setInboxUpdateDone } from "./inboxUpdateDone";
import { InboxDraftDays, useRepeatsDays } from "./InboxDraftDays";
import { ItemThumb } from "./ItemThumb";
import { InboxTaskCard } from "./InboxTaskCard";
import type { InboxActions } from "./useInboxActions";
import { usePageRoom } from "./usePageRoom";
import { useInboxQuestion } from "./useInboxQuestion";
import { useUnconfirmedSend } from "./useUnconfirmedSend";
import { useInboxSeen } from "./useInboxSeen";
import { useThreadCwd } from "./useThreadCwd";

type Bots = ReturnType<typeof useInboxBots>;
const NO_DRAFTS = {};
export const INBOX_LANE = "mx-auto flex w-full max-w-[46rem] flex-col gap-4 px-4 sm:px-6";
const MESSAGE_ID = RuntimeRequestId.make("bot-item:reply");

/** The frame every entry shares: whose it is, what can be done with it, what it is about. */
export function InboxFrame(props: {
  entry: Pick<
    ForkInboxEntry | ForkInboxHistoryEntry,
    "environmentId" | "threadId" | "botId" | "title"
  > &
    Partial<ForkInboxFiled>;
  bots: Bots;
  onBack: (() => void) | undefined;
  actions?: ReactNode;
  /** What it is, where its category does not say. */
  kind?: ReactNode;
  /** When it is due. It stays in the header whatever is scrolled. */
  due?: ReactNode;
  /** What else there is to say of it, under the title. */
  facts?: ReactNode;
  /** The way to the report it belongs to. */
  report?: ReactNode;
  children: ReactNode;
  /** What was said about it, on top of the reply box. */
  talk?: ReactNode;
  /** A card that takes the room left between what the entry says and the reply box. */
  card?: ReactNode;
  reply?: ReactNode;
}) {
  const { entry } = props;
  const kinds = useInboxKinds();
  const { away, onScrollCapture } = useTitleScrolledAway();
  const about = (
    <>
      <header className="flex flex-col gap-1.5">
        <h2
          data-inbox-title
          dir="auto"
          className="text-xl leading-7 font-medium tracking-tight text-balance wrap-anywhere"
        >
          {entry.title}
        </h2>
        {props.facts && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground empty:hidden">
            {props.facts}
          </div>
        )}
      </header>
      {props.children}
    </>
  );
  return (
    <section aria-label={entry.title} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <InboxReaderTop
        onBack={props.onBack}
        wide={Boolean(props.card)}
        crumbs={
          <>
            <InboxSourceCrumbs
              entry={entry}
              bots={props.bots}
              last={!away && !props.report}
              titled={away}
            />
            {!away && props.report}
          </>
        }
        title={away ? entry.title : null}
        facts={
          <>
            {/* Beside the title there is only room for the time. */}
            {!away && (
              <span className="hidden items-center gap-1.5 @lg/reader:flex">
                {props.kind ?? (
                  <>
                    <InboxKindIcon
                      of={{ ...entry, category: entry.category ?? "decision" }}
                      className="size-3.5"
                    />
                    {kinds(entry.category ?? "")}
                  </>
                )}
              </span>
            )}
            {props.due}
          </>
        }
        actions={props.actions}
      />
      <div
        data-inbox-page
        className="flex min-h-0 flex-1 flex-col"
        onScrollCapture={onScrollCapture}
      >
        {props.card ? (
          <>
            {/* On a short window the page scrolls, and the card keeps the height to be used. */}
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="flex h-full min-h-110 flex-col gap-3 px-4 pt-1 pb-3 sm:px-5">
                <div className="flex max-h-2/5 shrink-0 flex-col gap-1 overflow-y-auto">
                  {about}
                </div>
                {props.card}
              </div>
            </div>
            <div className="shrink-0 px-4 pb-4 sm:px-5 *:data-[slot=composer-shell]:max-w-none">
              <InboxReaderUndo />
              {props.talk}
              {props.reply}
            </div>
          </>
        ) : (
          <>
            {/* As tall as what it holds, so the box follows the text and is only held at the bottom of
                the window by text that is taller. */}
            <ScrollArea
              className="h-auto min-h-0 flex-initial"
              observeContent
              scrollFade
              scrollFadePadding={false}
            >
              <div data-inbox-about className={`${INBOX_LANE} pt-1 pb-5`}>
                {about}
              </div>
            </ScrollArea>
            {props.reply && (
              <div data-inbox-reply className={`${INBOX_LANE} shrink-0 pt-2 pb-4 sm:pb-5`}>
                <InboxReaderUndo />
                {props.talk}
                {props.reply}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function InboxItemFacts(props: {
  /** Left out where the header says it. */
  due?: string | undefined;
  facts: Pick<ForkInboxFacts, "afterDue" | "waiting" | "quick"> | undefined;
  nowMs: number;
  expired?: boolean;
}) {
  const gt = useGT();
  const { due, facts, nowMs } = props;
  if (!due && !facts?.afterDue && !facts?.waiting && !facts?.quick) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-5 gap-y-1">
      {(due || facts?.afterDue) && (
        <span className="inline-flex flex-wrap items-center gap-x-2">
          {due && <InboxDue full due={due} nowMs={nowMs} expired={props.expired === true} />}
          {facts?.afterDue && <span className="text-muted-foreground">{facts.afterDue}</span>}
        </span>
      )}
      {facts?.waiting && <InboxWaiting full waiting={facts.waiting} />}
      {facts?.quick && (
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <InboxQuick />
          {gt`Quick`}
        </span>
      )}
    </span>
  );
}

export function InboxProse(props: { text: string; threadRef: ScopedThreadRef }) {
  const cwd = useThreadCwd(props.threadRef);
  return (
    <ChatMarkdown
      text={props.text}
      cwd={cwd}
      threadRef={props.threadRef}
      renderInsights
      previewMarkdownFences
      lineBreaks={shouldPreserveAssistantLineBreaks(props.text)}
    />
  );
}

/** Leads to the bot's thread, to where this was asked. */
function chatLink(entry: ForkInboxEntry | ForkInboxHistoryEntry, itemId: string) {
  const threadRef = inboxThreadRef(entry);
  // A reported item was never a message. Its thread opens where the bot last spoke.
  const placed = !("reported" in entry && entry.reported);
  return (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(threadRef)}
      onClick={() => {
        if (placed) showInChat(threadRef, itemId);
      }}
    />
  );
}

/** Opens the bot's thread where this was asked, or at `itemId`, what the bot did about it. */
export function ShowInChat(props: {
  entry: ForkInboxEntry | ForkInboxHistoryEntry;
  itemId: string;
  children?: ReactNode;
}) {
  const gt = useGT();
  return (
    <Button size="xs" variant="ghost-muted" render={chatLink(props.entry, props.itemId)}>
      {props.children ? null : <ArrowUpRightIcon />}
      {props.children ?? gt`Show in chat`}
      {props.children ? <ArrowUpRightIcon /> : null}
    </Button>
  );
}

function HistoryLine(props: { at: string; by: string; end?: ReactNode; children: ReactNode }) {
  return (
    <li className="gap-x-3 sm:grid sm:grid-cols-[11rem_8rem_minmax(0,1fr)]">
      <span className="text-muted-foreground tabular-nums max-sm:me-2">{props.at}</span>
      <span className="truncate">{props.by}</span>
      <span className="flex flex-wrap items-center justify-between gap-x-2">
        <span dir="auto" className="min-w-0 wrap-anywhere">
          {props.children}
        </span>
        {props.end}
      </span>
    </li>
  );
}

export interface InboxItemProps {
  entry: ForkInboxEntry;
  detail: ForkInboxItemResult | null;
  bots: Bots;
  nowMs: number;
  actions: InboxActions;
  onBack: (() => void) | undefined;
  /** The entry left the list by the user's hand. */
  onClosed: (entry: ForkInboxEntry) => void;
  notice?: ReactNode;
  report?: ReactNode;
}

/** Leads from a question to the report that names it, after its bot. */
export function InboxReportLink(props: { report: string; onOpen: () => void }) {
  return (
    <>
      <InboxCrumbSlash />
      <WorkspaceBreadcrumbItem className="shrink">
        <button type="button" onClick={props.onOpen} className={`${CRUMB_LINK} cursor-pointer`}>
          <FileTextIcon aria-hidden className="size-3.5 shrink-0" />
          <WorkspaceBreadcrumbText dir="auto">{props.report}</WorkspaceBreadcrumbText>
        </button>
      </WorkspaceBreadcrumbItem>
    </>
  );
}

export function InboxItem(props: InboxItemProps) {
  const { entry, detail } = props;
  const item = detail?.item;
  useInboxSeen(entry, props.actions);
  if (entry.type === "wait") return <OtherItem {...props} item={null} />;
  if (!detail) return <LoadingItem {...props} />;
  if (item?.type === "user_input_request")
    return item.status === "waiting" ? (
      <QuestionItem key={item.requestId} {...props} detail={detail} item={item} />
    ) : (
      <ClosedItem {...props} item={item} whileOpen />
    );
  if (item?.type === "comma_draft" && item.forkSettledAs)
    return <SettledDraft {...props} item={item} />;
  if (item?.type === "comma_draft" || item?.type === "secret_request")
    return <OtherItem key={item.id} {...props} item={item} />;
  return <GoneItem {...props} />;
}

function LoadingItem({ entry, bots, onBack }: InboxItemProps) {
  return (
    <InboxFrame entry={entry} bots={bots} onBack={onBack}>
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-28 w-full" />
    </InboxFrame>
  );
}

function GoneItem({ entry, bots, onBack }: InboxItemProps) {
  const gt = useGT();
  return (
    <InboxFrame entry={entry} bots={bots} onBack={onBack}>
      <p role="status" className="text-sm text-muted-foreground">
        {gt`This is no longer open. ${{ bot: bots.name(forkInboxBotKey(entry)) }} changed or closed it.`}
      </p>
    </InboxFrame>
  );
}

/** Snooze, and a menu with the rest. The same, in the same place, on every entry. */
function ItemActions(props: {
  entry: ForkInboxEntry;
  disabled: boolean;
  onSnooze?: ((until: string | null) => void) | undefined;
  onTakeBack?: (() => void) | undefined;
  onThread?: (() => Promise<boolean>) | undefined;
  onDismiss?: (() => void) | undefined;
  /** The message that asked, where no card has a link to it. */
  askedIn?: string | undefined;
  /** What the user thinks of being asked this. Left out on a password or a sign-in. */
  onFeedback?: InboxActions["giveFeedback"] | undefined;
}) {
  const gt = useGT();
  const [starting, setStarting] = useState(false);
  const { onSnooze, onTakeBack, onThread, onDismiss } = props;
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {props.onFeedback && (
        <EntryThumb entry={props.entry} disabled={props.disabled} onGive={props.onFeedback} />
      )}
      {onSnooze && props.entry.snoozedUntil && (
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={props.disabled}
          onClick={() => onSnooze(null)}
        >
          <AlarmClockOffIcon />
          {gt({ context: "verb, end a snooze now" })`Wake`}
        </Button>
      )}
      {onSnooze && !props.entry.snoozedUntil && (
        <SnoozeMenu
          compact
          environmentId={props.entry.environmentId}
          disabled={props.disabled}
          snooze={onSnooze}
        />
      )}
      {(onTakeBack || onThread || onDismiss) && (
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`More actions`}
                title={gt`More actions`}
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            {props.askedIn && (
              <MenuItem render={chatLink(props.entry, props.askedIn)}>
                <ArrowUpRightIcon />
                {gt`Show in chat`}
              </MenuItem>
            )}
            {onTakeBack && (
              <MenuItem onClick={onTakeBack}>
                <Undo2Icon />
                {gt`Take back`}
              </MenuItem>
            )}
            {onThread && (
              <MenuItem
                disabled={props.disabled || starting}
                onClick={() => {
                  setStarting(true);
                  void onThread().finally(() => setStarting(false));
                }}
              >
                <MessageSquarePlusIcon />
                {gt`Start thread`}
              </MenuItem>
            )}
            {canShowForkInboxEntry(props.entry) && (
              <MenuItem
                disabled={props.disabled}
                onClick={() => pickForkShowingThread(props.entry)}
              >
                <MessageSquareShareIcon />
                {gt`Bring into a thread…`}
              </MenuItem>
            )}
            {onDismiss && (
              <MenuItem disabled={props.disabled} onClick={onDismiss}>
                <XIcon />
                {gt`Dismiss`}
              </MenuItem>
            )}
          </MenuPopup>
        </Menu>
      )}
    </div>
  );
}

export function ItemError({ entry }: { entry: ForkInboxEntry }) {
  const error = useAtomValue(inboxSession.stateAtom, (state) =>
    state.errors.get(forkInboxVersionId(entry)),
  );
  return error ? (
    <p role="alert" className="text-sm text-destructive-foreground">
      {error}
    </p>
  ) : null;
}

/** A decision, a task or a sign-in: everything answered on a request. */
function QuestionItem(
  props: InboxItemProps & { detail: ForkInboxItemResult; item: ForkInboxQuestionItem },
) {
  const { entry, item, detail, bots, actions, nowMs } = props;
  const gt = useGT();
  const m = useMessages();
  const threadRef = inboxThreadRef(entry);
  const bot = bots.name(forkInboxBotKey(entry));
  const { requestId } = item;
  const thread = useThreadShell(threadRef);
  const question = useInboxQuestion({
    entry,
    item,
    detail,
    actions,
    onClosed: props.onClosed,
  });
  const { single, facts, request, cwd, files, outcome, onReplyBox } = question;
  const { answerable, type, finish, draftKey } = question;
  const { exchange, talks, canOperate } = question;
  const task = single?.forkTask === true && !single.forkSignInInstanceId;
  const ownThread = isForkInboxThreadSource(entry.botId);
  const context = single?.forkContext
    ? task
      ? withoutForkFacts(single.forkContext, facts?.facts)
      : single.forkContext
    : (detail.context ?? []).join("\n\n");
  const calendar = task ? null : forkQuestionCalendar(single);
  const times = useForkTimes(entry, item);
  const invite = single?.forkInvite;
  const { accepts } = question;
  // Most of a big picture would lie behind the answers that are about it.
  const isLow = useMediaQuery("(max-width: 559px), (max-height: 719px)");
  const hasTiles = isLow && facts?.pullRequest !== undefined && Boolean(facts.media?.length);
  const Media = hasTiles ? InboxMediaTiles : InboxMedia;
  const [tiles, setTiles] = useState<HTMLElement | null>(null);
  // Small as they are, they still have to be seen, so the answers give way.
  usePageRoom(hasTiles ? tiles : null);
  const clash = single?.forkClash;
  const isWaiting = exchange.workingSince !== null;
  const progress = forkInviteProgress(
    { talk: item.forkTalk, accepts, bot, revision: single?.forkRevision },
    m,
  );
  // A card has the picture beside it.
  const { text, picture } = onReplyBox
    ? { text: context, picture: null }
    : splitForkInboxPicture(context);
  const answersHere =
    talks ||
    (request.responseCapability !== "not_resumable" && (onReplyBox || takesReply(request)));
  const chat = <ShowInChat entry={entry} itemId={item.id} />;
  const stopped = request.responseCapability === "not_resumable" && (
    <p className="text-sm text-muted-foreground">
      {gt`This question can no longer be answered here. Open the thread.`}
    </p>
  );

  return (
    <InboxFrame
      entry={entry}
      bots={bots}
      onBack={props.onBack}
      report={props.report}
      facts={
        <>
          {calendar && (
            <span className="inline-flex items-center gap-1.5">
              <ClockIcon aria-hidden className="size-3.5" />
              {gt`${{ count: calendar.minutes }} min`}
            </span>
          )}
          {invite && <InviteFacts invite={invite} nowMs={nowMs} />}
          <InboxItemFacts facts={facts} nowMs={nowMs} />
        </>
      }
      due={single?.forkReportDue && <InboxDue full due={single.forkReportDue} nowMs={nowMs} />}
      card={
        calendar && (
          <InboxCalendar
            // Another version starts from its own times, on its own days.
            key={`times:${single?.id}`}
            calendar={calendar}
            times={times}
            nowMs={nowMs}
            disabled={!answerable}
            offer={
              <OfferTimes
                calendar={calendar}
                windows={times.windows}
                disabled={!answerable}
                lead={question.lead}
                onWrite={(windows, labels) => {
                  actions.offerTimes(entry, item, windows, labels);
                  props.onClosed(entry);
                }}
              />
            }
          />
        )
      }
      talk={
        <InboxTalk
          entry={entry}
          exchange={exchange}
          run={detail.talkRun}
          bots={bots}
          onEdit={(words) => single && type(single, words)}
        />
      }
      actions={
        <ItemActions
          entry={entry}
          askedIn={onReplyBox ? item.id : undefined}
          onFeedback={isForkAccessCard(item) ? undefined : actions.giveFeedback}
          disabled={!canOperate || request.responseCapability === "not_resumable"}
          onSnooze={
            single?.forkRevision
              ? (until) => {
                  void actions.snooze(entry, item, until);
                  if (until) props.onClosed(entry);
                }
              : undefined
          }
          onTakeBack={entry.startedThreadId ? () => void actions.takeBack(entry) : undefined}
          onThread={
            single?.forkRevision && thread && !entry.startedThreadId && !ownThread
              ? async () => {
                  const started = await actions.startThread(
                    entry,
                    item,
                    forkInboxThreadBrief(entry, bot, item),
                  );
                  if (started) props.onClosed(entry);
                  return started;
                }
              : undefined
          }
          onDismiss={() => {
            actions.dismiss(entry, item);
            props.onClosed(entry);
          }}
        />
      }
      reply={
        answersHere ? (
          <InboxQuestionReply entry={entry} question={question} bot={bot} />
        ) : (
          <MessageReply
            entry={entry}
            actions={actions}
            bot={bot}
            onSent={() => props.onClosed(entry)}
            choices={
              onReplyBox && <InboxQuestionPanel entry={entry} question={question} bot={bot} />
            }
          />
        )
      }
    >
      {props.notice}
      {text && <InboxProse text={text} threadRef={threadRef} />}
      <ForkPullRequestCard
        threadRef={threadRef}
        item={item}
        onClosed={() => props.onClosed(entry)}
      />
      <div ref={setTiles} className="contents">
        <Media
          key={`media:${single?.id}`}
          media={facts?.media}
          environmentId={entry.environmentId}
          threadRef={threadRef}
        />
      </div>
      {clash && (
        <InboxClash
          key={`clash:${single?.id}`}
          clash={clash}
          // While its bot has it, the answer that was given.
          pick={question.picked[0] ?? (isWaiting ? forkInvitePressed(item.forkTalk) : undefined)}
          progress={progress}
          nowMs={nowMs}
        />
      )}
      {invite && (
        <InboxInvite
          key={`invite:${single?.id}`}
          invite={invite}
          nowMs={nowMs}
          disabled={!answerable}
          lead={question.lead}
          progress={progress}
          isWaiting={isWaiting}
          accepts={accepts}
          onAccept={question.onAccept}
        />
      )}
      <ItemError entry={entry} />
      {!calendar && !onReplyBox && (
        <div
          className={
            picture ? "grid items-start gap-4 md:grid-cols-[16rem_minmax(0,1fr)]" : "contents"
          }
        >
          {picture && (
            <div className="[&_img]:rounded-xl [&_img]:outline [&_img]:-outline-offset-1 [&_img]:outline-border">
              <InboxProse text={picture} threadRef={threadRef} />
            </div>
          )}
          <ForkCardChromeContext value={false}>
            {single && (single.forkSignInInstanceId || (task && single.forkPreparedAction)) ? (
              <ForkAccessQuestion
                threadRef={threadRef}
                request={request}
                disabled={!answerable}
                place={{
                  titled: true,
                  page: true,
                  onDone: () => finish(true),
                  onDecline: () => {
                    actions.dismiss(entry, item);
                    props.onClosed(entry);
                  },
                }}
              />
            ) : task && single ? (
              <InboxTaskCard
                question={single}
                outcome={outcome}
                onOutcome={(value) => useInboxOutcomes.setState({ [draftKey]: value })}
                disabled={!answerable || files.blocked}
                onDone={() => finish(true)}
                onHandBack={() => finish(false)}
                footer={chat}
              />
            ) : single ? (
              <div className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-xs">
                <QuestionBody
                  attached
                  request={request}
                  disabled={!answerable}
                  context={undefined}
                  footer={chat}
                  questions={{
                    threadRef,
                    cwd,
                    supportsAttachments: question.supportsAttachments,
                    sending: new Set(),
                    conflict: null,
                    onSelect: () => false,
                    onDismiss: () => undefined,
                    onReply: () => undefined,
                    onAnswer: () => undefined,
                  }}
                />
              </div>
            ) : null}
            {task && single && (
              <ForkPriorDrafts
                inThread
                threadRef={threadRef}
                requestId={requestId}
                question={{ ...single, multiSelect: single.multiSelect ?? false }}
              />
            )}
          </ForkCardChromeContext>
        </div>
      )}
      {stopped}
    </InboxFrame>
  );
}

/** Stops the run that has the item. Known only once the server says which run that is. */
const stopOf = (
  { entry, actions }: Pick<InboxItemProps, "entry" | "actions">,
  detail: ForkInboxItemResult | null,
) => (detail?.talkRun ? () => void actions.stop(entry, detail.talkRun!) : undefined);

/** One box for the life of an item, so half a message survives a rewrite. */
export const messageDraftKey = (entry: ForkInboxSubject, about: ForkInboxTalkItem | null) =>
  `bot-item:${
    about
      ? forkInboxEntryId({ ...entry, key: about.forkTalk?.id ?? entry.key })
      : forkInboxVersionId(entry)
  }`;
export const editInboxMessage = (key: string, customAnswer: string) =>
  usePendingUserInputAnswers.setState({ [key]: { [key]: { customAnswer } } });

/** What is in the reply box of an entry that is not itself a question. */
function useMessageDraft(entry: ForkInboxSubject, about: ForkInboxTalkItem | null) {
  const threadRef = inboxThreadRef(entry);
  const draftKey = messageDraftKey(entry, about);
  const files = useForkAnswerFiles(threadRef, MESSAGE_ID, [draftKey]);
  const stored = usePendingUserInputAnswers((state) => state[draftKey] ?? NO_DRAFTS);
  const text = (stored as Record<string, { customAnswer?: string }>)[draftKey]?.customAnswer ?? "";
  const box = useInboxReplyBox(entry, about, text);
  const holdsUnsent = (text.trim() !== "" || !!files.counts[draftKey]) && !box.hidden;
  return { threadRef, draftKey, files, stored, text, box, holdsUnsent };
}

/** The reply box where the entry is not itself a question: it writes to the bot about it. */
export function MessageReply(props: {
  entry: ForkInboxSubject;
  actions: InboxActions;
  onSent?: () => void;
  bot: string;
  /** How the message names what it is about. */
  write?: (reply: string) => string;
  /** The item to go back and forth about, where the server keeps that. */
  about?: ForkInboxTalkItem | null;
  onStop?: (() => void) | undefined;
  /** Asks about an update, which keeps its own exchange. */
  ask?: (
    text: string,
    ready: () => Promise<ForkInboxPreparedReply | { readonly error: string }>,
    onLeave: () => void,
  ) => void;
  placeholder?: string;
  choices?: ReactNode;
}) {
  const { entry } = props;
  const about = props.about ?? null;
  const draft = useMessageDraft(entry, about);
  const { threadRef, draftKey, files, stored, text, box } = draft;
  const canOperate = useEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope);
  // The words stay in the box until they leave, where the entry stays open. Once is enough.
  const sending = useAtomValue(inboxSession.stateAtom, (state) =>
    state.pending.some(
      ({ kind, closes }) => kind === "reply" && closes.includes(forkInboxVersionId(entry)),
    ),
  );
  return (
    <InboxReply
      threadRef={threadRef}
      draftId={files.keys[0]!}
      bot={props.bot}
      value={box.value}
      onChange={(words) => editInboxMessage(draftKey, words)}
      ready={draft.holdsUnsent && !files.blocked}
      disabled={!canOperate || sending || box.locked}
      onStop={props.onStop}
      placeholder={props.placeholder}
      choices={props.choices}
      onSend={() => {
        const clear = () => {
          files.clear();
          usePendingUserInputAnswers.setState(
            (state) =>
              Object.fromEntries(Object.entries(state).filter(([key]) => key !== draftKey)),
            true,
          );
        };
        const prepare = async (words: string) => {
          const prepared = await files.prepare(draftKey, stored, { [draftKey]: words });
          if ("error" in prepared) return prepared;
          const said = prepared.answers[draftKey];
          return {
            text: typeof said === "string" ? said : words,
            attachments: prepared.attachmentsByQuestionId?.[draftKey] ?? [],
          };
        };
        const letGo = () => {
          const now = usePendingUserInputAnswers.getState()[draftKey]?.[draftKey];
          if (now?.customAnswer === text) clear();
        };
        if (props.ask) props.ask(text, () => prepare(text), letGo);
        else if (about) props.actions.say(entry, about, text, () => prepare(text), letGo);
        if (props.ask || about) {
          props.onSent?.();
          return;
        }
        const words = props.write ? props.write(text) : forkInboxReply(entry.title, text);
        props.actions.reply(entry, () => prepare(words), clear);
        props.onSent?.();
      }}
    />
  );
}

/** A message to send, a secret to enter, or work only the user can finish in the thread. */
function OtherItem(
  props: InboxItemProps & {
    item: ForkInboxDraftItem | ForkInboxSecretItem | null;
  },
) {
  const { entry, item, bots, actions, detail } = props;
  const gt = useGT();
  const kinds = useInboxKinds();
  const threadRef = inboxThreadRef(entry);
  const canOperate = useEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope);
  const bot = bots.name(forkInboxBotKey(entry));
  const draft = item?.type === "comma_draft" ? item : null;
  const repeatsDays = useRepeatsDays(detail?.days, draft?.forkContext);
  const open = draft === null || draft.draftStatus === "open";
  const secret = item?.type === "secret_request" && item.secretStatus === "pending" ? item : null;
  const subject = open ? (draft ?? secret) : null;
  const about = detail?.talks === true ? draft : null;
  const { holdsUnsent } = useMessageDraft(entry, about);
  const exchange = useInboxExchange(entry, draft);
  const working = exchange.workingSince !== null;
  const asks = open && !working ? draft?.forkQuestion : undefined;
  const unconfirmed = useUnconfirmedSend(entry);
  return (
    <InboxFrame
      entry={entry}
      kind={draft && !asks ? kinds(entry.category ?? "message") : undefined}
      bots={bots}
      onBack={props.onBack}
      facts={<InboxItemFacts facts={entry} nowMs={props.nowMs} />}
      due={entry.due && <InboxDue full due={entry.due} nowMs={props.nowMs} />}
      talk={
        draft && (
          <InboxTalk
            entry={entry}
            exchange={exchange}
            run={detail?.talkRun}
            bots={bots}
            onEdit={(words) => editInboxMessage(messageDraftKey(entry, about), words)}
          />
        )
      }
      actions={
        subject && (
          <ItemActions
            entry={entry}
            disabled={!canOperate}
            onSnooze={
              secret && accessRunsOut(secret, props.nowMs)
                ? undefined
                : (until) => {
                    void actions.snooze(entry, subject, until);
                    if (until) props.onClosed(entry);
                  }
            }
            onTakeBack={
              draft && entry.startedThreadId ? () => void actions.takeBack(entry) : undefined
            }
            askedIn={draft?.id}
            onFeedback={draft ? actions.giveFeedback : undefined}
            onThread={
              (draft && entry.startedThreadId) || isForkInboxThreadSource(entry.botId)
                ? undefined
                : async () => {
                    const started = await actions.startThread(
                      entry,
                      subject,
                      forkInboxThreadBrief(entry, bot, subject),
                    );
                    if (started && draft) props.onClosed(entry);
                    return started;
                  }
            }
            onDismiss={() => {
              actions.dismiss(entry, subject);
              props.onClosed(entry);
            }}
          />
        )
      }
      reply={
        <MessageReply
          entry={entry}
          actions={actions}
          bot={bot}
          about={about}
          onStop={stopOf(props, detail)}
          onSent={() => props.onClosed(entry)}
          {...(draft
            ? { write: (reply: string) => forkBotDraftClarificationMessage(draft, reply) }
            : {})}
        />
      }
    >
      {props.notice}
      {asks?.forkContext ? (
        <InboxProse text={asks.forkContext} threadRef={threadRef} />
      ) : (
        draft?.forkContext &&
        !repeatsDays && <InboxProse text={draft.forkContext} threadRef={threadRef} />
      )}
      <ItemError entry={entry} />
      {draft && asks ? (
        <DraftQuestion
          entry={entry}
          draft={draft}
          question={asks}
          disabled={!canOperate}
          onAnswer={(words) => {
            actions.say(entry, draft, words, { text: words, attachments: [] });
            props.onClosed(entry);
          }}
        />
      ) : draft ? (
        <>
          {detail?.days && <InboxDraftDays days={detail.days} nowMs={props.nowMs} />}
          <CommaDraftCard
            environmentId={entry.environmentId}
            item={draft}
            held={working}
            unconfirmed={unconfirmed}
            lead={forkItemLead({ isPicked: false, holdsUnsent })}
            onSend={(action) => {
              actions.sendDraft(entry, draft, action);
              props.onClosed(entry);
            }}
          />
        </>
      ) : item?.type === "secret_request" ? (
        <ForkCredentialCard environmentId={entry.environmentId} item={item} held={holdsUnsent} />
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-sm shadow-xs">
          <span className="min-w-0 flex-1">{gt`This waits for you in the bot's thread.`}</span>
          <Button
            size="sm"
            render={
              <Link to="/$environmentId/$threadId" params={buildThreadRouteParams(threadRef)} />
            }
          >
            {gt`Open thread`}
          </Button>
        </div>
      )}
    </InboxFrame>
  );
}

/** What a bot has to know before it can finish a draft. Its answer goes to the bot, not the draft. */
function DraftQuestion(props: {
  entry: ForkInboxEntry;
  draft: ForkInboxDraftItem;
  question: OrchestrationV2UserInputQuestion;
  disabled: boolean;
  onAnswer: (words: string) => void;
}) {
  const { draft, question, disabled } = props;
  const threadRef = inboxThreadRef(props.entry);
  const cwd = useThreadCwd(threadRef);
  const requestId = RuntimeRequestId.make(draft.id);
  const draftKey = userInputDraftKey(threadRef.environmentId, threadRef.threadId, requestId);
  const stored = usePendingUserInputAnswers((state) => state[draftKey] ?? NO_DRAFTS);
  const drafts = seedUserInputDraftAnswers([question], stored);
  const { forkSignInInstanceId: _none, ...asked } = question;
  return (
    <ForkCardChromeContext value={false}>
      <div className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-xs">
        <QuestionBody
          attached
          request={{
            requestId,
            createdAt: props.entry.createdAt,
            questions: [{ ...asked, multiSelect: question.multiSelect ?? false }],
            responseMode: "message",
            responseCapability: "message",
            dismissible: false,
          }}
          disabled={disabled}
          context={undefined}
          questions={{
            threadRef,
            cwd,
            supportsAttachments: false,
            sending: new Set(),
            conflict: null,
            onSelect: (_, id, value) => {
              if (id !== question.id) return false;
              const next = togglePendingUserInputOptionSelection(question, drafts[id], value);
              usePendingUserInputAnswers.setState({ [draftKey]: { [id]: next ?? {} } });
              return true;
            },
            onDismiss: () => undefined,
            onReply: () => undefined,
            onAnswer: () => {
              const answer = buildPendingUserInputAnswers([question], drafts)?.[question.id];
              const words = Array.isArray(answer) ? answer.join(", ") : answer;
              if (disabled || typeof words !== "string" || !words.trim()) return;
              usePendingUserInputAnswers.setState({ [draftKey]: {} });
              props.onAnswer(words);
            },
          }}
        />
      </div>
    </ForkCardChromeContext>
  );
}

/** More or less like this on a request, open or from the history. */
function EntryThumb(props: {
  entry: ForkInboxEntry | ForkInboxHistoryEntry;
  disabled: boolean;
  onGive: InboxActions["giveFeedback"];
}) {
  const { entry, onGive } = props;
  const m = useMessages();
  if (!takesForkFeedback(entry)) return null;
  return (
    <ItemThumb
      key={forkInboxEntryId(entry)}
      given={entry.feedback}
      reasons={forkRequestReasons(m)}
      disabled={props.disabled}
      keys
      onGive={async (given) => {
        // Z is this one's now, not the update's before it.
        setInboxUpdateDone(null);
        const saved = await onGive(entry, given);
        if ("outcome" in entry) refreshForkInboxHistory(entry.environmentId);
        return saved;
      }}
    />
  );
}

/** How its bot read the words that closed an item, and the way back. */
function SettledAs(props: {
  entry: ForkInboxEntry | ForkInboxHistoryEntry;
  item: ForkInboxTalkItem;
  actions: InboxActions;
}) {
  const { entry, item } = props;
  const gt = useGT();
  const [undoing, setUndoing] = useState(false);
  const canOperate = useEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope);
  // A press was no reading of theirs, and what it did in the calendar an Undo here does not take back.
  const pressed = forkInvitePressed(item.forkTalk) !== undefined;
  return (
    <div className="flex items-start gap-2 border-b px-4 py-3 text-sm">
      <CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success-foreground" />
      <span className="flex min-w-0 flex-1 flex-wrap gap-x-2">
        {!pressed && (
          <span className="text-muted-foreground">{gt({
            context: "followed by how the bot understood the user",
          })`Settled as`}</span>
        )}
        <span dir="auto" className="min-w-0 font-medium wrap-anywhere">
          {item.forkSettledAs}
        </span>
      </span>
      {!pressed && (
        <Button
          size="xs"
          variant="outline"
          disabled={!canOperate || undoing}
          onClick={() => {
            setUndoing(true);
            void props.actions.undoSettled(entry, item).finally(() => setUndoing(false));
          }}
        >
          <Undo2Icon />
          {gt`Undo`}
        </Button>
      )}
    </div>
  );
}

/** A draft that was settled without sending it. It stays in Comma as it was. */
export function SettledDraft(props: {
  entry: ForkInboxEntry | ForkInboxHistoryEntry;
  item: ForkInboxDraftItem;
  bots: Bots;
  actions: InboxActions;
  onBack: (() => void) | undefined;
}) {
  const canOperate = useEnvironmentScope(props.entry.environmentId, AuthOrchestrationOperateScope);
  const { entry, item, bots } = props;
  const gt = useGT();
  const threadRef = inboxThreadRef(entry);
  const exchange = useInboxExchange(entry, item);
  return (
    <InboxFrame
      entry={entry}
      bots={bots}
      onBack={props.onBack}
      actions={
        <EntryThumb entry={entry} disabled={!canOperate} onGive={props.actions.giveFeedback} />
      }
      talk={
        <InboxTalk
          entry={entry}
          exchange={exchange}
          run={undefined}
          bots={bots}
          onEdit={(words) => editInboxMessage(messageDraftKey(entry, item), words)}
        />
      }
      reply={
        <MessageReply
          entry={entry}
          actions={props.actions}
          bot={bots.name(forkInboxBotKey(entry))}
          about={item}
        />
      }
    >
      {item.forkContext && <InboxProse text={item.forkContext} threadRef={threadRef} />}
      <div className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-xs">
        <SettledAs entry={entry} item={item} actions={props.actions} />
        <div className="flex flex-col gap-1.5 px-4 py-3 text-sm text-muted-foreground">
          <div className="flex items-center gap-2">
            <InboxKindIcon of={{ category: "message", via: item.platform }} />
            <span className="min-w-0 flex-1 truncate">{item.recipientName}</span>
            <span className="shrink-0">{gt`Not sent`}</span>
          </div>
          <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
            {item.text}
          </p>
        </div>
      </div>
    </InboxFrame>
  );
}

/** What was asked, with what was chosen marked, or how the user's words settled it. */
export function ClosedCard(props: {
  entry: ForkInboxEntry | ForkInboxHistoryEntry;
  item: ForkInboxQuestionItem;
  chosen: readonly string[];
  /** Answers that were typed rather than picked. */
  typed: readonly string[];
  actions: InboxActions;
  children?: ReactNode;
}) {
  const { entry, item, chosen, typed } = props;
  const question = item.questions[0];
  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border bg-card text-sm shadow-xs">
      {item.forkSettledAs && <SettledAs entry={entry} item={item} actions={props.actions} />}
      <div className="px-4 py-3">
        <h3 className="flex items-start gap-2 font-medium">
          {item.forkSettledAs ? null : item.status === "completed" ? (
            <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-success-foreground" />
          ) : (
            <CircleMinusIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          <span dir="auto" className="wrap-anywhere">
            {question?.question}
          </span>
        </h3>
        <ul className="mt-2 flex flex-col">
          {/* Times that were offered stand on their own, whatever was suggested. */}
          {(item.forkOffered ? [] : (question?.options ?? [])).map((option) => {
            const picked = chosen.includes(option.value ?? option.label);
            return (
              <li
                key={option.label}
                className={
                  picked
                    ? "-mx-1.5 flex items-center gap-2 rounded-lg bg-success/10 px-1.5 py-1.5 font-medium"
                    : "py-1.5 ps-6 text-muted-foreground"
                }
              >
                {picked && (
                  <CheckIcon aria-hidden className="size-4 shrink-0 text-success-foreground" />
                )}
                {recommendedOption(option).label}
              </li>
            );
          })}
          {typed.map((answer) => (
            <li key={answer} className="py-1.5 ps-6 font-medium whitespace-pre-wrap wrap-anywhere">
              {answer}
            </li>
          ))}
        </ul>
        {props.children}
        <div className="-mx-4 mt-3 -mb-3 border-t bg-muted/40 px-3 py-1.5">
          <ShowInChat entry={entry} itemId={item.id} />
        </div>
      </div>
    </div>
  );
}

/** What was typed for a question that was closed somewhere else in the meantime. */
function UnsentWords(props: {
  entry: ForkInboxEntry | ForkInboxHistoryEntry;
  item: ForkInboxQuestionItem;
  about: ForkInboxTalkItem | null;
}) {
  const { entry, item } = props;
  const threadRef = inboxThreadRef(entry);
  const { requestId } = item;
  const questionIds = item.questions.map(({ id }) => id);
  const key = userInputDraftKey(threadRef.environmentId, threadRef.threadId, requestId);
  const wasSent = useSentAnswers((sent) => sent[key] === true);
  const from = useForkAnswerFiles(threadRef, requestId, questionIds).keys;
  const messageKey = messageDraftKey(entry, props.about);
  const [to] = useForkAnswerFiles(threadRef, MESSAGE_ID, [messageKey]).keys;
  if (wasSent) return null;
  return (
    <ForkUnsentReply
      threadRef={threadRef}
      requestId={requestId}
      onMove={() => {
        const drafts = usePendingUserInputAnswers.getState();
        const words = [
          drafts[messageKey]?.[messageKey]?.customAnswer,
          ...Object.values(drafts[key] ?? {}).map(({ customAnswer }) => customAnswer),
        ];
        editInboxMessage(messageKey, words.filter((said) => said?.trim()).join("\n\n"));
        for (const files of from) moveDraftAttachments(files, to!);
        discardReply(threadRef, requestId);
      }}
    />
  );
}

/** A request that is over: how it ended, and what was chosen. */
export function ClosedItem(props: {
  entry: ForkInboxEntry | ForkInboxHistoryEntry;
  item: ForkInboxQuestionItem;
  bots: Bots;
  nowMs: number;
  actions: InboxActions;
  onBack: (() => void) | undefined;
  report?: ReactNode;
  /** It was open here, so the user may have been writing about it. */
  whileOpen?: boolean;
}) {
  const { entry, item, bots } = props;
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const threadRef = inboxThreadRef(entry);
  const [undoing, setUndoing] = useState(false);
  const canOperate = useEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope);
  const bot = bots.name(forkInboxBotKey(entry));
  const question = item.questions[0];
  const exchange = useInboxExchange(entry, item);
  const talked = item.forkTalk ? item : null;
  const stamp = (iso: string) => formatDayAwareTimestamp(iso, timestampFormat);
  const { chosen, typed, ending, canTakeBack } = forkInboxClosing(item, {
    bot,
    fromHistory: "outcome" in entry,
    m: useMessages(),
    clock: useCalendarWords(),
  });
  return (
    <InboxFrame
      entry={entry}
      bots={bots}
      onBack={props.onBack}
      report={props.report}
      actions={
        <>
          {canTakeBack && (
            <Button
              size="xs"
              variant="outline"
              disabled={!canOperate || undoing}
              onClick={() => {
                setUndoing(true);
                void props.actions.takeBackAnswer(entry, item).finally(() => setUndoing(false));
              }}
            >
              <Undo2Icon />
              {gt`Undo`}
            </Button>
          )}
          {!isForkAccessCard(item) && (
            <EntryThumb entry={entry} disabled={!canOperate} onGive={props.actions.giveFeedback} />
          )}
        </>
      }
      talk={
        <InboxTalk
          entry={entry}
          exchange={exchange}
          run={undefined}
          bots={bots}
          onEdit={(words) => editInboxMessage(messageDraftKey(entry, talked), words)}
        />
      }
      reply={
        <>
          {props.whileOpen && <UnsentWords entry={entry} item={item} about={talked} />}
          <MessageReply entry={entry} actions={props.actions} bot={bot} about={talked} />
        </>
      }
      due={
        item.forkExpired &&
        question?.forkReportDue && (
          <InboxDue full expired due={question.forkReportDue} nowMs={props.nowMs} />
        )
      }
      facts={
        item.forkExpired ? <InboxItemFacts facts={question?.forkFacts} nowMs={props.nowMs} /> : null
      }
    >
      {question?.forkContext && <InboxProse text={question.forkContext} threadRef={threadRef} />}
      <InboxMedia
        media={question?.forkFacts?.media}
        environmentId={entry.environmentId}
        threadRef={threadRef}
      />
      <ForkPullRequestCard threadRef={threadRef} item={item} />
      <ClosedCard entry={entry} item={item} chosen={chosen} typed={typed} actions={props.actions}>
        <div className="mt-2 border-t pt-2.5">
          <ol className="flex flex-col gap-1.5 text-sm">
            {ending && (
              <HistoryLine at={stamp(ending.at)} by={ending.by}>
                {ending.text}
              </HistoryLine>
            )}
            {item.forkWork && (
              <HistoryLine
                at={stamp(item.forkWork.at)}
                by={bot}
                end={
                  <ShowInChat entry={entry} itemId={item.forkWork.itemId}>
                    {gt`Open work`}
                  </ShowInChat>
                }
              >
                {item.forkWork.summary}
              </HistoryLine>
            )}
            {item.forkReopenedAs && (
              <HistoryLine
                at={stamp(DateTime.formatIso(item.updatedAt))}
                by={item.forkLanding?.broughtBack ? bot : gt`You`}
              >
                {item.forkLanding?.broughtBack
                  ? gt`Brought it back. Something changed after the approval.`
                  : gt`Took it back. It was asked again.`}
              </HistoryLine>
            )}
          </ol>
        </div>
      </ClosedCard>
    </InboxFrame>
  );
}

/** A closed draft from the history: the shipped card, which says how it went and can bring it back. */
export function ClosedDraft(props: {
  entry: ForkInboxHistoryEntry;
  item: ForkInboxDraftItem;
  bots: Bots;
  actions: InboxActions;
  onBack: (() => void) | undefined;
}) {
  const canOperate = useEnvironmentScope(props.entry.environmentId, AuthOrchestrationOperateScope);
  const { entry, item } = props;
  return (
    <InboxFrame
      entry={entry}
      bots={props.bots}
      onBack={props.onBack}
      actions={
        <EntryThumb entry={entry} disabled={!canOperate} onGive={props.actions.giveFeedback} />
      }
      reply={
        <MessageReply
          entry={entry}
          actions={props.actions}
          bot={props.bots.name(forkInboxBotKey(entry))}
        />
      }
    >
      {item.forkContext && <InboxProse text={item.forkContext} threadRef={inboxThreadRef(entry)} />}
      <CommaDraftCard environmentId={entry.environmentId} item={item} />
    </InboxFrame>
  );
}
