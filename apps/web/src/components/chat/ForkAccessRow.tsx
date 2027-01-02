// fork: access-card. A secure card in its thread: one line while it is open on the composer, and the
// card itself where there is no composer for it. The row clips at its edges, so the card's border and
// shadow need room inside it, and distance from the words above.
import { accessDeadlines, accessView } from "@t3tools/client-runtime/fork-access-card";
import { useGT, useMessages } from "gt-react";
import { type ComponentProps, use } from "react";

import { useNowAfterDeadlines } from "../../hooks/useDeadline";
import { InboxKindIcon } from "../inbox/InboxFacts";
import { ForkAccessCard } from "./ForkAccessCard";
import { ForkOpenLine } from "./ForkRequestLine";
import { type ForkQuestions, ForkQuestionsContext, type ForkRequestItem } from "./useForkQuestions";

export function ForkAccessRow(props: ComponentProps<typeof ForkAccessCard>) {
  const questions = use(ForkQuestionsContext);
  const open = questions?.items.find(({ secret }) => secret?.id === props.item.id);
  if (questions && open) return <OpenLine questions={questions} open={open} item={props.item} />;
  return (
    <div className="pt-4 pr-px pb-6 pl-4">
      <ForkAccessCard {...props} />
    </div>
  );
}

function OpenLine(props: {
  questions: ForkQuestions;
  open: ForkRequestItem;
  item: ComponentProps<typeof ForkAccessCard>["item"];
}) {
  const { questions, open, item } = props;
  const gt = useGT();
  const m = useMessages();
  const now = useNowAfterDeadlines(accessDeadlines(item).filter((at) => at !== null));
  const view = accessView(item, now, m);
  return (
    <div className="my-1">
      <ForkOpenLine
        data-fork-request={item.id}
        data-v2-item-type={item.type}
        status={view.waiting ?? gt`Not answered yet`}
        isOnComposer={questions.current?.key === item.id && !questions.isShelved}
        onOpen={() => questions.onOpen(open)}
      >
        <InboxKindIcon of={open.entry} />
        <span
          dir="auto"
          data-thread-find-text="true"
          className="max-w-3/5 min-w-0 shrink-0 truncate font-medium"
        >
          {open.entry.title}
        </span>
        <span dir="auto" className="min-w-0 flex-1 truncate text-muted-foreground">
          {view.line}
        </span>
      </ForkOpenLine>
    </div>
  );
}
