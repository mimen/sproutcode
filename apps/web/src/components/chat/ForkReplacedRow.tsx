import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import { useGT } from "gt-react";
import { HistoryIcon } from "lucide-react";
import { ForkRequestLine } from "./ForkRequestLine";

/** What a request asked before its agent made another decision of it, where it was asked. */
export function ForkReplacedRow({
  id,
  question,
}: {
  id: string;
  question: OrchestrationV2UserInputQuestion;
}) {
  const gt = useGT();
  const replaced = gt`Replaced`;
  return (
    <section data-fork-replaced className="my-1">
      <ForkRequestLine
        id={id}
        icon={<HistoryIcon aria-hidden />}
        title={question.forkFacts?.title ?? question.question}
        status={replaced}
        outcome={replaced}
        question={question}
      />
    </section>
  );
}
