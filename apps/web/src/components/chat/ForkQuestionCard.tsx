import { ForkPullRequestCard } from "../inbox/ForkPullRequestCard";
import { forkInboxLabel, takesReply } from "@t3tools/client-runtime/state/thread-requests";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { useGT } from "gt-react";
import { ChevronDownIcon, CircleCheckIcon, CornerDownRightIcon } from "lucide-react";
import { use, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { useInboxBots } from "../../state/forkInbox";
import { InboxTalk } from "../inbox/InboxTalk";
import type { PendingUserInput } from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { BackgroundThreadContext } from "./backgroundThread";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { TimelineRowCtx } from "./timelineRowContext";
import { ForkInboxHistory } from "./ForkInboxHistory";
import { useForkInputColor } from "./forkInputColor";
import { ForkInboxJumps } from "./ForkInboxJump";
import { ForkInboxSignIn } from "./ForkInboxSignIn";
import { ForkQuestionSnooze } from "./ForkInboxSnooze";
import { snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import { ForkPriorDrafts, ForkUnsentReply } from "./ForkPriorDrafts";
import { ForkTaskActions } from "./ForkTaskActions";
import { ForkQuestionsContext, type ForkQuestions } from "./useForkQuestions";
import { usePendingUserInputDraft } from "./usePendingThreadRequests";

type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

/** An async question where it was asked. Open, it is a live card. Closed or snoozed, one line. */
export function ForkQuestionRow({ item, children }: { item: QuestionItem; children: ReactNode }) {
  const questions = use(ForkQuestionsContext);
  const request = questions?.inline.find((entry) => entry.requestId === item.requestId);
  const wakes =
    questions && request
      ? snoozedQuestionUntil(request.questions[0], Date.parse(questions.now))
      : null;
  const history = <ForkInboxHistory item={item}>{children}</ForkInboxHistory>;
  if (questions && request && !wakes)
    return (
      <ForkQuestionCard
        key={request.requestId}
        questions={questions}
        request={request}
        item={item}
      />
    );
  if (questions?.threadRef && request && wakes)
    return (
      <div className="flex min-w-0 items-start gap-3">
        <div className="min-w-0 flex-1">{history}</div>
        <div className="flex shrink-0 items-center gap-2 pt-1.5 text-xs text-muted-foreground">
          <ForkQuestionSnooze
            environmentId={questions.threadRef.environmentId}
            threadId={questions.threadRef.threadId}
            request={request}
            wake={{ now: questions.now, until: wakes }}
          />
        </div>
      </div>
    );
  return (
    <>
      {history}
      {item.forkLanding && questions?.threadRef && (
        <div className="ms-6 pb-3">
          <ForkPullRequestCard threadRef={questions.threadRef} item={item} />
        </div>
      )}
      {/* The composer already shows a reply it still holds. */}
      {questions?.threadRef &&
        !request &&
        questions.attached?.requestId !== item.requestId &&
        !questions.answers.isGone(item.requestId) && (
          <ForkUnsentReply
            threadRef={questions.threadRef}
            requestId={item.requestId}
            onMove={questions.onMoveToMessage}
          />
        )}
    </>
  );
}

function ForkQuestionCard({
  questions,
  request,
  item,
}: {
  questions: ForkQuestions;
  request: PendingUserInput;
  item: QuestionItem;
}) {
  const threadRef = questions.threadRef!;
  const question = request.questions[0]!;
  const background = use(BackgroundThreadContext);
  const timeline = use(TimelineRowCtx);
  const explained = use(ForkInboxJumps)?.passages.explained.has(request.requestId) ?? false;
  const attached = questions.attached?.requestId === request.requestId;
  const { answers } = questions;
  const responding = questions.sending.has(request.requestId);
  const exchange = answers.exchangeOf(request);
  const error = answers.errorOf(request);
  const disabled = !questions.canOperate || responding;
  const context = question.forkContext;
  const topic = forkInboxLabel(request);
  const attachFromClick = (event: MouseEvent<HTMLElement>) => {
    const { target, currentTarget } = event;
    if (
      attached ||
      responding ||
      !(target instanceof Element) ||
      !currentTarget.contains(target) ||
      target.closest("button, a, input, textarea, [role=button], [contenteditable]") ||
      currentTarget.ownerDocument.getSelection()?.isCollapsed === false
    )
      return;
    questions.onReply(request);
  };
  return (
    <div className="flex min-w-0 flex-col gap-3 pb-6">
      {context && !explained && (
        <div className="flex min-w-0 flex-col gap-1.5 px-1 pt-2 wrap-anywhere">
          {topic && topic !== question.question && (
            <h3 dir="auto" className="font-semibold text-foreground">
              {topic}
            </h3>
          )}
          <ChatMarkdown text={context} cwd={questions.cwd} threadRef={threadRef} lineBreaks />
        </div>
      )}
      <ForkPullRequestCard
        threadRef={threadRef}
        item={item}
        onToggle={() => timeline.onToggleWorkEntry(item.id)}
      />
      <div
        data-fork-question={request.requestId}
        data-attached={attached || undefined}
        className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-xs"
        onClick={attachFromClick}
      >
        <BackgroundThreadContext value={background || !attached}>
          <QuestionBody
            questions={questions}
            request={request}
            disabled={disabled}
            context={explained ? context : undefined}
            attached={attached}
            talk={
              <>
                {exchange.latest.length > 0 && (
                  <QuestionTalk questions={questions} request={request} item={item} />
                )}
                {error && (
                  <p role="alert" className="py-1 text-sm text-destructive-foreground">
                    {error}
                  </p>
                )}
              </>
            }
            status={
              responding && (
                <LeavingStatus
                  as={answers.isWithAgent(request) ? "reply" : answers.doneAs(request)}
                  held={answers.isHeld(request)}
                />
              )
            }
          />
        </BackgroundThreadContext>
      </div>
    </div>
  );
}

/** The question and its options, with everything that answers it. */
export function QuestionBody({
  questions,
  request,
  disabled,
  context,
  attached,
  footer,
  talk,
  status,
}: {
  questions: Pick<
    ForkQuestions,
    | "threadRef"
    | "cwd"
    | "supportsAttachments"
    | "sending"
    | "conflict"
    | "onSelect"
    | "onDismiss"
    | "onReply"
    | "onAnswer"
  >;
  request: PendingUserInput;
  disabled: boolean;
  context: string | undefined;
  attached: boolean;
  /** What a page around the card adds beside its answer button. */
  footer?: ReactNode;
  /** What was said about it, under its options. */
  talk?: ReactNode;
  /** Stands in for the buttons once it was dealt with. */
  status?: ReactNode;
}) {
  const gt = useGT();
  const threadRef = questions.threadRef!;
  const question = request.questions[0]!;
  const { activePendingProgress, activePendingDraftAnswers, activePendingResolvedAnswers } =
    usePendingUserInputDraft({
      environmentId: threadRef.environmentId,
      activeThreadId: threadRef.threadId,
      activePendingUserInput: request,
      supportsQuestionAttachments: questions.supportsAttachments,
    });
  const draft = activePendingDraftAnswers[question.id];
  const text = draft?.customAnswer?.trim() ?? "";
  const files = draft?.attachmentCount ?? 0;
  const ready = activePendingResolvedAnswers !== null && !draft?.attachmentsBlocked;
  const replyable = takesReply(request) && !question.forkSignInInstanceId;
  return (
    <>
      <ComposerPendingUserInputPanel
        forkInline
        forkReadingContext
        pendingUserInputs={[request]}
        cwd={questions.cwd}
        threadRef={threadRef}
        disabled={disabled}
        respondingRequestIds={[]}
        answers={activePendingDraftAnswers}
        questionIndex={activePendingProgress?.questionIndex ?? 0}
        onToggleOption={(questionId, value) => questions.onSelect(request, questionId, value)}
        onAdvance={() => {}}
        onDismiss={questions.onDismiss}
      />
      <div className="flex flex-col gap-2 px-4 pb-2 empty:hidden">
        {question.forkSignInInstanceId && (
          <ForkInboxSignIn
            threadRef={threadRef}
            requestId={request.requestId}
            questionId={question.id}
            instanceId={question.forkSignInInstanceId}
          />
        )}
        {context && <QuestionContext text={context} questions={questions} />}
        {!(attached && questions.conflict) && (
          <ForkPriorDrafts
            inThread
            threadRef={threadRef}
            requestId={request.requestId}
            question={question}
          />
        )}
        {talk}
      </div>
      {status ? (
        <div className="flex min-h-11 items-center border-t px-4 py-1.5">{status}</div>
      ) : question.forkSignInInstanceId ? null : (
        <div className="flex min-h-11 items-center gap-2 border-t px-3 py-1.5">
          {footer}
          {replyable && !attached && (
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={disabled}
              onClick={() => questions.onReply(request)}
              aria-label={gt`Reply to ${{ topic: forkInboxLabel(request) ?? "" }}`}
            >
              <CornerDownRightIcon />
              {gt`Reply`}
            </Button>
          )}
          {!attached && (text || files > 0) && (
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {[gt`Not sent`, text, files > 0 && gt`Files: ${{ count: files }}`]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
          <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            {question.forkTask ? (
              <ForkTaskActions
                reply={Boolean(text) || files > 0}
                size="xs"
                disabled={disabled || draft?.attachmentsBlocked === true}
                onSubmit={(done) =>
                  questions.onAnswer(request, {
                    requestId: request.requestId,
                    questionId: question.id,
                    done,
                  })
                }
              />
            ) : (
              <Button
                size="sm"
                variant={attached ? "default" : "outline"}
                disabled={disabled || !ready}
                onClick={() => questions.onAnswer(request)}
              >
                {gt({ context: "verb, sends the answer to a question" })`Answer`}
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** What the user did with the question, until the server has it or the agent is done. */
function LeavingStatus(props: { as: "answer" | "dismiss" | "reply" | null; held: boolean }) {
  const gt = useGT();
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground">
      {props.as !== "reply" && <CircleCheckIcon aria-hidden className="size-3.5" />}
      {props.held
        ? gt`Sends when reconnected`
        : props.as === "reply"
          ? gt`With the agent`
          : props.as === "dismiss"
            ? gt`Dismissed`
            : gt`Answered`}
    </span>
  );
}

/** The user's words about a question and what came of them, as the Inbox shows them. */
function QuestionTalk({
  questions,
  request,
  item,
}: {
  questions: ForkQuestions;
  request: PendingUserInput;
  item: QuestionItem;
}) {
  const bots = useInboxBots();
  const entry = questions.answers.entryOf(request);
  return (
    entry && (
      <InboxTalk
        entry={entry}
        item={item}
        exchange={questions.answers.exchangeOf(request)}
        run={undefined}
        bots={bots}
        onEdit={(words) => questions.onEditReply(request, words)}
      />
    )
  );
}

function QuestionContext({
  text,
  questions,
}: {
  text: string;
  questions: Pick<ForkQuestions, "cwd" | "threadRef">;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center gap-1 rounded py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => setOpen((current) => !current)}
      >
        {gt`Context`}
        <ChevronDownIcon aria-hidden className={cn("size-3.5", open && "rotate-180")} />
      </button>
      {open && (
        <ChatMarkdown
          text={text}
          cwd={questions.cwd}
          threadRef={questions.threadRef!}
          lineBreaks
          className="pt-1 pb-2 text-foreground/85 wrap-anywhere"
        />
      )}
    </div>
  );
}

/** Runs down the left of a question and of the message it follows. */
export function ForkQuestionMark({ rowId }: { rowId: string }) {
  const color = useForkInputColor();
  const questions = use(ForkQuestionsContext);
  const passages = use(ForkInboxJumps)?.passages;
  const requestId = passages?.requestByRow.get(rowId);
  if (!requestId || !questions?.awake.some((request) => request.requestId === requestId))
    return null;
  const attached = questions.attached?.requestId === requestId;
  return (
    <div
      aria-hidden
      data-fork-question-mark={requestId}
      className={cn(
        // List rows clip at their own box, so a lane without a margin to draw in gives up a strip.
        "pointer-events-none absolute top-0 start-[max(0px,(100%-var(--chat-content-max-width))/2-1rem)] w-0.5 bg-current",
        "[&+.chat-content-lane]:ms-[max(--spacing(2),(100%-var(--chat-content-max-width))/2)] [&+.chat-content-lane]:w-auto",
        // The question's own row ends in the gap that separates it from what follows.
        rowId === "item:" + requestId ? "bottom-8" : "bottom-0",
        attached ? color : "text-border",
      )}
    />
  );
}
