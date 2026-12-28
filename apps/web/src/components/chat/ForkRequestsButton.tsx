import { useGT } from "gt-react";
import { ListChecksIcon } from "lucide-react";
import { cn } from "../../lib/utils";
import { ComposerControl, ComposerControlIcon } from "./ComposerControl";
import { useForkRequestsBoxShown } from "./forkThreadInbox";
import { useForkInputColor } from "./forkInputColor";
import type { useForkQuestions } from "./useForkQuestions";

type Questions = ReturnType<typeof useForkQuestions>;

/** How many requests wait, and the way to the first, while the composer is on the chat. */
export function ForkRequestsButton({ questions }: { questions: Questions }) {
  return questions.threadRef && questions.items.length > 0 && questions.current === null ? (
    <RequestsButton questions={questions} threadRef={questions.threadRef} />
  ) : null;
}

function RequestsButton(props: {
  questions: Questions;
  threadRef: NonNullable<Questions["threadRef"]>;
}) {
  const gt = useGT();
  const color = useForkInputColor();
  const isBoxShown = useForkRequestsBoxShown(props.threadRef);
  const { items, openFirst } = props.questions;
  const label = gt`Open the first of ${{ count: items.length }} requests`;
  return (
    <ComposerControl
      aria-label={label}
      title={label}
      className={cn(
        "gap-1.5 px-2 tabular-nums",
        isBoxShown ? "text-muted-foreground" : [color, "bg-current/10"],
      )}
      onClick={openFirst}
    >
      <ComposerControlIcon icon={ListChecksIcon} className="text-current" />
      <span data-composer-control-label="">{items.length}</span>
      {items.some(({ news }) => news) && (
        <span role="img" aria-label={gt`Replied`} className="size-1.5 rounded-full bg-info" />
      )}
    </ComposerControl>
  );
}
