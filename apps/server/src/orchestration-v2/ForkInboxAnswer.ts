import type {
  OrchestrationV2Command,
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { FORK_REQUEST_CHANGES, forkLandingApproval } from "@t3tools/contracts/forkInboxPullRequest";
import { forkPickNotes } from "../forkTasks/forkTaskText.ts";
import { inboxReplyLabel } from "./ForkInbox.ts";
import { readOffer } from "./ForkInboxCalendar.ts";
import { clashNote } from "./ForkInboxClash.ts";
import { inviteOrder, pressedOnInvite } from "./ForkInboxInvite.ts";
import { readLanding } from "./ForkInboxLanding.ts";
import { answeredIn } from "./ForkInboxTalk.ts";

type Respond = Extract<OrchestrationV2Command, { type: "runtime-request.respond" }>;

/** What the agent reads above a pick. An app sends it on the first line, and the words after it. */
function pickNotes(asked: OrchestrationV2UserInputQuestion, command: Respond) {
  const answer = command.answers?.[asked.id];
  if (!asked.forkRevision || typeof answer !== "string") return [];
  const [first = "", ...words] = answer.split("\n\n");
  const labels = asked.options.map(({ label }) => label);
  const picked = labels.includes(first) ? [first] : first.split(", ");
  return forkPickNotes({
    picks: picked.every((label) => labels.includes(label)) ? picked.length : 0,
    hasWords: words.length > 0,
    asked:
      picked.some((label) => asked.forkFacts?.words?.includes(label)) &&
      !command.attachmentsByQuestionId?.[asked.id]?.length,
  });
}

/** Fork: what the Inbox adds to an answer. It refuses one for an older version of the question. */
export const readInboxAnswer = Effect.fn("ForkInboxAnswer.read")(function* (
  command: Respond,
  item: OrchestrationV2TurnItem | null | undefined,
  repliesByMessage: boolean,
) {
  const question = item?.type === "user_input_request" ? item.questions[0] : undefined;
  const dismissed = command.decision === "decline" || command.decision === "cancel";
  // Old dismissals carry no revision. Answers carry it in their question id.
  if (
    question?.forkRevision &&
    dismissed &&
    (command.forkRevision ?? 1) !== question.forkRevision
  ) {
    return yield* Effect.fail(
      "The question changed. Review the latest revision before dismissing.",
    );
  }
  const approved = yield* readLanding(command, item);
  const landing = approved?.landing;
  // An app from before invites sends the option as any answer, which closes the request.
  const given = question && !dismissed ? command.answers?.[question.id] : undefined;
  const [pick = "", ...typed] = typeof given === "string" ? given.split("\n\n") : [];
  const isPick = question?.options.some(({ label }) => label === pick) === true;
  const invite = yield* pressedOnInvite(
    item,
    isPick ? pick : undefined,
    DateTime.toEpochMillis(yield* DateTime.now),
    typed.join("").trim() !== "",
  );
  if (invite && command.createdBy !== "user")
    return yield* Effect.fail("Only the user can answer an invite.");
  const offer = yield* readOffer(command, item);
  // Client provenance is stamped as user even if it claims server origin.
  if (
    question?.forkSignInInstanceId &&
    repliesByMessage &&
    !dismissed &&
    (command.createdBy !== "system" || command.creationSource !== "server")
  ) {
    return yield* Effect.fail("Complete the provider sign-in or dismiss the request.");
  }
  return {
    answers: offer?.answers,
    /** Recorded on the closed item. */
    recorded: {
      // Only use the responder stamped at intake.
      ...(question?.forkRevision && command.createdBy ? { forkResolvedBy: command.createdBy } : {}),
      ...(question?.forkRevision ? answeredIn(command.threadId, command.forkAnsweredIn) : {}),
      ...(landing ? { forkLanding: landing } : {}),
      ...(offer ? { forkOffered: offer.offered } : {}),
    },
    /** The questions as the agent reads them back above their answers. */
    labelled: (questions: ReadonlyArray<OrchestrationV2UserInputQuestion>) =>
      questions.map((asked) => ({
        ...asked,
        question: [
          inboxReplyLabel(
            asked,
            command.requestId,
            landing !== undefined,
            command.createdBy === "system",
          ),
          ...(landing
            ? [forkLandingApproval(landing, approved?.withChanges)]
            : invite
              ? [inviteOrder(invite, pick, { words: typed.join("\n\n"), open: false })]
              : [
                  ...pickNotes(asked, command),
                  ...(asked.forkFacts?.pullRequest && pick === FORK_REQUEST_CHANGES
                    ? ["Make what they ask for, then ask again with the new version."]
                    : []),
                  ...(asked.forkClash && isPick ? [clashNote(asked.forkClash, pick)] : []),
                ]),
        ].join("\n"),
      })),
  };
});
