import type { ComponentProps } from "react";

import { RenderErrorBoundary, RenderFailureView } from "../../components/RenderErrorBoundary";
import { ForkQuestionsContext } from "../../state/fork-questions-context";
import { type ForkQuestions } from "../../state/use-fork-questions";

export { RenderFailureView };

/** fork: inbox. The feed's error boundary, which also gives its rows the thread's questions. */
export function ForkFeedBoundary({
  questions,
  ...boundary
}: ComponentProps<typeof RenderErrorBoundary> & { readonly questions: ForkQuestions | undefined }) {
  return (
    <ForkQuestionsContext value={questions ?? null}>
      <RenderErrorBoundary {...boundary} />
    </ForkQuestionsContext>
  );
}
