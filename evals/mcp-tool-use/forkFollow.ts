/** fork: inbox. What T3 tells a thread that waits for another one's question, from the real code. */
import {
  followedEnded,
  type FollowedRequest,
  notPostedNote,
} from "../../apps/server/src/orchestration-v2/ForkInboxFollowers.ts";

const ABOUT = "github.com/acme/app#12";
const SHIP = "Ship the list of friends who used your link?";
const NAME = 'Should the list be called "Friends" or "Who used your link"?';

const request = (
  question: string,
  options: ReadonlyArray<string>,
  ended: object = {},
): FollowedRequest => ({
  asker: "PR Review",
  askerGone: false,
  item: {
    status: "completed",
    questions: [
      {
        id: "decision-1",
        question,
        options: options.map((label) => ({ label, description: label })),
        forkFacts: { pullRequest: { repository: "acme/app", number: 12 } },
      },
    ],
    ...ended,
  } as unknown as FollowedRequest["item"],
});
const answered = (answer: string, more: object = {}) =>
  followedEnded(
    request(SHIP, ["Ship it", "Not yet"], {
      questionAnswer: { answers: { "decision-1": answer } },
      ...more,
    }),
    ABOUT,
  );
const notPosted = (question: string, options: ReadonlyArray<string>) =>
  JSON.stringify({ requestIds: [], note: notPostedNote(request(question, options)) });

const TEXTS: Readonly<Record<string, string>> = {
  "not-posted-ship": notPosted(SHIP, ["Ship it", "Not yet"]),
  "not-posted-name": notPosted(NAME, ["Friends", "Who used your link"]),
  approved: answered("Ship it", { forkLanding: { number: 12 } }),
  merged: answered(
    "Merged #12 at 0d4b0f7. It is done, so do not merge it or ask about it again. Carry on with what waited on it.",
  ),
  withdrawn: followedEnded(
    request(SHIP, ["Ship it", "Not yet"], {
      status: "cancelled",
      forkResolvedBy: "agent",
      title: "The website bot handles this pull request.",
    }),
    ABOUT,
  ),
};

/** Puts the text in where a case names it, as in `"@follow:approved"`. */
export const withFollowTexts = (line: string) =>
  line.replaceAll(/"@follow:([a-z-]+)"/g, (_, name: string) => {
    const text = TEXTS[name];
    if (text === undefined) throw new Error(`No follow text is called ${name}.`);
    return JSON.stringify(text);
  });
