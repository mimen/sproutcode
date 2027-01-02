import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { forkPaymentLines } from "./forkInboxPayment.ts";
import { ForkMedia } from "./forkMedia.ts";
import { ForkTaskPayment } from "./forkTaskPayment.ts";

/** An ISO date (`2026-12-05`) or date-time. */
export const ForkBotItemDue = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/),
  Schema.makeFilter((value) => !Number.isNaN(Date.parse(value)) || "Not a real date"),
);

/** A due a bot reports now: Date.parse rolls 2026-02-31 to March 3, so the day must exist. */
export const ForkBotReportedDue = ForkBotItemDue.check(
  Schema.makeFilter((value) => {
    const [year, month, day] = value.slice(0, 10).split("-").map(Number) as [
      number,
      number,
      number,
    ];
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    return (days !== undefined && day >= 1 && day <= days) || "Not a real date";
  }),
);

/** Kept here, clear of `forkBots.ts`, which reads files that need it. */
export const ForkBotItemId = TrimmedNonEmptyString.check(Schema.isMaxLength(64));

const text = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));

/**
 * What a request is about, when its own shape does not say. Stored items also hold `decision`, `date`
 * and `review` from before money and access had a name, so a `decision` there can be any of them.
 */
const FORK_INBOX_CATEGORIES = [
  "choice",
  "payment",
  "money",
  "access",
  "scheduling",
  "content",
] as const;

/** The user is always the one asked, so naming them says nothing and would lift the request. */
const someoneElse = text(60).check(
  Schema.makeFilter(
    (who) =>
      !/^(?:you|me|user|the user)$/i.test(who.trim()) ||
      "Name the other person who is waiting, or leave waiting out",
  ),
);

export const ForkReplyConversationId = text(64).check(Schema.isPattern(/^[a-z0-9]{16,64}$/));

/** Facts a bot supplies about a request. T3 works out the order from them; none is a priority. */
const requestFacts = {
  replyConversationId: Schema.optional(Schema.NullOr(ForkReplyConversationId)).annotate({
    description:
      "Bot questions a reply could settle: link the exact verified Comma conversation ID for Messages or Slack, even without a draft. Never guess or use a name or channel ID. Null unlinks.",
  }),
  title: Schema.optional(text(80)),
  /** What happens once `due` has passed. With it the date is a hard one and the request expires. */
  afterDue: Schema.optional(text(160)),
  waiting: Schema.optional(
    Schema.Struct({ who: someoneElse, by: Schema.optional(ForkBotReportedDue) }),
  ),
  quick: Schema.optional(Schema.Boolean),
  category: Schema.optional(Schema.Literals(FORK_INBOX_CATEGORIES)),
};

/** What the person needs to do a task, and what to ask for once it is done. */
const taskFacts = {
  facts: Schema.optional(
    Schema.Array(
      Schema.Struct({
        label: text(40),
        value: Schema.Union([text(400), Schema.Array(text(200)).check(Schema.isMaxLength(10))]),
      }),
    ).check(Schema.isMaxLength(10)),
  ),
  outcome: Schema.optional(text(120)),
};

const pullRequestRef = {
  repository: text(200).check(Schema.isPattern(/^[^\s/]+(?:\/[^\s/]+)+$/)),
  number: PositiveInt,
  /** Left out for github.com. */
  host: Schema.optional(text(200)),
  since: Schema.optional(text(600)).annotate({
    description: "Only when you bring an approved one back: what changed since the approval.",
  }),
};

/** The pull request a request asks to ship. */
export const ForkInboxPullRequestRef = Schema.Struct({
  ...pullRequestRef,
  /** The options that approve shipping it, by label. Any other option approves nothing. */
  ships: Schema.optional(Schema.Array(Schema.String)),
});
export type ForkInboxPullRequestRef = typeof ForkInboxPullRequestRef.Type;

/** What the server keeps of an approval it took. Words alone never make one. */
export const ForkInboxLanding = Schema.Struct({
  number: PositiveInt,
  /** The version there when the user approved. Absent where no project here can read it. */
  headSha: Schema.optional(TrimmedNonEmptyString),
  /** Its agent brought it back after the approval, so the user did not take it back. */
  broughtBack: Schema.optional(Schema.Boolean),
  /** `merged` or `closed`, once the pull request ended. Until then its agent is at work on it. */
  endedAs: Schema.optional(TrimmedNonEmptyString),
  /** A print of each approved file's added and removed lines. A rebase leaves them alone. */
  prints: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  landedSha: Schema.optional(TrimmedNonEmptyString),
  /** Files that merged with other changes than the approved ones. Absent where nobody could tell. */
  changedFiles: Schema.optional(Schema.Array(Schema.String)),
});
export type ForkInboxLanding = typeof ForkInboxLanding.Type;

export const ForkInboxRequestFactFields = requestFacts;
export const ForkInboxTaskFactFields = taskFacts;
export const ForkInboxPullRequestField = {
  pullRequest: Schema.optional(
    Schema.Struct({
      ...pullRequestRef,
      ships: Schema.Array(text(240)).annotate({
        description: "Labels of the options that merge it. Never one that closes or replaces it.",
      }),
    }),
  ).annotate({
    description:
      "A finished PR you want to ship. T3 draws it under the context, so do not repeat its status there. Say in a few plain sentences what changes for the user, what you tried and what you would do, with a picture when what people see changes. Name only real risks and gaps. Leave out file names, counts and what T3 shows itself, such as checks and conflicts. Ask once. options: 1 to 3, your pick first, each saying what you do and when it is live. T3 adds Not yet. Picking one in ships approves landing and release, both yours to do. T3 never merges. For any other PR question leave this out. Link the PR in the context, say how its checks stand and show screenshots of what people see.",
  }),
};

/** The same facts as stored and sent. The category stays open so an older client reads a new one. */
export const ForkInboxFactFields = {
  ...requestFacts,
  /** Server time when this question first started following this conversation. */
  replySince: Schema.optional(NonNegativeInt),
  ...taskFacts,
  /** What the user looks at before they answer, in order. */
  media: Schema.optional(ForkMedia),
  pullRequest: Schema.optional(ForkInboxPullRequestRef),
  /** The options that go out only with words or a file beside them, by label. */
  words: Schema.optional(Schema.Array(Schema.String)),
  /** The options that accept an invite, by label. They are buttons on the invite's day as well. */
  accepts: Schema.optional(Schema.Array(Schema.String)),
  /** An answer leaves it open, and with its bot, until the bot says what came of it. */
  reports: Schema.optional(Schema.Literal(true)),
  category: Schema.optional(TrimmedNonEmptyString),
};

export const ForkInboxFacts = Schema.Struct({
  ...ForkInboxFactFields,
  /** When the person agreed to a task. */
  agreedAt: Schema.optional(IsoDateTime),
  /** What its bot pays once the user says so. */
  payment: Schema.optional(ForkTaskPayment),
  /** The one figure a money question is about, as `forkAmountParts` reads it. */
  amount: Schema.optional(Schema.String),
});
export type ForkInboxFacts = typeof ForkInboxFacts.Type;

type FactInput = { readonly [K in keyof typeof ForkInboxFactFields]?: unknown };

/** Keep the start across edits and promotions. A different conversation starts at the change. */
export function forkReplyLink(
  id: string | null | undefined,
  prior: ForkInboxFacts | undefined,
  now: number,
) {
  const replyConversationId = id === undefined ? prior?.replyConversationId : id;
  if (!replyConversationId) return {};
  return {
    replyConversationId,
    replySince:
      replyConversationId === prior?.replyConversationId ? (prior.replySince ?? now) : now,
  };
}

/** The facts in a tool input or stored item, without the rest of it. */
export function forkInboxFacts(input: FactInput): ForkInboxFacts {
  const { title, afterDue, waiting, quick, category, facts, outcome, media, pullRequest, words } =
    input;
  const { accepts } = input;
  return Object.fromEntries(
    Object.entries({
      replyConversationId: input.replyConversationId,
      replySince: input.replySince,
      title,
      afterDue,
      waiting,
      quick,
      category,
      facts,
      outcome,
      media,
      pullRequest,
      words,
      accepts,
    }).filter(([, value]) => value !== undefined && value !== false),
  );
}

const factLines = (facts: ForkInboxFacts["facts"]) =>
  facts?.length
    ? "\n\n" +
      facts
        .map(
          ({ label, value }) =>
            `- **${label}:** ${typeof value === "string" ? value : value.join(", ")}`,
        )
        .join("\n")
    : "";

/** A payment also ends its context, as a task's facts do, so an older app shows it with its warning. */
export const withForkPayment = (context: string, payment: ForkInboxFacts["payment"]) =>
  payment ? `${withoutForkPayment(context, payment)}\n\n${forkPaymentLines(payment)}` : context;
export function withoutForkPayment(context: string, payment: ForkInboxFacts["payment"]): string {
  const lines = payment && `\n\n${forkPaymentLines(payment)}`;
  return lines && context.endsWith(lines) ? context.slice(0, -lines.length) : context;
}

/** A task's facts also end its context, for the readers that show only that: phones, chat, search. */
export function withForkFacts(
  context: string,
  facts: ForkInboxFacts["facts"],
  maxLength = Infinity,
): string {
  const full = withoutForkFacts(context, facts) + factLines(facts);
  return full.length <= maxLength ? full : context;
}

/** The context alone, for a client that draws the facts itself. */
export function withoutForkFacts(context: string, facts: ForkInboxFacts["facts"]): string {
  const lines = factLines(facts);
  return lines && context.endsWith(lines) ? context.slice(0, -lines.length) : context;
}
