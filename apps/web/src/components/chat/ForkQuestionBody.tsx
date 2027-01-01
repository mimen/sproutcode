import { forkInboxLabel, takesReply } from "@t3tools/client-runtime/state/thread-requests";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { ChevronDownIcon, CornerDownRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import type { PendingUserInput } from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { ForkInboxSignIn } from "./ForkInboxSignIn";
import { ForkPriorDrafts } from "./ForkPriorDrafts";
import { ForkTaskActions } from "./ForkTaskActions";
import type { ForkTaskClick } from "./forkThreadTask";
import { usePendingUserInputDraft } from "./usePendingThreadRequests";

interface QuestionActions {
  readonly threadRef: ScopedThreadRef | null;
  readonly cwd: string | undefined;
  readonly supportsAttachments: boolean;
  readonly sending?: ReadonlySet<string>;
  readonly conflict: unknown;
  readonly onSelect: (request: PendingUserInput, questionId: string, value: string) => void;
  readonly onDismiss: (requestId: RuntimeRequestId) => unknown;
  readonly onReply: (request: PendingUserInput) => void;
  readonly onAnswer: (request: PendingUserInput, task?: ForkTaskClick) => void;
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
  questions: QuestionActions;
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
        onToggleOption={(questionId, value) => {
          questions.onSelect(request, questionId, value);
          return false;
        }}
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

function QuestionContext({
  text,
  questions,
}: {
  text: string;
  questions: Pick<QuestionActions, "cwd" | "threadRef">;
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
