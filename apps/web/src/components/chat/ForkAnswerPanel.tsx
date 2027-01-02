import { isEditableEmailDraft } from "@t3tools/client-runtime/state/fork-bots";
import { sendsChoice } from "@t3tools/client-runtime/state/fork-answering";
import { isOnShelf } from "@t3tools/client-runtime/state/fork-answers";
import {
  forkItemLead,
  forkItemTopic,
  forkShipRepeats,
} from "@t3tools/client-runtime/state/fork-item";
import { normalizeSelectedOptionValues } from "@t3tools/client-runtime/state/pending-user-input";
import { forkInboxEntryId } from "@t3tools/client-runtime/state/fork-inbox-list";
import { withoutForkFacts } from "@t3tools/contracts/forkInboxFacts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { cn } from "../../lib/utils";
import type { PendingUserInput } from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { ForkPullRequestCard } from "../inbox/ForkPullRequestCard";
import { InboxMedia, InboxMediaTiles } from "../inbox/InboxMedia";
import { useThreadCwd } from "../inbox/useThreadCwd";
import { useRepeatsDays } from "../inbox/InboxDraftDays";
import { InboxKindIcon, useInboxKinds } from "../inbox/InboxFacts";
import { ItemActionButton, ItemActionHint } from "../inbox/ItemAction";
import { TaskFacts } from "../inbox/InboxTaskCard";
import { InboxNews } from "../inbox/InboxTalk";
import { useUnconfirmedSend } from "../inbox/useUnconfirmedSend";
import { Button } from "../ui/button";
import { DraftAppIcon, DraftTo } from "./CommaDraftRecipient";
import { CommaDraftCard } from "./CommaDraftCard";
import { ComposerBanner } from "./ComposerBanner";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { ForkAnswerUndo } from "./ForkAnswerUndo";
import { ForkAccessCard } from "./ForkAccessCard";
import { asksForAccess, ForkAccessQuestion } from "./ForkAccessQuestion";
import { takeFocusForAccess } from "./forkAccessFocus";
import { KeepFromComposer } from "./ForkAccessForm";
import { AccessOnComposer } from "./ForkAccessSurface";
import { ForkDraftBesideDays } from "./ForkDraftBesideDays";
import { ForkCalendarAnswer } from "./ForkCalendarAnswer";
import { useForkCardRoom } from "./forkCardRoom";
import { useForkInputColor } from "./forkInputColor";
import { ForkPriorDrafts } from "./ForkPriorDrafts";
import { ForkRequestExchange } from "./ForkRequestExchange";
import { ForkRequestActions } from "./ForkRequestRow";
import { ForkShownFrom } from "./ForkShownFrom";
import { type ForkQuestions, type ForkRequestItem } from "./useForkQuestions";
import { usePickInView } from "./usePickInView";
import { useReturnedNote } from "./useReturnedNote";
import { usePendingUserInputDraft } from "./usePendingThreadRequests";

type Questions = Omit<ForkQuestions, "onDismiss">;

/** The request the composer has open, on top of it: all there is to it, and the way around. */
export function ForkAnswerPanel({ questions: here }: { questions: Questions }) {
  const { current, request, isBlocked } = here;
  const { ownerOf, isShown, itemOf } = here.answers;
  // What another thread wrote names files of its own checkout.
  const other = request && isShown(request.requestId) ? ownerOf(request.requestId) : null;
  const cwd = useThreadCwd(other);
  const questions = other ? { ...here, cwd } : here;
  const undo = <ForkAnswerUndo />;
  // One that closed elsewhere stays while the composer holds words for it.
  const secret = current?.secret;
  // A password half typed stays, whatever else comes up.
  if ((isBlocked && !secret) || (!current && !request)) return <Bar>{undo}</Bar>;
  return (
    <Bar>
      <Header questions={questions} />
      {!questions.isShelved && (
        <>
          <Notice questions={questions} />
          {secret ? (
            <ThreadAccess key={secret.id} canOperate={questions.canOperate}>
              <ForkAccessCard
                environmentId={current.entry.environmentId}
                item={secret}
                visibility="local"
              />
            </ThreadAccess>
          ) : request && current?.onComposer && asksForAccess(request.questions[0]!) ? (
            <ThreadAccess key={request.questions[0]!.id} canOperate={questions.canOperate}>
              <ThreadSignIn questions={questions} request={request} />
            </ThreadAccess>
          ) : request && current?.onComposer && isMessage(itemOf(request)) ? (
            <ThreadDraft key={request.requestId} questions={questions} request={request} />
          ) : request && current?.onComposer && isAboutDays(request, questions) ? (
            <ThreadDays key={request.requestId} questions={questions} request={request} />
          ) : request && current?.onComposer && request.questions[0]!.forkTask ? (
            <ThreadTask
              key={request.questions[0]!.id}
              questions={questions}
              request={request}
              title={current.entry.title}
            />
          ) : request && current?.onComposer ? (
            <ForkAnswerQuestion
              key={request.questions[0]!.id}
              questions={questions}
              request={request}
              about={<About questions={questions} request={request} />}
              isNamed={forkShipRepeats(
                request.questions[0]!,
                `${current.topic} ${current.entry.title}`,
              )}
            />
          ) : (
            current && <Elsewhere item={current} />
          )}
        </>
      )}
      {undo}
    </Bar>
  );
}

/** What the user gives access with. Nothing typed in it ever reaches the reply box or its draft. */
function ThreadAccess({ canOperate, children }: { canOperate: boolean; children: ReactNode }) {
  const [content, setContent] = useState<HTMLElement | null>(null);
  const view = useOwnerWindow();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the card can open by itself over a reply box that has the cursor, and its field takes none before the user's rights are known
  useEffect(() => {
    if (canOperate) return takeFocusForAccess(view.document);
  }, [canOperate, view]);
  return (
    <ComposerBanner.Scroll
      data-fork-card-scroll
      className="max-h-[min(44rem,64dvh,var(--fork-card-room,100dvh))]"
      style={useForkCardRoom(content, true)}
    >
      <KeepFromComposer ref={setContent}>
        <AccessOnComposer value>{children}</AccessOnComposer>
      </KeepFromComposer>
    </ComposerBanner.Scroll>
  );
}

/** A sign-in to a provider, or a command the agent prepared for one. */
function ThreadSignIn({ questions, request }: { questions: Questions; request: PendingUserInput }) {
  const threadRef = questions.answers.ownerOf(request.requestId)!;
  return (
    <>
      <div className="px-4 pb-3 empty:hidden">
        <About questions={questions} request={request} />
      </div>
      <ForkAccessQuestion
        threadRef={threadRef}
        request={request}
        disabled={!questions.canOperate || questions.answers.isLeaving(request)}
        place={{
          titled: true,
          onDecline: request.dismissible ? () => questions.dismiss(request.requestId) : undefined,
          onDone: () =>
            questions.onAnswer(request, {
              requestId: request.requestId,
              questionId: request.questions[0]!.id,
              done: true,
            }),
        }}
      />
    </>
  );
}

/** Something only the user can do: what they need for it, and the button for when it is done. */
function ThreadTask({
  questions,
  request,
  title,
}: {
  questions: Questions;
  request: PendingUserInput;
  title: string;
}) {
  const gt = useGT();
  const question = request.questions[0]!;
  const lead = forkItemLead(useHolds(questions, request));
  const facts = question.forkFacts?.facts;
  return (
    <>
      <ForkAnswerQuestion
        questions={questions}
        request={request}
        isNamed={question.question === title}
        about={
          <>
            <About questions={questions} request={request} />
            {facts && (
              <dl className="flex flex-col gap-3 pt-3 empty:hidden">
                <TaskFacts facts={facts} />
              </dl>
            )}
          </>
        }
      />
      <div className="flex items-center justify-end gap-2 border-t px-4 py-2 text-sm">
        <ItemActionHint lead={lead} />
        <ItemActionButton
          lead={lead}
          disabled={
            !questions.canOperate ||
            questions.conflict !== null ||
            questions.answers.isLeaving(request)
          }
          onPress={() => questions.finishTask(request, questions.onAnswer)}
        >
          {gt`Mark done`}
          <CheckIcon aria-hidden />
        </ItemActionButton>
      </div>
    </>
  );
}

/** It is about the user's days, which only the opened request has. A thread names its kind. */
const isAboutDays = (request: PendingUserInput, { answers }: Questions) => {
  if (request.questions[0]?.forkFacts?.category !== "date") return false;
  const opened = answers.openedOf(request)?.questions[0];
  return !opened || !!(opened.forkCalendar || opened.forkInvite || opened.forkClash);
};

/** A draft that can go out. One its agent still asks about is answered as a question first. */
const isMessage = (item: ReturnType<Questions["answers"]["itemOf"]>) =>
  item.type === "comma_draft" && item.forkQuestion === undefined;

const Bar = ({ children }: { children: ReactNode }) => (
  // Empty, it stays in place without height and gives back the overlap of the notice above it.
  // With `hidden`, that notice was not the last one and went under the composer twice as far.
  <ComposerBanner.Attachment className="not-has-[[data-fork-answer-line]]:invisible not-has-[[data-fork-answer-line]]:h-0 not-has-[[data-fork-answer-line]]:overflow-hidden [[data-slot=composer-banner-attachment]+&]:not-has-[[data-fork-answer-line]]:mt-[calc(1rem+1px)]">
    <ComposerBanner.Root variant="info" data-fork-answer-panel>
      {children}
    </ComposerBanner.Root>
  </ComposerBanner.Attachment>
);

function Header({ questions }: { questions: Questions }) {
  const gt = useGT();
  const color = useForkInputColor();
  const kinds = useInboxKinds();
  const { current, request, items, isShelved } = questions;
  const question = request?.questions[0];
  const category = current?.entry.category ?? "decision";
  const item = request && questions.answers.itemOf(request);
  const isDraft = item && isMessage(item);
  const destination =
    item?.type === "comma_draft" && isDraft && !isEditableEmailDraft(item) ? item : null;
  const ambiguous =
    destination &&
    items.some((other) => {
      if (!other.request || other.key === current?.key || other.entry.type !== "draft")
        return false;
      const peer = questions.answers.itemOf(other.request);
      return (
        peer.type === "comma_draft" &&
        peer.platform === destination.platform &&
        peer.recipientName === destination.recipientName &&
        peer.recipientAddress !== destination.recipientAddress
      );
    });
  const topic =
    (isDraft ||
    (request && (request.questions[0]?.forkTask || (!isShelved && isAboutDays(request, questions))))
      ? current?.entry.title
      : current?.topic) ||
    (request && forkItemTopic(request)) ||
    kinds(category);
  const owner = current?.entry.answeredIn
    ? { environmentId: current.entry.environmentId, threadId: current.entry.threadId }
    : request && questions.answers.isShown(request.requestId)
      ? questions.answers.ownerOf(request.requestId)
      : null;
  const answered = items.find((item) => item.news && item.key !== current?.key);
  const isMail = isDraft && !destination;
  /** Everybody it goes to is listed here, except while it is folded. */
  const listed = isShelved ? null : destination;
  const twoRows =
    isDraft &&
    !isShelved &&
    (items.length > 1 || (listed !== null && (listed.recipients?.length ?? 0) > 1));
  const heading = (
    <>
      {!listed && (
        <InboxKindIcon
          of={current?.entry ?? { category }}
          className={isDraft ? "size-4" : "size-3.5"}
        />
      )}
      <span
        dir="auto"
        className={cn("truncate", listed && "leading-7 font-normal text-muted-foreground")}
      >
        {listed
          ? gt({ context: "who a message goes to" })`To`
          : destination
            ? destination.recipientName || destination.recipientAddress
            : isMail && !isShelved
              ? gt`Gmail`
              : topic}
      </span>
    </>
  );
  return (
    <div
      data-fork-answer-line
      className={cn(
        "flex min-h-9 min-w-0 items-center gap-2 ps-4 pe-2 text-sm",
        twoRows && "@max-sm:flex-wrap @max-sm:gap-y-0 @max-sm:pt-1.5",
        isDraft && "py-1 @max-sm:gap-x-1.5 @max-sm:ps-3 @max-sm:pe-1",
      )}
    >
      <h3
        aria-label={
          destination ? destination.recipientName || destination.recipientAddress : undefined
        }
        className={cn(
          "flex min-w-0 items-center gap-1.5 font-medium",
          listed ? "shrink-0" : "shrink",
          isDraft ? "text-foreground" : color,
          listed && "self-start",
        )}
      >
        {listed && <DraftAppIcon item={listed} />}
        {heading}
      </h3>
      {listed && <DraftTo item={listed} showAddress={!!ambiguous} />}
      {owner && <ForkShownFrom threadRef={owner} />}
      {isShelved && (
        <span dir="auto" className="min-w-0 flex-1 truncate text-xs text-secondary-label">
          {question?.question ?? current?.entry.title}
        </span>
      )}
      <span
        className={cn(
          "ms-auto flex shrink-0 items-center gap-0.5",
          twoRows && "@max-sm:w-full @max-sm:justify-end",
          listed && "self-start",
          items.length > 1 && twoRows && "@max-sm:justify-between",
        )}
      >
        {answered && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            title={answered.entry.title}
            onClick={() => questions.onOpen(answered)}
          >
            <InboxNews news={answered.news} />
          </Button>
        )}
        {request && current?.onComposer && !isShelved && questions.canOperate && (
          <ForkRequestActions questions={questions} request={request} />
        )}
        {items.length > 1 && (
          <>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Previous request`}
              onClick={() => questions.onStep(-1)}
            >
              <ChevronLeftIcon />
            </Button>
            <span aria-live="polite">
              <ComposerBanner.Count>
                {items.findIndex(({ key }) => key === current?.key) + 1}/{items.length}
              </ComposerBanner.Count>
            </span>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Next request`}
              onClick={() => questions.onStep(1)}
            >
              <ChevronRightIcon />
            </Button>
            <span
              aria-hidden
              className={cn("mx-1.5 h-3.5 w-px bg-border", twoRows && "@max-sm:hidden")}
            />
          </>
        )}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          aria-label={isShelved ? gt`Open request` : gt`Fold request`}
          aria-expanded={!isShelved}
          onClick={() => questions.onShelve(!isShelved)}
        >
          {isShelved ? <ChevronUpIcon /> : <ChevronDownIcon />}
        </Button>
        <ComposerBanner.Dismiss
          type="button"
          aria-label={gt`Back to the chat`}
          title={gt`Back to the chat`}
          onClick={questions.leave}
        />
      </span>
    </div>
  );
}

/** The question changed or closed while the user was writing. */
function Notice({ questions }: { questions: Questions }) {
  const gt = useGT();
  const { conflict, request } = questions;
  if (!conflict || !request) return null;
  const isRevised = conflict === "revised";
  const isDraft = request.requestId.startsWith("comma-draft:");
  return (
    <div
      role="status"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-1.5 text-xs text-warning-foreground"
    >
      <span className="min-w-0">
        {isRevised
          ? isDraft
            ? gt`This message changed while you were writing`
            : gt`This question changed while you were writing`
          : conflict === "answered"
            ? gt`Already answered somewhere else. Your reply was not sent`
            : isDraft
              ? gt`This message is no longer open. Your reply was not sent`
              : gt`This question was closed. Your reply was not sent`}
      </span>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() =>
          isRevised ? questions.onUseNewVersion() : questions.onMoveToMessage(request.requestId)
        }
      >
        {isRevised ? gt`Reply to the new version` : gt`Move to message`}
      </Button>
    </div>
  );
}

/** A message to send, whole: what is around it, its text to change, and its own button. */
function ThreadDraft({ questions, request }: { questions: Questions; request: PendingUserInput }) {
  const threadRef = questions.answers.ownerOf(request.requestId)!;
  const item = questions.answers.itemOf(request);
  const holdsUnsent = useHolds(questions, request).holdsUnsent;
  const unconfirmed = useUnconfirmedSend(questions.answers.entryOf(request));
  const days = questions.answers.daysOf(request);
  const context = item.type === "comma_draft" ? item.forkContext : undefined;
  const repeatsDays = useRepeatsDays(days, context);
  if (item.type !== "comma_draft") return null;
  const draw = (over: ReactNode, isNarrow: boolean) => (
    <CommaDraftCard
      environmentId={threadRef.environmentId}
      item={item}
      held={!questions.canOperate}
      unconfirmed={unconfirmed}
      lead={forkItemLead({ isPicked: false, holdsUnsent })}
      onSend={(action) => questions.sendDraft(request, action)}
      onComposer={{
        above: (
          <>
            {over}
            <div className="flex flex-col gap-3 px-4 pb-3 text-sm empty:hidden">
              <ForkRequestExchange questions={questions} request={request} />
              {item.forkContext && !repeatsDays && (
                <ChatMarkdown
                  text={item.forkContext}
                  cwd={questions.cwd}
                  threadRef={threadRef}
                  lineBreaks
                  className="text-sm text-foreground/85 tabular-nums"
                />
              )}
            </div>
          </>
        ),
        isFolded: isNarrow,
        onDiscard: () => questions.dismiss(request.requestId),
      }}
    />
  );
  return days ? <ForkDraftBesideDays days={days} renderDraft={draw} /> : draw(null, false);
}

/** Times to offer, an invite or a clash, with the same days, answers and button as on its page. */
function ThreadDays({ questions, request }: { questions: Questions; request: PendingUserInput }) {
  const holds = useHolds(questions, request);
  useReturnedNote({
    threadRef: questions.threadRef,
    requestId: request.requestId,
    question: request.questions[0]!,
    talk: questions.answers.itemOf(request).forkTalk,
    words: holds.holdsUnsent ? "-" : "",
  });
  const entry = questions.answers.entryOf(request);
  if (!entry) return null;
  return (
    <ForkCalendarAnswer
      {...holds}
      questions={questions}
      request={request}
      entry={entry}
      about={<About questions={questions} request={request} />}
      renderAnswers={(question) => (
        <div className="-ms-5.5 -me-4 pt-1">
          <ForkAnswerQuestion
            onPage
            questions={questions}
            request={{ ...request, questions: [question] }}
          />
        </div>
      )}
    />
  );
}

/** Where the question stands, what it is about, and the pull request it would ship. */
function About({ questions, request }: { questions: Questions; request: PendingUserInput }) {
  const threadRef = questions.answers.ownerOf(request.requestId)!;
  const item = questions.answers.itemOf(request);
  const question = request.questions[0]!;
  // Older apps read the facts in the text. Under a task they have rows of their own.
  const hasRows = question.forkTask && !asksForAccess(question);
  const context =
    question.forkContext && hasRows
      ? withoutForkFacts(question.forkContext, question.forkFacts?.facts)
      : question.forkContext;
  const media = {
    media: question.forkFacts?.media,
    environmentId: threadRef.environmentId,
    threadRef,
  };
  return (
    <div className="flex flex-col gap-3 pt-1.5 text-sm empty:hidden">
      <ForkRequestExchange questions={questions} request={request} />
      {context && (
        <ChatMarkdown
          text={context}
          cwd={questions.cwd}
          threadRef={threadRef}
          lineBreaks
          className="text-sm text-foreground/85 tabular-nums"
        />
      )}
      {item.type === "user_input_request" && question.forkFacts?.pullRequest ? (
        // Its answers ship it, so nothing may push them out of sight.
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div className="min-w-64 flex-1">
            <ForkPullRequestCard threadRef={threadRef} item={item} />
          </div>
          <InboxMediaTiles key={question.id} {...media} />
        </div>
      ) : (
        <InboxMedia key={question.id} {...media} />
      )}
    </div>
  );
}

/** What the composer holds for a request, which decides how the request's own button stands. */
function useHolds({ threadRef, supportsAttachments }: Questions, request: PendingUserInput) {
  const question = request.questions[0]!;
  const draft = usePendingUserInputDraft({
    environmentId: threadRef!.environmentId,
    activeThreadId: threadRef!.threadId,
    activePendingUserInput: request,
    supportsQuestionAttachments: supportsAttachments,
  }).activePendingDraftAnswers[question.id];
  const picked = normalizeSelectedOptionValues(question, draft?.selectedOptionValues);
  return {
    picked: picked[0],
    isPicked: picked.length > 0,
    holdsUnsent: Boolean(draft?.customAnswer?.trim()) || (draft?.attachmentCount ?? 0) > 0,
  };
}

/** The question, its options and what of it goes out. The Inbox page draws the same one. */
export function ForkAnswerQuestion({
  questions,
  request,
  about,
  under,
  onPage,
  isNamed,
  sends,
  ...props
}: {
  questions: Pick<
    Questions,
    "threadRef" | "cwd" | "canOperate" | "conflict" | "supportsAttachments"
  > & {
    /** True when the pick moves on to the form's next question. */
    readonly onPick: (request: PendingUserInput, id: string, value: string) => boolean | void;
    readonly onNext?: () => void;
  };
  request: PendingUserInput;
  /** What goes under the question. The Inbox page has it around the box. */
  about?: ReactNode;
  /** Whether the box shows words that would go out, where that is not all the draft holds. */
  hasWords?: boolean;
  /** What stands under an option, by its value. */
  under?: Readonly<Record<string, ReactNode>> | undefined;
  /** On a page that scrolls and has the question as the card's heading. */
  onPage?: boolean | undefined;
  /** What is around it says the question already, so it is only read out. */
  isNamed?: boolean | undefined;
  /** What goes out, for what is not a question. Null says nothing. */
  sends?: string | null | undefined;
}) {
  const gt = useGT();
  const threadRef = questions.threadRef!;
  const question = request.questions[0]!;
  const { activePendingDraftAnswers: drafts } = usePendingUserInputDraft({
    environmentId: threadRef.environmentId,
    activeThreadId: threadRef.threadId,
    activePendingUserInput: request,
    supportsQuestionAttachments: questions.supportsAttachments,
  });
  const draft = drafts[question.id];
  const picked = normalizeSelectedOptionValues(question, draft?.selectedOptionValues);
  const hasWords = props.hasWords ?? Boolean(draft?.customAnswer?.trim());
  const [answers, setAnswers] = useState<HTMLElement | null>(null);
  usePickInView(answers, question.multiSelect ? undefined : picked[0]);
  const own = question.options.filter((option) => !isOnShelf(option.value ?? option.label));
  const shelf = question.options.length - own.length;
  const [isShelfOpen, setShelfOpen] = useState(false);
  const isOpen = isShelfOpen || picked.some(isOnShelf);
  const last = own.at(-1);
  return (
    // The second press of a double click would let go of what the first one picked.
    <div
      ref={setAnswers}
      className="contents"
      onClickCapture={(event) => event.detail > 1 && event.stopPropagation()}
    >
      <ComposerPendingUserInputPanel
        forkBare
        forkAbout={about}
        forkUnder={
          shelf > 0 && last
            ? {
                ...under,
                [last.value ?? last.label]: (
                  <>
                    {under?.[last.value ?? last.label]}
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      // A pick from it keeps it open.
                      disabled={picked.some(isOnShelf)}
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => setShelfOpen(!isOpen)}
                      className="flex min-h-8 w-full cursor-pointer items-center gap-2.5 rounded-md ps-2 text-start text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default sm:ps-1.5"
                    >
                      <span className="flex w-5.5 justify-center">
                        {isOpen ? (
                          <ChevronUpIcon aria-hidden className="size-4" />
                        ) : (
                          <ChevronDownIcon aria-hidden className="size-4" />
                        )}
                      </span>
                      {gt`More options`}
                    </button>
                  </>
                ),
              }
            : under
        }
        forkOnPage={onPage}
        forkNamed={isNamed}
        pendingUserInputs={[
          {
            ...request,
            dismissible: false,
            questions: isOpen ? request.questions : [{ ...question, options: own }],
          },
        ]}
        cwd={questions.cwd}
        threadRef={threadRef}
        disabled={!questions.canOperate || questions.conflict !== null}
        respondingRequestIds={[]}
        // The words beside a choice do not take its place, as they do in a provider's form.
        answers={{ [question.id]: { selectedOptionValues: picked } }}
        questionIndex={0}
        onToggleOption={(questionId, value) =>
          questions.onPick(request, questionId, value) === true
        }
        onAdvance={() => questions.onNext?.()}
        onDismiss={() => {}}
      />
      <div className="px-5.5 empty:hidden">
        <ForkPriorDrafts
          inThread
          threadRef={threadRef}
          requestId={request.requestId}
          question={question}
        />
      </div>
      {(sends === undefined
        ? hasWords && picked.length > 0 && !sendsChoice(question)
        : sends !== null) && (
        <p role="status" data-fork-sends className="px-5.5 pb-1.5 text-xs text-muted-foreground">
          {sends !== undefined
            ? sends
            : gt`Only your words go out. ${{ choice: picked.join(", ") }} is not sent.`}
        </p>
      )}
    </div>
  );
}

/** One that could not be read here. */
function Elsewhere({ item }: { item: ForkRequestItem }) {
  const gt = useGT();
  return (
    <div className="flex items-center gap-2 px-4 pb-1.5 text-xs text-muted-foreground">
      <Button
        size="xs"
        variant="outline"
        render={<Link to="/bots/questions" search={{ item: forkInboxEntryId(item.entry) }} />}
      >
        {gt`Open in Inbox`}
      </Button>
    </div>
  );
}
