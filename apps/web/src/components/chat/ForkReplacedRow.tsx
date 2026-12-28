import { normalizeForkEscapedNewlines } from "@t3tools/contracts/forkInboxFacts";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import { useGT } from "gt-react";
import { HistoryIcon } from "lucide-react";
import { use } from "react";
import { cn } from "../../lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { ForkFoldedContext } from "./ForkFoldedContext";
import { skipsChat } from "./forkRequestPlace";
import { TimelineRowCtx } from "./timelineRowContext";
import { ForkQuestionsContext } from "./useForkQuestions";

/** What a request asked before its agent made another decision of it, where it was asked. */
export function ForkReplacedRow({
  id,
  question,
}: {
  id: string;
  question: OrchestrationV2UserInputQuestion;
}) {
  const gt = useGT();
  const cwd = use(ForkQuestionsContext)?.cwd;
  const { threadRef, workspaceRoot } = use(TimelineRowCtx);
  const isShort = skipsChat(question);
  return (
    <section
      data-fork-replaced
      className={cn("relative ms-1 ps-4 text-muted-foreground", isShort ? "my-1.5" : "my-3")}
    >
      <span
        aria-hidden
        className="absolute inset-y-0.5 start-0 w-0.5 rounded-full bg-current opacity-25"
      />
      <div className="flex min-h-7 items-center gap-2">
        <h3 className="flex min-w-0 flex-1 items-start gap-1.5 text-sm leading-5 font-medium">
          <span className="flex h-5 shrink-0 items-center">
            <HistoryIcon aria-hidden className="size-3.5" />
          </span>
          <span dir="auto" data-thread-find-text="true" className="min-w-0 wrap-anywhere">
            {question.forkFacts?.title ?? question.question}
          </span>
        </h3>
        <span className="shrink-0 text-xs">{gt`Replaced`}</span>
      </div>
      {!isShort && question.forkContext && (
        <ForkFoldedContext
          id={id}
          text={normalizeForkEscapedNewlines(question.forkContext)}
          isFoldable
        >
          <ChatMarkdown
            text={normalizeForkEscapedNewlines(question.forkContext)}
            cwd={cwd ?? workspaceRoot}
            threadRef={threadRef ?? undefined}
            lineBreaks
            className="tabular-nums"
          />
        </ForkFoldedContext>
      )}
    </section>
  );
}
