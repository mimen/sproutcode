import { FORK_SHIP_WITH_CHANGES } from "@t3tools/contracts/forkInboxPullRequest";
import { FORK_DECLINE_WITH_NOTE } from "@t3tools/contracts/forkInvite";
import type { M } from "gt-i18n";
import { msg } from "gt-i18n";

import { recommendedOption } from "../work-log/forkQuestionPassages.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

/**
 * Fork: what every question can be answered with besides its own options, and the name of what goes
 * out. An answer from the shelf is about the request itself, so it goes to the bot as words, leaves
 * the request open, and works with a server that has never heard of it.
 */

type Question = ThreadPendingUserInput["questions"][number];

const DENY = "fork:deny";
const HOLD = "fork:hold";
const BLOCKED = "fork:blocked";
const SHELF: ReadonlySet<string> = new Set([DENY, HOLD, BLOCKED]);

export const isOnShelf = (value: string) => SHELF.has(value);

/** A no among its own answers, so the shelf needs none. */
const SAYS_NO = /^(?:decline|deny|reject|refuse|no\b|don[’']t\b)/i;

const shelfOf = (question: Question, m: M) => [
  ...(question.options.some(({ label }) => SAYS_NO.test(label.trim()))
    ? []
    : [
        {
          value: DENY,
          label: m(msg("Deny with a reason")),
          description: m(msg("It is dropped, and the bot reads why.")),
        },
      ]),
  {
    value: HOLD,
    label: m(msg("Put on hold")),
    description: m(msg("Nothing happens until you say so.")),
  },
  {
    value: BLOCKED,
    label: m(msg("Blocked by something")),
    description: m(msg("The bot reads what has to happen first.")),
  },
];

const withShelves = new WeakMap<M, WeakMap<ThreadPendingUserInput, ThreadPendingUserInput>>();

/**
 * The request with the shelf behind its own answers. The same one for the same request, since who
 * follows it compares them. Tasks, sign-ins, times and a provider's own form have no shelf.
 */
export function withForkShelf(request: ThreadPendingUserInput, m: M): ThreadPendingUserInput {
  const [question] = request.questions;
  if (
    !question?.forkRevision ||
    request.questions.length !== 1 ||
    question.options.length === 0 ||
    question.multiSelect ||
    question.forkTask ||
    question.forkSignInInstanceId ||
    question.allowCustomAnswer === false
  )
    return request;
  let known = withShelves.get(m);
  if (!known) withShelves.set(m, (known = new WeakMap()));
  let extended = known.get(request);
  if (!extended) {
    const { forkFacts } = question;
    extended = {
      ...request,
      questions: [
        {
          ...question,
          options: [...question.options, ...shelfOf(question, m)],
          forkFacts: { ...forkFacts, words: [...(forkFacts?.words ?? []), DENY, BLOCKED] },
        },
      ],
    };
    known.set(request, extended);
  }
  return extended;
}

/** What the bot reads for an answer from the shelf, or null for one of the question's own. */
export function shelfWords(value: string | undefined, words: string): string | null {
  const said = words.trim();
  const beside = (start: string) => (said ? `${start}\n\n${said}` : start);
  switch (value) {
    case DENY:
      return beside("No, don't do this. Here is why:");
    case HOLD:
      return beside("Put this on hold. Do nothing about it until I say so.");
    case BLOCKED:
      return beside("This is blocked. Here is what has to happen first:");
    default:
      return null;
  }
}

/** Longer ones do not fit beside the arrow on a small screen. */
const LONGEST = 22;

/** What the arrow does, in the words of the answer that is picked. Null where nothing is. */
export function sendName(
  question: Question,
  picked: readonly string[],
  m: M,
): {
  readonly name: string;
  /** Read out, or it sounds like the answer itself. */ readonly spoken: string;
} | null {
  const [value] = picked;
  if (value === undefined) return null;
  const option = question.options.find((one) => (one.value ?? one.label) === value);
  const label = option ? recommendedOption(option).label : value;
  const own = {
    [FORK_SHIP_WITH_CHANGES]: m(msg("Fix & ship")),
    [FORK_DECLINE_WITH_NOTE]: m(msg("Decline & send")),
    [DENY]: m(msg("Deny")),
    [HOLD]: m(msg("Hold")),
    [BLOCKED]: m(msg("Send reason")),
  }[value];
  const fits = picked.length === 1 && label.length <= LONGEST;
  const name = own ?? (fits ? label : m(msg("Send answer")));
  return {
    name,
    spoken: m(msg`Send: ${{ answer: own ?? (picked.length === 1 ? label : picked.join(", ")) }}`),
  };
}
