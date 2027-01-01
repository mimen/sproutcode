import type { PendingUserInput } from "../../session-logic";
import { useInboxBots } from "../../state/forkInbox";
import { InboxTalk } from "../inbox/InboxTalk";
import type { ForkQuestions } from "./useForkQuestions";

interface Props {
  readonly questions: Pick<ForkQuestions, "answers" | "onEditReply">;
  readonly request: PendingUserInput;
}

/** Where a request stands with its agent once the user wrote about it, as the Inbox shows it. */
export function ForkRequestExchange({ questions, request }: Props) {
  const { answers } = questions;
  const bots = useInboxBots();
  const entry = answers.entryOf(request);
  const error = answers.errorOf(request);
  return (
    <>
      {entry && (
        <InboxTalk
          entry={entry}
          exchange={answers.exchangeOf(request)}
          run={undefined}
          bots={bots}
          onEdit={(words) => questions.onEditReply(request, words)}
          // What is around it scrolls.
          className="max-h-none shrink-0 overflow-visible"
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
    </>
  );
}
