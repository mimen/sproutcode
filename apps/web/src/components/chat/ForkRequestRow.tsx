import { forkAnswerOutcome, splitChoice } from "@t3tools/client-runtime/state/fork-answering";
import { forkInboxKind, forkInboxLabel } from "@t3tools/client-runtime/state/thread-requests";
import { forkInboxHistory } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react";
import {
  BanIcon,
  CircleCheckIcon,
  CircleMinusIcon,
  CopyIcon,
  EllipsisIcon,
  UnlinkIcon,
} from "lucide-react";
import { use, type ReactNode } from "react";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import type { PendingUserInput } from "../../session-logic";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { readForkInboxRow } from "../../state/forkInbox";
import { ForkPullRequestCard } from "../inbox/ForkPullRequestCard";
import { InboxKindIcon } from "../inbox/InboxFacts";
import { useInboxActions } from "../inbox/useInboxActions";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { asksForAccess, ForkAccessQuestion } from "./ForkAccessQuestion";
import { ForkQuestionSnooze, SnoozeMenu } from "./ForkInboxSnooze";
import { snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import { isReportedQuestion } from "./forkOpenedItems";
import { useForkInputColor } from "./forkInputColor";
import { isOnCard } from "./forkComposerRequests";
import { ForkRequestExchange } from "./ForkRequestExchange";
import { ForkRequestIcon } from "./ForkRequestIdentity";
import { ForkOpenLine, ForkRequestLine, ForkRequestProse } from "./ForkRequestLine";
import { ForkShownFrom } from "./ForkShownFrom";
import { ForkUnsentReply } from "./ForkPriorDrafts";
import { QuestionBody } from "./ForkQuestionBody";
import { TimelineRowCtx } from "./timelineRowContext";
import { type ForkQuestions, ForkQuestionsContext } from "./useForkQuestions";

type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

/** A request in the chat: a card while its buttons are on one, and one line otherwise. */
export function ForkRequestRow({ item, children }: { item: QuestionItem; children: ReactNode }) {
  const gt = useGT();
  const questions = use(ForkQuestionsContext);
  const { threadRef, onToggleWorkEntry, timestampFormat } = use(TimelineRowCtx);
  const now = `${useNowMinute()}Z`;
  const question = item.questions[0];
  const record = forkInboxHistory(item);
  if (!question) return null;
  const request = questions?.inline.find((entry) => entry.requestId === item.requestId) ?? null;
  const left = request && (questions?.answers.doneAs(request) ?? null);
  const wakes = questions && request ? snoozedQuestionUntil(question, Date.parse(now)) : null;
  if (questions && request && !left && !wakes && !isOnCard(question))
    return <OpenQuestion item={item} request={request} questions={questions} />;
  if (questions && request && !left && !wakes)
    return <OpenCard item={item} request={request} questions={questions} />;
  if (!record) return null;
  const sentTo = (questions && shownFrom(questions, item.requestId)) ?? undefined;

  const isOpen = item.status === "waiting" && !left;
  const isClosed = left === "dismiss" || item.status === "cancelled";
  const answer = isClosed
    ? ""
    : record.answer || (request && questions?.answers.answerOf(request)) || "";
  const status = isOpen
    ? gt`Open`
    : !isClosed
      ? gt`Answered`
      : record.reason
        ? gt`Withdrawn`
        : gt`Dismissed`;
  const line = (
    <ForkRequestLine
      id={item.id}
      icon={
        isOpen ? (
          <ForkRequestIcon kind={forkInboxKind({ questions: [question] })} className="size-4" />
        ) : isClosed ? (
          <CircleMinusIcon aria-hidden />
        ) : (
          <CircleCheckIcon aria-hidden className="text-success-foreground" />
        )
      }
      title={question.forkFacts?.title ?? record.topic ?? question.question}
      status={status}
      outcome={forkAnswerOutcome(question, answer) || status}
      question={question}
      sentTo={sentTo}
      whenOpen={
        threadRef && (
          <ForkPullRequestCard
            threadRef={sentTo ?? threadRef}
            item={item}
            onToggle={() => onToggleWorkEntry(item.id)}
          />
        )
      }
    >
      {record.reason && (
        <p data-thread-find-text="true" className="text-muted-foreground wrap-anywhere">
          {record.reason}
        </p>
      )}
      {answer && <Answer question={question} answer={answer} />}
      {!request && (
        <div className="flex flex-col gap-2 text-muted-foreground empty:hidden">
          {children}
          {item.completedAt && (
            <p className="text-xs tabular-nums">
              {[
                status,
                formatDayAwareTimestamp(DateTime.formatIso(item.completedAt), timestampFormat),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
      )}
    </ForkRequestLine>
  );
  return (
    <section data-fork-request={item.requestId} className="my-1">
      {questions?.threadRef && request && wakes ? (
        <div className="flex min-w-0 items-start gap-3">
          <div className="min-w-0 flex-1">{line}</div>
          <div className="flex shrink-0 items-center gap-2 pt-1.5 text-xs text-muted-foreground">
            <ForkQuestionSnooze
              environmentId={questions.threadRef.environmentId}
              threadId={item.threadId}
              request={request}
              wake={{ now, until: wakes }}
            />
          </div>
        </div>
      ) : (
        line
      )}
      {!request && <UnsentReply item={item} questions={questions} />}
    </section>
  );
}

/** An open question where it was asked. */
function OpenQuestion(props: {
  item: QuestionItem;
  request: PendingUserInput;
  questions: ForkQuestions;
}) {
  const gt = useGT();
  const { item, request, questions } = props;
  const listed = questions.items.find(({ key }) => key === item.requestId);
  const question = item.questions[0]!;
  const title = listed?.entry.title ?? question.forkFacts?.title ?? question.question;
  const from = shownFrom(questions, item.requestId);
  const isWithAgent = questions.answers.isWithAgent(request);
  return (
    <div className="my-1">
      <ForkOpenLine
        data-fork-request={item.requestId}
        status={isWithAgent ? gt`With the agent` : gt`Not answered yet`}
        isOnComposer={questions.current?.key === item.requestId && !questions.isShelved}
        onOpen={isWithAgent ? undefined : () => questions.onReply(request)}
        after={
          from && (
            <span className="pe-2">
              <ForkShownFrom threadRef={from} />
            </span>
          )
        }
      >
        <InboxKindIcon of={listed?.entry ?? { category: "decision" }} />
        <span
          dir="auto"
          data-thread-find-text="true"
          className="max-w-3/5 min-w-0 shrink-0 truncate font-medium"
        >
          {title}
        </span>
        <span dir="auto" className="min-w-0 flex-1 truncate text-muted-foreground">
          {question.question !== title && question.question}
        </span>
      </ForkOpenLine>
    </div>
  );
}

/** The thread that asked, for a request this one only shows. */
const shownFrom = ({ answers }: ForkQuestions, requestId: string) =>
  answers.isShown(requestId) ? answers.ownerOf(requestId) : null;

/** What was typed for a request that closed elsewhere. The composer shows what it still holds. */
export function UnsentReply(props: {
  item: Pick<QuestionItem, "requestId">;
  questions: ForkQuestions | null;
}) {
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

/** An open request that is answered in the chat, where its buttons are. */
function OpenCard({
  item,
  request,
  questions,
}: {
  item: QuestionItem;
  request: PendingUserInput;
  questions: ForkQuestions;
}) {
  const tone = useForkInputColor();
  const { threadRef } = questions;
  const question = item.questions[0]!;
  const listed = questions.items.find(({ key }) => key === item.requestId);
  const isActive = questions.current?.key === item.requestId;
  const disabled = !questions.canOperate || questions.answers.isLeaving(request);
  const from = shownFrom(questions, item.requestId);
  return (
    <section
      data-fork-request={item.requestId}
      data-active={isActive || undefined}
      className="relative my-3 ms-1 ps-4"
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0.5 start-0 w-0.5 rounded-full bg-current",
          tone,
          !isActive && "opacity-25",
        )}
      />
      <h3
        className={cn(
          "flex min-h-7 min-w-0 items-center gap-1.5 text-sm leading-5 font-medium",
          isActive ? tone : "text-foreground",
        )}
      >
        <InboxKindIcon of={listed?.entry ?? { category: "decision" }} className="size-3.5" />
        <span dir="auto" data-thread-find-text="true" className="min-w-0 wrap-anywhere">
          {listed?.entry.title ??
            question.forkFacts?.title ??
            forkInboxLabel(request) ??
            question.question}
        </span>
        {from && <ForkShownFrom threadRef={from} />}
      </h3>
      <ForkRequestProse text={question.forkContext} from={from ?? undefined} />
      <div className="flex flex-col gap-2 pt-3 empty:hidden">
        <ForkRequestExchange questions={questions} request={request} />
      </div>
      {threadRef && asksForAccess(question) ? (
        <div className="mt-2">
          <ForkAccessQuestion
            threadRef={threadRef}
            request={request}
            disabled={disabled}
            place={{
              titled: true,
              start: (
                <ForkQuestionSnooze
                  size="sm"
                  environmentId={threadRef.environmentId}
                  threadId={item.threadId}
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
      ) : (
        threadRef && (
          <div className="mt-2 overflow-hidden rounded-2xl border bg-card shadow-xs">
            <QuestionBody
              questions={{ ...questions, onSelect: questions.onPick }}
              request={request}
              disabled={disabled}
              context={undefined}
              attached={questions.attached?.requestId === request.requestId}
            />
          </div>
        )
      )}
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
    <div data-thread-find-text="true" className="flex flex-col gap-1">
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

/** What can be done with an open request besides answering it. */
export function ForkRequestActions(props: {
  questions: Pick<ForkQuestions, "threadRef" | "dismiss" | "answers">;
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
  const { answers } = questions;
  const isShown = answers.isShown(request.requestId);
  const shown =
    isShown || answers.itemOf(request).type === "comma_draft" ? answers.entryOf(request) : null;
  return (
    <span className="-my-1 flex shrink-0 items-center">
      {shown ? (
        <SnoozeMenu
          compact
          environmentId={shown.environmentId}
          disabled={false}
          snooze={(until) => void actions.snooze(shown, answers.itemOf(request), until)}
        />
      ) : reported ? (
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
          {isShown && (
            <MenuItem onClick={() => answers.remove(request)}>
              <UnlinkIcon />
              {gt`Remove from this thread`}
            </MenuItem>
          )}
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
