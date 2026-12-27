import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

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

/** What a request is about, when its own shape does not say. */
const FORK_INBOX_CATEGORIES = ["decision", "date", "review"] as const;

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

/** Picking an option sends it only where the agent said false. Left out, the question waits for Send. */
export const ForkInboxConfirmField = {
  confirm: Schema.optional(Schema.Boolean).annotate({
    description:
      "true if any option pays, sends, publishes, deletes, cancels, signs, books or gives access.",
  }),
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
      "A finished PR you want to ship. T3 draws it under the context, so do not repeat its status there. options: 1 to 3, your pick first, each saying what you do and when it is live. T3 adds Not yet. Picking one in ships approves landing and release, both yours to do. T3 never merges. For any other PR question leave this out and link the PR.",
  }),
};

/** The same facts as stored and sent. The category stays open so an older client reads a new one. */
export const ForkInboxFactFields = {
  ...requestFacts,
  /** Absent where the agent did not say, so a client must not read that as no. */
  confirm: Schema.optional(Schema.Boolean),
  /** Server time when this question first started following this conversation. */
  replySince: Schema.optional(NonNegativeInt),
  ...taskFacts,
  pullRequest: Schema.optional(ForkInboxPullRequestRef),
  category: Schema.optional(TrimmedNonEmptyString),
};

export const ForkInboxFacts = Schema.Struct({
  ...ForkInboxFactFields,
  /** When the person agreed to a task. */
  agreedAt: Schema.optional(IsoDateTime),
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
  const { title, afterDue, waiting, quick, category, facts, outcome, pullRequest } = input;
  return Object.fromEntries(
    Object.entries({
      confirm: input.confirm,
      replyConversationId: input.replyConversationId,
      replySince: input.replySince,
      title,
      afterDue,
      waiting,
      quick,
      category,
      facts,
      outcome,
      pullRequest,
    }).filter(([key, value]) => value !== undefined && (value !== false || key === "confirm")),
  );
}

type Asked = {
  readonly question?: string | undefined;
  readonly options?:
    | ReadonlyArray<{ readonly label: string; readonly description: string }>
    | undefined;
};

/** What a rewrite that does not say keeps. A "no" was about the old wording, so it goes with that. */
export function keptConfirm(
  before: (Asked & { readonly confirm?: boolean | undefined }) | undefined,
  now: Asked,
): { readonly confirm?: boolean } {
  if (before?.confirm === undefined) return {};
  const old = before.options ?? [];
  const options = now.options ?? [];
  const isSame =
    before.question === now.question &&
    old.length === options.length &&
    old.every(
      ({ label, description }, at) =>
        label === options[at]!.label && description === options[at]!.description,
    );
  return before.confirm || isSame ? { confirm: before.confirm } : {};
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

const INLINE_CODE_SPLIT = /(`+[^`]*?`+)/g;
const ESCAPED_BREAK_CUE =
  /\\r\\n|\\n\\n|\\n(?:\s*[-*+>#]|\s*\d+\.\s|\*\*|!\[)|(?<=[.!?:)\]])\\n(?=[A-Z0-9*\-#>[\s])/;
const ESCAPED_NEWLINE = /(?<!\\)\\r\\n|(?<!\\)\\n/g;

/**
 * Some providers emit double-escaped `\\n` sequences inside single-line JSON string tool arguments.
 * Unescape them in prose outside inline code spans when no real newlines are present.
 */
export function normalizeForkEscapedNewlines(text: string): string {
  if (text.includes("\n") || !text.includes("\\n")) return text;
  const parts = text.split(INLINE_CODE_SPLIT);
  const prose = parts.filter((_, index) => index % 2 === 0).join("");
  if (!ESCAPED_BREAK_CUE.test(prose)) return text;
  return parts
    .map((part, index) => (index % 2 === 1 ? part : part.replace(ESCAPED_NEWLINE, "\n")))
    .join("");
}

/** A task's facts also end its context, for the readers that show only that: phones, chat, search. */
export function withForkFacts(
  context: string,
  facts: ForkInboxFacts["facts"],
  maxLength = Infinity,
): string {
  const normalized = normalizeForkEscapedNewlines(context);
  const full = withoutForkFacts(normalized, facts) + factLines(facts);
  return full.length <= maxLength ? full : normalized;
}

/** The context alone, for a client that draws the facts itself. */
export function withoutForkFacts(context: string, facts: ForkInboxFacts["facts"]): string {
  const normalized = normalizeForkEscapedNewlines(context);
  const lines = factLines(facts);
  return lines && normalized.endsWith(lines) ? normalized.slice(0, -lines.length) : normalized;
}
