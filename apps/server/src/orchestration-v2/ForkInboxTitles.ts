import type { ForkBotItem } from "@t3tools/contracts/forkBots";
import type { ForkInboxRow } from "@t3tools/contracts/forkInboxList";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";

import { type AskedOfUser, carriesForkMessage, forkMessageApp } from "./ForkInboxMessage.ts";

/**
 * What an Inbox row says when its bot gave no title or category. A title says what to do, so a
 * question loses its asking words, and an id or a stock phrase never stands in for the subject.
 */

const MAX_TITLE = 90;
const ITEM_ID = "[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\\d+";
const LEADING_ID = new RegExp(`^${ITEM_ID}(?:\\s*[·:|,-]\\s*|\\s+|$)`);
const TRAILING_ID = new RegExp(`\\s*\\(${ITEM_ID}\\)$`);
const SENTENCE =
  /(?<!\b(?:Dr|Mr|Mrs|Ms|St|vs|No|Inc|Co|approx)\.)(?<=[.?!]["'”’]?)\s+(?=[A-Z"'“#@$\d])/;
const ASKING_WORD =
  /^(?:who|whose|what|which|when|where|why|how|is|are|was|were|do|does|did|can|could|should|would|will|has|have|may|might|shall)\b/i;
const ME = "(?:I|we|you|us|me|the agent|the bot|agent|bot)";
const STOCK_QUESTION =
  /^(?:what now|what(?:['’]s| is) (?:the|your) (?:answer|call|pick)|yes(?: or no)?|ok|okay|your call|confirm|approve|review|which|when|how|when then)$/i;
/** Words that point at something an earlier sentence named. */
const POINTS_BACK = /\b(?:it|its|he|she|they|them|him|her|this|that|these|those|leave saved)\b/i;
const ASKS_LATER = /, (?:which|what|how|where|when|who|should)\b/i;
/** Only a lowercase second word tells "Pick a doctor" from a name such as "Review Board". */
const TODO_HEADER =
  /^(?:[Pp]ick|[Cc]hoose|[Ff]ix|[Ff]inish|[Ss]ave|[Ss]end|[Rr]elease|[Ll]aunch|[Mm]erge|[Rr]eview|[Cc]heck|[Ff]ind|[Bb]ook|[Oo]rder|[Pp]ay|[Cc]all|[Ss]et|[Aa]sk|[Aa]dd|[Cc]lean|[Uu]pload|[Cc]onfirm) [a-z0-9]/;
const STOCK_HEADER = /^(?:question|decision|option|answer|task|approval)(?:\s+\d+)?$/i;

const plain = (text: string) =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*]|__/g, "")
    // The number names a pull request on its own. Its repository only pushes the subject out of view.
    .replace(/(?:[\w-]+\/)?[\w.-]*[\w-]#(\d+)/g, "#$1")
    .replace(/\s+/g, " ")
    .replace(/\s*\(recommended\)(?=[.!?]?$)/i, "")
    .replace(/\s*\bDefault: .*$/i, "")
    .trim();

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const withoutEnd = (text: string) => text.replace(/[\s.!?:;,]+$/, "");

function subject(header: string | undefined, itemId: string | undefined) {
  let text = plain(header ?? "");
  if (itemId && text.startsWith(itemId))
    text = text.slice(itemId.length).replace(/^[\s·:|,-]+/, "");
  text = text.replace(LEADING_ID, "").replace(TRAILING_ID, "");
  return STOCK_HEADER.test(text) ? "" : withoutEnd(text);
}

/** The question as something to do, or null when it cannot be turned around safely. */
function action(asked: string): string | null {
  const text = withoutEnd(asked);
  const verb = (pattern: string) => new RegExp(pattern, "i").exec(text);
  const own = verb(`^(?:should|shall|may|can|could) (?:I|we|the agent|the bot) (?:also )?(.+)$`);
  if (own) return capital(own[1]!);
  const offered = verb(`^(?:do you |would you )?(?:want|like) ${ME} to (.+)$`);
  if (offered) return capital(offered[1]!);
  const which = verb(`^which (.+?) should ${ME} (.+)$`);
  if (which) return `Pick which ${which[1]} to ${which[2]}`;
  const done = verb(`^what (?:do you want|should be) done (?:with|about) (.+)$`);
  if (done) return `Decide what to do with ${done[1]}`;
  const open = verb(
    `^(how|when|where|what|who) (?:should|do|can|would) ${ME} (?:(?:want|like)(?: ${ME})? to )?(?!want\\b|like\\b)(.+)$`,
  );
  if (open) return `Decide ${open[1]!.toLowerCase()} to ${open[2]}`;
  return ASKING_WORD.test(text) || ASKS_LATER.test(text) ? null : capital(text);
}

const decideOn = (about: string) => (TODO_HEADER.test(about) ? about : `Decide on ${about}`);

function fit(text: string) {
  if (text.length <= MAX_TITLE) return text;
  const head = text.slice(0, MAX_TITLE);
  const clause = Math.max(...[", ", "; ", ": ", " (", " - "].map((mark) => head.lastIndexOf(mark)));
  const cut =
    clause >= MAX_TITLE / 2 ? head.slice(0, clause) : head.slice(0, head.lastIndexOf(" "));
  // Never leave a bracket or quotation open.
  const bracket = cut.lastIndexOf("(");
  const quote = (cut.match(/["“]/g)?.length ?? 0) % 2 ? cut.search(/["“][^"”]*$/) : -1;
  const open = Math.max(bracket > cut.lastIndexOf(")") ? bracket : -1, quote);
  if (open > MAX_TITLE / 3) return withoutEnd(cut.slice(0, open));
  return clause >= MAX_TITLE / 2 && open < 0 ? withoutEnd(cut) : `${withoutEnd(cut)}…`;
}

function taskTitle(text: string, about: string) {
  const todo = withoutEnd(plain(text)).replace(/ myself$/i, "");
  return !todo.includes(" ") && about ? `${todo} ${about}` : todo;
}

function decisionTitle(input: { question: string; summary: string; about: string }) {
  const sentences = plain(input.question).split(SENTENCE);
  const asked = sentences.findLast((sentence) => sentence.endsWith("?")) ?? sentences.at(-1) ?? "";
  // A summary often opens with the subject and ends in the question itself.
  const [lead = ""] = plain(input.summary).split(SENTENCE);
  const before = sentences[0] === asked ? "" : (sentences[0] ?? "");
  const fact = withoutEnd(lead && !lead.endsWith("?") ? lead : before);
  if (STOCK_QUESTION.test(withoutEnd(asked)))
    return input.about ? decideOn(input.about) : fact || asked;
  const todo = action(asked) ?? (input.about ? decideOn(input.about) : asked);
  if (input.about && / it$/i.test(todo)) return todo.replace(/ it$/i, ` ${input.about}`);
  // A bare number or pronoun needs the summary to say what it is about.
  const bare = POINTS_BACK.test(todo)
    ? todo.length <= 60
    : todo.length <= 24 && (todo.includes("#") || todo.split(" ").length <= 2);
  // "Decide how to reply" leaves out to whom.
  if (!bare && !/^Decide \w+ to \S+(?: up)?$/.test(todo)) return todo;
  const reference = /#\d+/.exec(todo)?.[0];
  const what = reference && fact.startsWith(reference) ? fact.slice(reference.length).trim() : fact;
  const detail = input.about || what;
  if (!detail || todo.includes(detail) || detail.toLowerCase().includes(todo.toLowerCase()))
    return todo;
  return todo.endsWith("?") ? `${todo} ${detail}` : `${todo}: ${detail}`;
}

type AskedQuestion = Pick<
  OrchestrationV2UserInputQuestion,
  "header" | "question" | "forkTask" | "forkFacts" | "forkReportItemId"
>;

export function inboxQuestionTitle(question: AskedQuestion): string {
  if (question.forkFacts?.title) return question.forkFacts.title;
  const about = subject(question.header, question.forkReportItemId);
  return (
    fit(
      question.forkTask
        ? taskTitle(question.question, about)
        : decisionTitle({ question: question.question, summary: "", about }),
    ) || fit(plain(question.question) || question.question)
  );
}

export function inboxItemTitle(item: ForkBotItem): string {
  if (item.title) return item.title;
  return (
    fit(
      item.kind === "do" || !item.question
        ? taskTitle(item.summary, "")
        : decisionTitle({ question: item.question, summary: item.summary, about: "" }),
    ) || item.summary
  );
}

const GREETING =
  /^(?:hey|hi|hiya|hello|yo|good (?:morning|afternoon|evening))\b[^,.!?\n]{0,30}[,.!]+\s*/i;

/** A draft without a title is told apart by how it starts, past the greeting. */
function withOpening(act: string, text: string | null | undefined) {
  const said = plain((text ?? "").trim());
  const opening = said.replace(GREETING, "") || said;
  return fit(opening ? `${act}: ${opening}` : act);
}

export function inboxDraftTitle(draft: {
  readonly platform: string;
  readonly recipientName: string;
  readonly recipientAddress: string;
  readonly subject: string | null;
  readonly title?: string | null | undefined;
  readonly text?: string | null | undefined;
}): string {
  if (draft.title?.trim()) return draft.title.trim();
  const name = draft.recipientName.trim() || draft.recipientAddress.trim() || "them";
  if (draft.platform === "gmail")
    return fit(draft.subject?.trim() ? `Email ${name}: ${draft.subject.trim()}` : `Email ${name}`);
  if (draft.platform === "slack")
    return withOpening(
      name.startsWith("#") ? `Post in ${name}` : `Message ${name} on Slack`,
      draft.text,
    );
  return withOpening(`Text ${name}`, draft.text);
}

/**
 * What a bot says it is about, as the list names it. Its `access` is not the list's: that one is a
 * credential, which other threads and agents never see and no reply box answers.
 */
const SAID: Readonly<Record<string, string>> = {
  choice: "decision",
  payment: "payment",
  money: "money",
  access: "security",
  content: "review",
};

/**
 * For requests from before bots could say `money` or `access`. Words for money and for content were
 * tried and left out: they fitted the requests they were written from and hardly any others.
 */
const OLDER_WORDS: ReadonlyArray<readonly [string, RegExp]> = [
  ["code", /^(?:approve|ship|land|merge|review)\b.*(?:\bPR\b|pull request|#\d+)/i],
  [
    "security",
    /\b(?:passwords?|two-factor|2fa|secret key|secrets|leaked|tokens?|api keys?|recovery email|1password)\b/i,
  ],
  ["review", /^review\b/i],
  [
    "date",
    /^(?:decide when|pick which (?:day|date|time|weekend)|which weekend|schedule|reschedule)\b|^pick (?!how|whether|where)(?:\S+ ){1,6}(?:day|date|weekend)$/i,
  ],
];

/**
 * Until bots could say `payment`, a question whose yes pays was `money`. One last written before
 * then is read by its title. Delete this once none of those is open, from February 2027 on.
 */
const PAYMENT_KIND_SINCE = Date.parse("2027-01-04T00:00:00Z");
const OLDER_PAYMENT = /^(?:pay|refund|transfer|order|buy)\b/i;
const saidOrPaid = (category: string | undefined, title: string, writtenAt: string | undefined) =>
  category === "money" &&
  OLDER_PAYMENT.test(title) &&
  !(writtenAt !== undefined && Date.parse(writtenAt) >= PAYMENT_KIND_SINCE)
    ? "payment"
    : category;

export function inboxCategory(input: {
  readonly category?: string | undefined;
  readonly task?: boolean | undefined;
  readonly access?: boolean | undefined;
  readonly command?: boolean | undefined;
  readonly pullRequest?: unknown;
  readonly payment?: unknown;
  readonly title: string;
  /** It carries a message to send. */
  readonly message?: boolean | undefined;
}): string {
  const { category, title } = input;
  // What a request is made of cannot be misread, so it wins over what its bot calls it.
  if (input.command) return "command";
  if (input.access) return "access";
  if (input.task) return "task";
  if (input.pullRequest) return "code";
  if (input.payment) return "payment";
  // Times to pick stay together, also when a message comes out of them.
  if (category === "date" || category === "scheduling") return "date";
  if (input.message) return "message";
  const said = category && SAID[category];
  if (said) return said;
  // Money and security had to be called a decision, so that word says nothing.
  const known = category === "review" ? category : "decision";
  const older = OLDER_WORDS.find(([, words]) => words.test(title))?.[0];
  return older === "code" || older === "security" || known === "decision"
    ? (older ?? known)
    : known;
}

/** Its kind, and for one that carries a message where that goes out. */
type InboxKind = Pick<ForkInboxRow, "category" | "sendsBy">;
const kindOf = (category: string, asked: AskedOfUser): InboxKind => {
  const sendsBy = category === "message" ? forkMessageApp(asked) : undefined;
  return { category, ...(sendsBy ? { sendsBy } : {}) };
};

export function inboxQuestionKind(
  question: OrchestrationV2UserInputQuestion,
  title: string,
): InboxKind {
  const { forkFacts } = question;
  const asked = { ...question, title, context: question.forkContext };
  return kindOf(
    inboxCategory({
      title,
      message: carriesForkMessage(asked),
      pullRequest: forkFacts?.pullRequest,
      payment: forkFacts?.payment,
      category: saidOrPaid(forkFacts?.category, title, question.forkAuthor?.at),
      task: question.forkTask,
      access: Boolean(question.forkSignInInstanceId || question.forkManualAuth),
      command: Boolean(question.forkPreparedAction),
    }),
    asked,
  );
}

export function inboxItemKind(item: ForkBotItem, title: string): InboxKind {
  const asked = { ...item, title };
  return kindOf(
    inboxCategory({
      title,
      message: carriesForkMessage(asked),
      pullRequest: item.pullRequest,
      category: saidOrPaid(item.category, title, item.since),
      task: item.kind === "do",
      access: item.manualAuth,
    }),
    asked,
  );
}
