import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ForkInboxTalk } from "@t3tools/contracts/forkInboxTalk";
import { FORK_DECLINE_WITH_NOTE } from "@t3tools/contracts/forkInvite";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { useEffect } from "react";

import type { PendingUserInput } from "../../session-logic";
import { pickOption, readPicked, writeReply } from "./forkQuestionDrafts";

/** Put back once. What the user does with it after that is theirs. */
const putBack = new Set<string>();

/**
 * Fork: a note that could not go out with a no comes back with the invite. It stands in the reply
 * box as it was written, with its answer picked.
 */
export function useReturnedNote(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly requestId: RuntimeRequestId;
  readonly question: PendingUserInput["questions"][number] | null;
  readonly talk: ForkInboxTalk | undefined;
  /** What the reply box holds now. */
  readonly words: string;
}) {
  const { threadRef, requestId, question, talk, words } = input;
  const last = talk?.messages.findLast(({ from }) => from === "user");
  const note =
    last?.pick === FORK_DECLINE_WITH_NOTE && !talk?.waitingSince
      ? last.text.slice(last.pick.length).trim()
      : "";
  const id = note && question ? `${last!.id}\n${question.id}` : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the bot hands the note back from the server, and the reply box keeps its words in a store of its own
  useEffect(() => {
    if (id === null || putBack.has(id) || !threadRef || !question) return;
    putBack.add(id);
    if (words.trim() || readPicked(threadRef, requestId, question).length > 0) return;
    writeReply(threadRef, requestId, question, note);
    pickOption(threadRef, requestId, question, FORK_DECLINE_WITH_NOTE);
  }, [id, note, question, requestId, threadRef, words]);
}
