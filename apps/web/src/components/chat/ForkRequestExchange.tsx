import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import type { PendingUserInput } from "../../session-logic";
import { useInboxBots } from "../../state/forkInbox";
import { InboxTalk } from "../inbox/InboxTalk";
import type { ForkQuestions } from "./useForkQuestions";

interface Props {
  readonly questions: Pick<ForkQuestions, "answers" | "onEditReply">;
  readonly request: PendingUserInput;
  readonly item: Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
}

/** The user's words about a request and what came of them, as the Inbox shows them. */
export function ForkRequestExchange(props: Props) {
  const { answers } = props.questions;
  const exchange = answers.exchangeOf(props.request);
  const error = answers.errorOf(props.request);
  return (
    <>
      {exchange.latest.length > 0 && <Talk {...props} exchange={exchange} />}
      {error && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
    </>
  );
}

function Talk({
  questions,
  request,
  item,
  exchange,
}: Props & { exchange: ReturnType<ForkQuestions["answers"]["exchangeOf"]> }) {
  const bots = useInboxBots();
  const entry = questions.answers.entryOf(request);
  return (
    entry && (
      <InboxTalk
        entry={entry}
        item={item}
        exchange={exchange}
        run={undefined}
        bots={bots}
        onEdit={(words) => questions.onEditReply(request, words)}
        // What is around it scrolls.
        className="max-h-none shrink-0 overflow-visible"
      />
    )
  );
}
