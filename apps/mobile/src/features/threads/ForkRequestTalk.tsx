import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";

import { useInboxBots } from "../../state/fork-inbox-list";
import { setComposerDraftText } from "../../state/use-composer-drafts";
import type { ForkQuestions } from "../../state/use-fork-questions";
import { InboxTalk } from "../inbox/InboxTalk";

/** Where it stands with its agent once the user wrote about it. */
export function ForkRequestTalk(props: {
  readonly questions: ForkQuestions;
  readonly request: ThreadPendingUserInput;
}) {
  const { questions, request } = props;
  const bots = useInboxBots();
  const entry = questions.entryOf(request);
  const exchange = questions.exchangeOf(request);
  return (
    <InboxTalk
      inline
      entry={entry}
      exchange={exchange}
      run={undefined}
      bots={bots}
      onEdit={(text) => {
        if (questions.draftKey) setComposerDraftText(questions.draftKey, text);
      }}
    />
  );
}
