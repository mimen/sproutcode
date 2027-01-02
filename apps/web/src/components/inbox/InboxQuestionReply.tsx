import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
} from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { ComposerBanner } from "../chat/ComposerBanner";
import { ForkAnswerQuestion } from "../chat/ForkAnswerPanel";
import { useForkInputColor } from "../chat/forkInputColor";
import { Button } from "../ui/button";
import { InboxKindIcon, useInboxKinds } from "./InboxFacts";
import { useIsInviteShort } from "./InboxInvite";
import { InboxReply } from "./InboxReply";
import type { QuestionGroupPlace } from "./QuestionGroup";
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
      pick={question.pick}
      autoFocus={props.pointed !== undefined || (question.step?.at ?? 1) > 1}
      choices={(onReplyBox || props.pointed) && <InboxQuestionPanel {...props} />}
    />
  );
}

export function InboxQuestionPanel({ entry, ...props }: QuestionReplyProps) {
  const kinds = useInboxKinds();
  const gt = useGT();
  const category = entry.category ?? "decision";
  const { shown, ships, accepts } = props.question;
  const isShort = useIsInviteShort() && accepts.length > 0;
  const options = isShort
    ? shown.options.map((option) => ({ ...option, description: "" }))
    : shown.options;
  return (
    <AnswerPanel
      {...props}
      question={{ ...props.question, shown: { ...shown, options } }}
      icon={<InboxKindIcon of={entry} className="size-3.5" />}
      topic={ships.length > 0 ? gt`Instead of shipping` : shown.header || kinds(category)}
    />
  );
}

/** What the card needs of what it answers: a question an agent asked, or a task it handed over. */
export type AnsweredItem = Pick<
  ReturnType<typeof useInboxQuestion>,
  | "shown"
  | "step"
  | "onStep"
  | "onReplyBox"
  | "picked"
  | "words"
  | "answerable"
  | "request"
  | "threadRef"
  | "cwd"
  | "supportsAttachments"
  | "onPick"
  | "onNext"
> &
  Pick<ComponentProps<typeof ForkAnswerQuestion>, "under" | "sends" | "onPage" | "isNamed"> & {
    /** Set where it is one of several, answered one after the other. */
    readonly place?: QuestionGroupPlace | undefined;
  };

/** Beside a question of several lines, in the middle of the first. */
const FIRST_LINE = "flex h-5 shrink-0 items-center";

/** What the box answers: its topic, and under it the question and its options. */
export function AnswerPanel({
  icon,
  topic,
  question,
  pointed,
  disabled,
}: Pick<QuestionReplyProps, "pointed" | "disabled"> & {
  readonly icon: ReactNode;
  readonly topic: string;
  readonly question: AnsweredItem;
}) {
  const gt = useGT();
  const color = useForkInputColor();
  const [isFolded, setFolded] = useState(false);
  const { shown, step, onReplyBox, picked, onPage = false, place } = question;
  const heading = (
    <>
      {onPage ? <span className={FIRST_LINE}>{icon}</span> : icon}
      <span dir="auto" className={onPage ? "wrap-anywhere" : "truncate"}>
        {topic}
      </span>
    </>
  );
  const headingClassName = cn(
    "flex min-w-0 shrink gap-1.5 font-medium",
    onPage ? "items-start" : "items-center",
    color,
  );
  return (
    <div data-inbox-question>
      <div
        className={cn(
          "flex min-w-0 items-center gap-2 ps-4 pe-2 text-sm",
          onPage ? "min-h-9 items-start py-2" : "h-9",
        )}
      >
        {place && !isFolded && (
          <span className={FIRST_LINE}>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              className="-ms-1.5"
              aria-label={gt`Previous question`}
              // Pressed with the pointer, it leaves the caret for the answer that is opened again.
              onPointerDown={(event) => event.preventDefault()}
              onClick={place.onBack}
            >
              <ChevronLeftIcon className="rtl:rotate-180" />
            </Button>
          </span>
        )}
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
        {isFolded && (!onPage || picked.length > 0) && (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-secondary-label">
            {picked.length > 0 && <CheckIcon aria-hidden className="size-3 shrink-0" />}
            <span dir="auto" className="truncate">
              {picked.length > 0 ? picked.join(", ") : shown.question}
            </span>
          </span>
        )}
        <span className={cn("ms-auto flex shrink-0 items-center gap-0.5", onPage && "h-5")}>
          {place && (
            <span
              aria-live="polite"
              className="pe-2 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
            >
              {gt`${{ at: place.at }} of ${{ total: place.of }}`}
            </span>
          )}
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
          hasWords={question.words !== "" && question.answerable}
          request={{ ...question.request, questions: [shown] }}
          under={question.under}
          sends={question.sends}
          onPage={onPage}
          isNamed={question.isNamed}
          questions={{
            threadRef: question.threadRef,
            cwd: question.cwd,
            canOperate: question.answerable && !disabled,
            conflict: null,
            supportsAttachments: question.supportsAttachments,
            onPick: question.onPick,
            onNext: question.onNext,
          }}
        />
      )}
    </div>
  );
}
