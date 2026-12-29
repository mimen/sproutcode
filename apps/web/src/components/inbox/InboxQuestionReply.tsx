import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { ComposerBanner } from "../chat/ComposerBanner";
import { ForkAnswerQuestion } from "../chat/ForkAnswerPanel";
import { useForkInputColor } from "../chat/forkInputColor";
import { Button } from "../ui/button";
import { InboxKindIcon, useInboxKinds } from "./InboxFacts";
import { InboxReply } from "./InboxReply";
import type { useInboxQuestion } from "./useInboxQuestion";

interface QuestionReplyProps {
  readonly entry: ForkInboxEntry;
  readonly question: ReturnType<typeof useInboxQuestion>;
  readonly bot: string;
  /** Set in a report, whose reply box is pointed at one of its questions. */
  readonly pointed?: { readonly onShow: () => void; readonly onClear: () => void } | undefined;
  readonly disabled?: boolean;
}

/** The reply box of a question, with the question and its options on top. Its arrow sends both. */
export function InboxQuestionReply(props: QuestionReplyProps) {
  const { question, disabled = false } = props;
  const gt = useGT();
  const { shown, single, onReplyBox, talks } = question;
  const isTask = single?.forkTask === true;
  return (
    <InboxReply
      // Another question of the same form has words and files of its own.
      key={shown.id}
      threadRef={question.threadRef}
      draftId={question.files.keys[question.request.questions.indexOf(shown)]!}
      bot={props.bot}
      value={single ? question.box.value : (question.drafts[shown.id]?.customAnswer ?? "")}
      onChange={(words) => question.type(shown, words)}
      choicesOnly={shown.allowCustomAnswer === false}
      placeholder={shown.allowCustomAnswer === false ? gt`Pick an option` : undefined}
      ready={question.canSubmit}
      disabled={
        disabled || question.box.locked || (talks ? !question.canOperate : !question.answerable)
      }
      onSend={() => (isTask && !talks ? question.finish(false) : question.submit())}
      onStop={question.onStop}
      autoFocus={props.pointed !== undefined || (question.step?.at ?? 1) > 1}
      choices={(onReplyBox || props.pointed) && <InboxQuestionPanel {...props} />}
    />
  );
}

/** What the box answers: its topic, and under it the question and its options. */
export function InboxQuestionPanel({ entry, question, pointed, disabled }: QuestionReplyProps) {
  const gt = useGT();
  const color = useForkInputColor();
  const kinds = useInboxKinds();
  const [isFolded, setFolded] = useState(false);
  const { shown, step, onReplyBox, picked } = question;
  const category = entry.category ?? "decision";
  // An item its bot reported has no topic of its own, only the id its bot knows it by.
  const topic = (shown.header !== shown.forkReportItemId && shown.header) || kinds(category).one;
  const heading = (
    <>
      <InboxKindIcon category={category} via={entry.via} className="size-3.5" />
      <span dir="auto" className="truncate">
        {topic}
      </span>
    </>
  );
  const headingClassName = cn("flex min-w-0 shrink items-center gap-1.5 font-medium", color);
  return (
    <div data-inbox-question>
      <div className="flex h-9 min-w-0 items-center gap-2 ps-4 pe-2 text-sm">
        {pointed ? (
          <button
            type="button"
            aria-label={gt`Show ${{ topic }} in the report`}
            onClick={pointed.onShow}
            className={cn(
              headingClassName,
              "rounded outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            )}
          >
            {heading}
          </button>
        ) : (
          <span className={headingClassName}>{heading}</span>
        )}
        {isFolded && (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-secondary-label">
            {picked.length > 0 && <CheckIcon aria-hidden className="size-3 shrink-0" />}
            <span dir="auto" className="truncate">
              {picked.length > 0 ? picked.join(", ") : shown.question}
            </span>
          </span>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-0.5">
          {step && (
            <>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Previous question`}
                onClick={() => question.onStep(-1)}
              >
                <ChevronLeftIcon />
              </Button>
              <span aria-live="polite">
                <ComposerBanner.Count>
                  {step.at}/{step.of}
                </ComposerBanner.Count>
              </span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Next question`}
                onClick={() => question.onStep(1)}
              >
                <ChevronRightIcon />
              </Button>
            </>
          )}
          {onReplyBox && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={isFolded ? gt`Open request` : gt`Fold request`}
              aria-expanded={!isFolded}
              onClick={() => setFolded(!isFolded)}
            >
              {isFolded ? <ChevronUpIcon /> : <ChevronDownIcon />}
            </Button>
          )}
          {pointed && (
            <ComposerBanner.Dismiss
              type="button"
              aria-label={gt`Back to the report`}
              title={gt`Back to the report`}
              onClick={pointed.onClear}
            />
          )}
        </span>
      </div>
      {onReplyBox && !isFolded && (
        <ForkAnswerQuestion
          key={shown.id}
          readingContext
          hasWords={question.words !== "" && question.answerable}
          request={{ ...question.request, questions: [shown] }}
          questions={{
            threadRef: question.threadRef,
            cwd: question.cwd,
            canOperate: question.answerable && !disabled,
            conflict: null,
            supportsAttachments: question.supportsAttachments,
            onPick: question.onPick,
            onSendPicked: question.onSendPicked,
          }}
        />
      )}
    </div>
  );
}
