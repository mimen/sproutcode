import { splitChoice } from "@t3tools/client-runtime/state/fork-answering";
import { forkInboxLabel } from "@t3tools/client-runtime/state/thread-requests";
import { forkInboxHistory } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react";
import { BanIcon, CircleCheckIcon, CircleMinusIcon, CopyIcon, EllipsisIcon } from "lucide-react";
import { use, type ReactNode } from "react";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import type { PendingUserInput } from "../../session-logic";
import { readForkInboxRow, useInboxBots } from "../../state/forkInbox";
import ChatMarkdown from "../ChatMarkdown";
import { ForkPullRequestCard } from "../inbox/ForkPullRequestCard";
import { InboxKindIcon } from "../inbox/InboxFacts";
import { InboxTalk } from "../inbox/InboxTalk";
import { useInboxActions } from "../inbox/useInboxActions";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { asksForAccess, ForkAccessQuestion } from "./ForkAccessQuestion";
import { ForkFoldedContext } from "./ForkFoldedContext";
import { ForkRequestOptions } from "./ForkRequestOptions";
import { ForkInboxHistory } from "./ForkInboxHistory";
import { ForkInboxJump, ForkInboxWorkLink } from "./ForkInboxJump";
import { ForkQuestionSnooze, SnoozeMenu } from "./ForkInboxSnooze";
import { snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import { isReportedQuestion } from "./forkOpenedItems";
import { useForkInputColor } from "./forkInputColor";
import { isAnsweredOnCard, skipsChat } from "./forkRequestPlace";
import { ForkUnsentReply } from "./ForkPriorDrafts";
import { QuestionBody } from "./ForkQuestionBody";
import { TimelineRowCtx } from "./timelineRowContext";
import { type ForkQuestions, ForkQuestionsContext } from "./useForkQuestions";

type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

/** A request where it was asked: what it is about, and what became of it. */
export function ForkRequestRow({ item, children }: { item: QuestionItem; children: ReactNode }) {
  const questions = use(ForkQuestionsContext);
  const request = questions?.inline.find((entry) => entry.requestId === item.requestId) ?? null;
  const wakes =
    questions && request
      ? snoozedQuestionUntil(request.questions[0], Date.parse(questions.now))
      : null;
  if (!wakes && item.questions[0] && (request || item.questionAnswer))
    return (
      <Passage item={item} request={request} questions={questions}>
        {children}
      </Passage>
    );
  const history = <ForkInboxHistory item={item}>{children}</ForkInboxHistory>;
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
      <UnsentReply item={item} questions={questions} />
    </>
  );
}

/** What was typed for a request that closed elsewhere. The composer shows what it still holds. */
function UnsentReply(props: { item: QuestionItem; questions: ForkQuestions | null }) {
  const { item, questions } = props;
  return (
    questions?.threadRef &&
    questions.request?.requestId !== item.requestId &&
    !questions.answers.isGone(item.requestId) && (
      <ForkUnsentReply
        threadRef={questions.threadRef}
        requestId={item.requestId}
        onMove={questions.onMoveToMessage}
      />
    )
  );
}

function Passage({
  item,
  request,
  questions,
  children,
}: {
  item: QuestionItem;
  /** Null once the server has the answer. */
  request: PendingUserInput | null;
  questions: ForkQuestions | null;
  children: ReactNode;
}) {
  const gt = useGT();
  const openTone = useForkInputColor();
  const { threadRef, workspaceRoot, onToggleWorkEntry } = use(TimelineRowCtx);
  const question = item.questions[0]!;
  const record = forkInboxHistory(item);
  const listed = questions?.items.find(({ key }) => key === item.requestId);
  const left = request ? (questions?.answers.doneAs(request) ?? null) : "answer";
  const answer = record?.answer || (request && questions?.answers.answerOf(request)) || "";
  const isActive = questions?.current?.key === item.requestId;
  const title =
    listed?.entry.title ??
    question.forkFacts?.title ??
    (request && forkInboxLabel(request)) ??
    record?.topic ??
    question.question;
  const isShort = skipsChat(question);
  /** Its question and options are on the composer. */
  const isAttached = questions?.attached?.requestId === item.requestId;
  const showsOptions =
    request !== null &&
    questions?.canOperate === true &&
    !isAttached &&
    !isAnsweredOnCard(question) &&
    question.options.length > 0 &&
    request.responseCapability !== "not_resumable" &&
    !questions.answers.isLeaving(request);
  const tone =
    left === "answer" ? "text-success-foreground" : left ? "text-muted-foreground" : openTone;
  return (
    <section
      data-fork-request={item.requestId}
      data-active={isActive || undefined}
      className={cn("relative ms-1 ps-4", isShort ? "my-1.5" : "my-3")}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0.5 start-0 w-0.5 rounded-full bg-current",
          tone,
          !isActive && (left === "answer" ? "opacity-60" : "opacity-25"),
        )}
      />
      <div className="flex min-h-7 items-center gap-2">
        <h3
          className={cn(
            "flex min-w-0 flex-1 items-start gap-1.5 text-sm leading-5 font-medium",
            left || isActive ? tone : "text-foreground",
          )}
        >
          <span className="flex h-5 shrink-0 items-center">
            {left === "answer" ? (
              <CircleCheckIcon aria-hidden className="size-3.5" />
            ) : left ? (
              <CircleMinusIcon aria-hidden className="size-3.5" />
            ) : (
              <InboxKindIcon
                category={
                  listed?.entry.category ?? (question.forkFacts?.pullRequest ? "code" : "decision")
                }
                className="size-3.5"
              />
            )}
          </span>
          <span dir="auto" data-thread-find-text="true" className="min-w-0 wrap-anywhere">
            {title}
          </span>
        </h3>
        {left === "dismiss" && (
          <span className="shrink-0 text-xs text-muted-foreground">{gt`Dismissed`}</span>
        )}
        {isActive &&
          request &&
          !left &&
          questions?.canOperate &&
          !isAnsweredOnCard(question) &&
          // The composer has them beside a short one while it is open there.
          !(isShort && isAttached) && (
            <ForkRequestActions questions={questions} request={request} />
          )}
      </div>
      {request && !left && isShort && !isAttached && question.forkContext && (
        <p dir="auto" className="text-sm text-muted-foreground wrap-anywhere">
          {question.forkContext}
        </p>
      )}
      {!isShort && question.forkContext && (
        <ForkFoldedContext id={item.id} text={question.forkContext} isFoldable={!request}>
          <ChatMarkdown
            text={question.forkContext}
            cwd={questions?.cwd ?? workspaceRoot}
            threadRef={threadRef ?? undefined}
            lineBreaks
            className="tabular-nums"
          />
        </ForkFoldedContext>
      )}
      {threadRef && question.forkFacts?.pullRequest && (
        <div className="mt-2">
          <ForkPullRequestCard
            threadRef={threadRef}
            item={item}
            onToggle={() => {
              onToggleWorkEntry(item.id);
              questions?.release();
            }}
          />
        </div>
      )}
      {left === "answer" && answer && <Answer question={question} answer={answer} />}
      {!request && (
        <div className="flex flex-col gap-2 pt-1 text-sm text-muted-foreground empty:hidden">
          {children}
          {record?.work && (
            <ForkInboxWorkLink work={record.work} local={threadRef?.threadId === item.threadId} />
          )}
          <ForkInboxJump
            id={item.id}
            completedAt={item.completedAt && DateTime.formatIso(item.completedAt)}
          />
        </div>
      )}
      {request && questions && <Exchange questions={questions} request={request} item={item} />}
      {showsOptions && <ForkRequestOptions questions={questions} request={request} title={title} />}
      {request && questions?.threadRef && asksForAccess(question) && !left ? (
        <div className="mt-2">
          <ForkAccessQuestion
            threadRef={questions.threadRef}
            request={request}
            disabled={!questions.canOperate || questions.answers.isLeaving(request)}
            place={{
              titled: true,
              start: (
                <ForkQuestionSnooze
                  size="sm"
                  environmentId={questions.threadRef.environmentId}
                  threadId={questions.threadRef.threadId}
                  request={request}
                />
              ),
              onDecline: request.dismissible
                ? () => questions.onDismiss(request.requestId)
                : undefined,
              onDone: () =>
                questions.onAnswer(request, {
                  requestId: request.requestId,
                  questionId: question.id,
                  done: true,
                }),
            }}
          />
        </div>
      ) : request && questions?.threadRef && isAnsweredOnCard(question) && !left ? (
        <div className="mt-2 overflow-hidden rounded-2xl border bg-card shadow-xs">
          <QuestionBody
            questions={{ ...questions, onSelect: questions.onPick }}
            request={request}
            disabled={!questions.canOperate || questions.answers.isLeaving(request)}
            context={undefined}
            attached={questions.attached?.requestId === request.requestId}
          />
        </div>
      ) : null}
      {!request && <UnsentReply item={item} questions={questions} />}
    </section>
  );
}

/** What was picked, with the words that went out beside it, or what was typed in its place. */
function Answer(props: { question: QuestionItem["questions"][number]; answer: string }) {
  const gt = useGT();
  const said = splitChoice(props.question, props.answer);
  const values = props.question.options.map((option) => option.value ?? option.label);
  const picked = said.filter((one) => values.includes(one));
  const isChoice = picked.length > 0;
  const words = said.slice(picked.length).join("\n\n");
  return (
    <div data-thread-find-text="true" className="mt-2 flex flex-col gap-1 text-sm">
      <p>
        <span className="text-muted-foreground">{isChoice ? gt`You chose` : gt`You answered`}</span>{" "}
        {isChoice && (
          <span dir="auto" className="font-medium wrap-anywhere">
            {picked.join(", ")}
          </span>
        )}
      </p>
      {words && (
        <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
          {words}
        </p>
      )}
    </div>
  );
}

/** The user's words about a request and what came of them, as the Inbox shows them. */
function Exchange(props: {
  questions: ForkQuestions;
  request: PendingUserInput;
  item: QuestionItem;
}) {
  const { answers, onEditReply } = props.questions;
  const exchange = answers.exchangeOf(props.request);
  const error = answers.errorOf(props.request);
  return (
    <>
      {exchange.latest.length > 0 && (
        <div className="pt-3">
          <Talk
            {...props}
            exchange={exchange}
            onEdit={(words) => onEditReply(props.request, words)}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="pt-2 text-sm text-destructive-foreground">
          {error}
        </p>
      )}
    </>
  );
}

function Talk(props: {
  questions: ForkQuestions;
  request: PendingUserInput;
  item: QuestionItem;
  exchange: ReturnType<ForkQuestions["answers"]["exchangeOf"]>;
  onEdit: (words: string) => void;
}) {
  const bots = useInboxBots();
  const entry = props.questions.answers.entryOf(props.request);
  return (
    entry && (
      <InboxTalk
        entry={entry}
        item={props.item}
        exchange={props.exchange}
        run={undefined}
        bots={bots}
        onEdit={props.onEdit}
      />
    )
  );
}

/** What can be done with an open request besides answering it. */
export function ForkRequestActions(props: {
  questions: Pick<ForkQuestions, "threadRef" | "dismiss">;
  request: PendingUserInput;
}) {
  const gt = useGT();
  const { questions, request } = props;
  const { copyToClipboard } = useCopyToClipboard();
  const { threadRef } = questions;
  const actions = useInboxActions();
  if (!threadRef) return null;
  const row = readForkInboxRow({ ...threadRef, key: request.requestId });
  // Its bot's report has it, where it is put off by the bot's own id for it.
  const reported = row && "createdAt" in row && isReportedQuestion(row) ? row : null;
  return (
    <span className="-my-1 flex shrink-0 items-center">
      {reported ? (
        <SnoozeMenu
          compact
          environmentId={threadRef.environmentId}
          disabled={false}
          snooze={(until) => void actions.snooze(reported, null, until)}
        />
      ) : (
        <ForkQuestionSnooze
          compact
          environmentId={threadRef.environmentId}
          threadId={threadRef.threadId}
          request={request}
        />
      )}
      <Menu>
        <MenuTrigger
          render={
            <Button
              type="button"
              size="icon-sm"
              variant="ghost-muted"
              aria-label={gt`More request actions`}
            />
          }
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={() => void copyToClipboard(request.requestId, undefined)}>
            <CopyIcon />
            {gt`Copy ID`}
          </MenuItem>
          {request.dismissible && (
            <MenuItem onClick={() => questions.dismiss(request.requestId)}>
              <BanIcon />
              {gt`Dismiss`}
            </MenuItem>
          )}
        </MenuPopup>
      </Menu>
    </span>
  );
}
