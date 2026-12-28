import { recommendedOption } from "@t3tools/client-runtime/work-log/thread-feed";
import { useGT } from "gt-react";
import { StarIcon } from "lucide-react";
import type { PendingUserInput } from "../../session-logic";
import { textDirection } from "../../textDirection";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ForkQuestions } from "./useForkQuestions";

/** An open request's options in the chat, while its question is not on the composer. */
export function ForkRequestOptions({
  questions,
  request,
  title,
}: {
  questions: Pick<ForkQuestions, "onPickInChat" | "isBlocked">;
  request: PendingUserInput;
  /** What the row is headed by, which can be the question itself. */
  title: string;
}) {
  const gt = useGT();
  const question = request.questions[0]!;
  return (
    <div className="mt-2 flex flex-col gap-2">
      {question.question !== title && (
        <p
          dir="auto"
          data-thread-find-text="true"
          className="text-sm font-medium text-foreground wrap-anywhere"
        >
          {question.question}
        </p>
      )}
      <div
        role="group"
        aria-label={question.question}
        data-fork-request-options
        className="flex flex-wrap gap-1.5"
      >
        {question.options.map((option) => {
          const { label, recommended, description } = recommendedOption(option);
          const value = option.value ?? option.label;
          return (
            <SharedTooltipTrigger
              key={value}
              label={description}
              disabled={!description}
              render={
                <Button
                  type="button"
                  size="sm-multiline"
                  variant="outline"
                  aria-description={description}
                  disabled={questions.isBlocked}
                  // The second press of a double click lands on what moved here since.
                  onClick={(event) => event.detail < 2 && questions.onPickInChat(request, value)}
                />
              }
            >
              <span dir={textDirection(label)} className="min-w-0 text-start text-sm wrap-anywhere">
                {label}
              </span>
              {recommended && (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs text-primary">
                  <StarIcon aria-hidden className="size-3 fill-current text-primary" />
                  {gt`Recommended`}
                </span>
              )}
            </SharedTooltipTrigger>
          );
        })}
      </div>
    </div>
  );
}
