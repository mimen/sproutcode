// fork: tasks. The part of an agent's work that only the user can do, kept apart from the thread
// it came from so it outlives that thread.
import * as Schema from "effect/Schema";

import { IsoDateTime, PositiveInt, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ChatAttachment } from "./chatAttachment.ts";
import { ForkBotId } from "./forkBots.ts";
import { FORK_FEEDBACK_WORDS_MAX, ForkGivenFeedback } from "./forkFeedback.ts";
import { ForkUpdateRating } from "./forkUpdates.ts";
import {
  ForkTaskPayment,
  hasFullAccount,
  hasFullCard,
  hasNamedAccount,
  isPaymentLink,
  needsPaymentLink,
  toldLine,
} from "./forkTaskPayment.ts";

export const ForkTaskId = TrimmedNonEmptyString.pipe(Schema.brand("ForkTaskId"));
export type ForkTaskId = typeof ForkTaskId.Type;

/** How the user does it, which is what lets them do several alike in one go. */
export const ForkTaskKind = Schema.Literals([
  "conversation",
  "computer",
  "errand",
  "hands",
  "payment",
]);
export type ForkTaskKind = typeof ForkTaskKind.Type;

/** The only reasons a person is needed. Being stuck is not one of them. */
export const ForkTaskWhy = Schema.Literals(["voice", "identity", "place", "hands", "choice"]);
export type ForkTaskWhy = typeof ForkTaskWhy.Type;

export const ForkTaskHandBackReason = Schema.Literals([
  "agent-can",
  "user-cannot",
  "missing",
  "not-needed",
]);
export type ForkTaskHandBackReason = typeof ForkTaskHandBackReason.Type;

/** `preparing` and `ready` are open. The user ends a task, except `withdrawn`, which its agent does. */
export const ForkTaskState = Schema.Literals([
  "preparing",
  "ready",
  "done",
  "handed-back",
  "dropped",
  "withdrawn",
]);
export type ForkTaskState = typeof ForkTaskState.Type;

export const isForkTaskOpen = (state: ForkTaskState) => state === "preparing" || state === "ready";

const line = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));
const list = <S extends Schema.Top>(item: S, max: number) =>
  Schema.Array(item).check(Schema.isMaxLength(max));
/** A calendar day, without a time or a zone. */
const Day = Schema.String.check(
  Schema.isPattern(/^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/),
);

/** Past this a task is probably several. */
export const FORK_TASK_LONG_MINUTES = 90;

const ForkTaskOption = Schema.Struct({
  label: line(80),
  description: Schema.optional(line(300)),
});

/** What to ask once they picked an outcome. Any answer can be typed, also beside options. */
export const ForkTaskQuestion = Schema.Struct({
  id: line(40),
  label: toldLine(30, "Two or three words."),
  question: line(200),
  options: Schema.optional(list(ForkTaskOption, 6).check(Schema.isMinLength(2))),
});
export type ForkTaskQuestion = typeof ForkTaskQuestion.Type;

/** One way the task can turn out, as a question's option reads. */
export const ForkTaskOutcome = Schema.Struct({
  ...ForkTaskOption.fields,
  questions: Schema.optional(list(ForkTaskQuestion, 3)),
  /** It goes out only with a note or a file. */
  words: Schema.optional(Schema.Boolean),
  /** Only on a payment whose details changed: its bot asks the payee first, and nothing is paid. */
  confirms: Schema.optional(Schema.Boolean).annotate({
    description:
      "Only when payment details changed: you then ask the payee. Label it as that, such as Ask Dana to confirm it.",
  }),
});
export type ForkTaskOutcome = typeof ForkTaskOutcome.Type;

export const ForkTaskContentFields = {
  title: line(80),
  kind: ForkTaskKind.annotate({
    description:
      "conversation: talk to someone, by phone, video or in person. computer: on a screen. errand: go somewhere. hands: physical work. payment: pay one person one amount.",
  }),
  /** Left out of a payment that says it all. Any other task is refused without it. */
  part: Schema.optional(toldLine(500, "The one thing left for the user.")),
  doneWhen: toldLine(300, "How they know it is finished."),
  minutes: Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 480 })),
  did: list(line(300), 10)
    .check(Schema.isMinLength(1))
    .annotate({ description: "What you already finished, one step each. True facts only." }),
  why: ForkTaskWhy.annotate({
    description:
      "voice: they only talk to the user. identity: the user must sign or prove who they are. place: be somewhere. hands: physical work. choice: judge it in person.",
  }),
  stopped: toldLine(500, "What keeps an agent from doing this part."),
  payment: Schema.optional(ForkTaskPayment).annotate({
    description:
      "Only for a payment. One task per payee. `part` only for what this doesn't say. Its first outcome is that it is paid, with no questions.",
  }),
  person: Schema.optional(line(120)).annotate({
    description: "Who else has to be there or picks up.",
  }),
  place: Schema.optional(
    Schema.Struct({ name: line(120), address: Schema.optional(line(300)) }),
  ).annotate({
    description:
      "Where to be. Required for errand and hands. Only the user sees it, so give the full address.",
  }),
  hours: Schema.optional(line(200)).annotate({
    description: 'When it can be done, such as "Weekdays 8 AM to 4:30 PM Pacific".',
  }),
  deadline: Schema.optional(Schema.Struct({ date: Day, lost: line(300) })).annotate({
    description: "Only a real date set by someone outside, and what is lost after it.",
  }),
  notBefore: Schema.optional(Day).annotate({
    description: "The first day it can be done. Without a date, say what it waits for in hours.",
  }),
  contact: Schema.optional(
    Schema.Struct({
      name: line(120),
      company: Schema.optional(line(120)),
      phone: Schema.optional(line(40)),
      email: Schema.optional(line(200)),
    }),
  ).annotate({ description: "Who to talk to. A phone number as people write it." }),
  script: Schema.optional(line(4000)).annotate({ description: "What to say." }),
  question: Schema.optional(line(120)).annotate({
    description: 'Asked once they did it, such as "Did you get the PDF?".',
  }),
  outcomes: Schema.optional(list(ForkTaskOutcome, 4).check(Schema.isMinLength(2))).annotate({
    description:
      "How it can turn out, likeliest first, in their words. questions: follow-ups, only where you need the answer to go on. That you should do it, or that they won't, is always offered.",
  }),
  facts: Schema.optional(list(Schema.Struct({ label: line(60), value: line(300) }), 12)).annotate({
    description:
      "What they will be asked for, such as an account number. Never a password or code.",
  }),
  links: Schema.optional(
    list(
      Schema.Struct({
        label: line(120),
        url: line(2000).check(Schema.isPattern(/^https?:\/\//i)),
      }),
      10,
    ),
  ),
  bring: Schema.optional(list(line(120), 12)),
} as const;
export const ForkTaskContent = Schema.Struct(ForkTaskContentFields);
export type ForkTaskContent = typeof ForkTaskContent.Type;

/** What is wrong with a payment, or null. */
function paymentGap({ kind, payment, ...task }: ForkTaskContent, ready: boolean): string | null {
  if (kind !== "payment")
    return payment || task.outcomes?.some(({ confirms }) => confirms)
      ? "payment and confirms are only for the kind payment."
      : null;
  if (!payment) return "This kind needs payment: who, how much, for what and how.";
  const facts = task.facts ?? [];
  const texts = [
    task.title,
    task.part ?? "",
    task.doneWhen,
    task.stopped,
    task.script ?? "",
  ].concat(
    task.did,
    facts.map(({ value }) => value),
    // An invoice has a long number of its own.
    [payment.payee, payment.for],
  );
  if (
    [payment.method, payment.to ?? "", payment.payeeNote ?? ""].some(hasFullAccount) ||
    texts.some(hasFullCard) ||
    [...texts, ...facts.map(({ label, value }) => `${label} ${value}`)].some(hasNamedAccount)
  )
    return "Leave out the full card or account number. The last four digits are enough. Write a phone number as people do, such as (619) 555-0100.";
  if (!isPaymentLink(payment)) {
    if (!payment.to) return "Say in to where the money goes, such as a phone number or @handle.";
  } else if (!task.links?.length) return "A payment link needs the address of the page in links.";
  if (ready && needsPaymentLink(payment) && !task.links?.length)
    return "Say where the full details are, with a link in links: the saved payee, the invoice or a 1Password item. If there is none, use ready:false and say in stopped what is missing.";
  if (needsPaymentLink(payment) && task.links?.some(({ url }) => !/^https:/i.test(url)))
    return "Every link of this payment has to start with https.";
  if (payment.payeeDetails !== "known" && !payment.payeeNote)
    return "Say in payeeNote what is new, where earlier payments went, and how the new details arrived.";
  const confirming = task.outcomes?.filter(({ confirms }) => confirms).length ?? 0;
  if (confirming !== (payment.payeeDetails === "changed" ? 1 : 0) || task.outcomes?.[0]?.confirms)
    return "A payment with changed details needs one outcome with confirms:true, after the first: you ask the payee to confirm the change. Its label is what you then do, such as Ask Dana to confirm it. No other payment has one.";
  if (task.outcomes?.some((outcome, index) => outcome.words && (index === 0 || outcome.confirms)))
    return "Paying, and asking the payee to confirm, take no words. Use words on another outcome.";
  if (task.outcomes?.[0]?.questions?.length)
    return "The first outcome of a payment is that it is paid, and asks nothing more.";
  return null;
}

/** What is missing before the user could do it, or null. */
export function forkTaskGap(task: ForkTaskContent, ready = true): string | null {
  const payment = paymentGap(task, ready);
  if (payment) return payment;
  if (!task.payment && !task.part) return "Say in part the one thing left for the user.";
  const { contact, person, place, links } = task;
  if (task.kind === "conversation" && !contact && !person)
    return "A conversation needs contact or person: who the user talks to.";
  if (task.kind === "conversation" && !(contact?.phone || contact?.email || place || links?.length))
    return "Say how to reach them: contact.phone, contact.email, a place, or a link to the video call. Find it first.";
  if ((task.kind === "errand" || task.kind === "hands") && !task.place)
    return "This kind needs place: where the user has to be.";
  if (task.why === "voice" && task.kind !== "conversation")
    return "voice is only for a conversation. Choose the reason that fits, or keep the work.";
  const outcomes = task.outcomes ?? [];
  if (new Set(outcomes.map(({ label }) => label.toLowerCase())).size !== outcomes.length)
    return "Two of the outcomes have the same label.";
  for (const { label, questions = [] } of outcomes) {
    if (new Set(questions.map(({ id }) => id)).size !== questions.length)
      return `Two questions of the outcome "${label}" have the same id.`;
    for (const { question, options = [] } of questions)
      if (new Set(options.map((option) => option.label.toLowerCase())).size !== options.length)
        return `Two options of "${question}" have the same label.`;
  }
  if (task.deadline && task.notBefore && task.notBefore > task.deadline.date)
    return "notBefore is after the deadline.";
  return null;
}

/** What the user said when they finished with it. */
export const ForkTaskResult = Schema.Struct({
  /** For a task with its own `questions`, in their order. Empty for one left open. */
  answers: Schema.optional(Schema.Array(Schema.String)),
  note: Schema.optional(Schema.String),
  reason: Schema.optional(ForkTaskHandBackReason),
  /** The label of the outcome they picked. */
  outcome: Schema.optional(Schema.String),
  /** Their answers to its questions, by id. One they skipped is left out. */
  fields: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  files: Schema.optional(Schema.Array(ChatAttachment)),
});
export type ForkTaskResult = typeof ForkTaskResult.Type;

/** As saved and shown. An app or server behind on updates still reads a kind it does not know. */
export const ForkTaskSaved = Schema.Struct({
  ...ForkTaskContentFields,
  kind: TrimmedNonEmptyString,
  /** Always there. One task without it makes the whole list unreadable to an older app. */
  part: TrimmedNonEmptyString,
  /** From before outcomes: each had an answer box of its own. Bots no longer send these. */
  questions: Schema.optional(Schema.Array(Schema.String)),
});
export type ForkTaskSaved = typeof ForkTaskSaved.Type;

export const ForkTask = Schema.Struct({
  ...ForkTaskSaved.fields,
  id: ForkTaskId,
  threadId: ThreadId,
  botId: ForkBotId,
  state: ForkTaskState,
  /** Moves with every change. An action against an older one is refused. */
  version: PositiveInt,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  result: Schema.optional(ForkTaskResult),
  /** Set by the user only. Out of their way until then. */
  snoozedUntil: Schema.optional(IsoDateTime),
  /** They wrote to its bot without finishing it. Gone once the bot gives it again. */
  waitingSince: Schema.optional(IsoDateTime),
  /** What the user did could not be told to its bot yet. T3 keeps trying. */
  untold: Schema.optional(Schema.Boolean),
  /** What the user thought of being given it. Apps show it, and it changes nothing about the task. */
  feedback: Schema.optional(ForkGivenFeedback),
});
export type ForkTask = typeof ForkTask.Type;

/** Every open task on this server, and those that ended lately, newest first. */
export const ForkTasksSnapshot = Schema.Struct({
  open: Schema.Array(ForkTask),
  recent: Schema.Array(ForkTask),
  /** Its server takes feedback on tasks. */
  rates: Schema.optional(Schema.Literal(true)),
});
export type ForkTasksSnapshot = typeof ForkTasksSnapshot.Type;

const Note = Schema.optional(Schema.String.check(Schema.isMaxLength(4000)));
const Files = Schema.optional(Schema.Array(ChatAttachment).check(Schema.isMaxLength(20)));
export const ForkTaskAction = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("done"),
    answers: Schema.optional(
      Schema.Array(Schema.String.check(Schema.isMaxLength(2000))).check(Schema.isMaxLength(10)),
    ),
    note: Note,
    outcome: Schema.optional(line(80)),
    fields: Schema.optional(Schema.Record(line(40), Schema.String.check(Schema.isMaxLength(2000)))),
    files: Files,
  }),
  Schema.Struct({
    type: Schema.Literal("hand-back"),
    reason: Schema.optional(ForkTaskHandBackReason),
    note: Note,
    files: Files,
  }),
  Schema.Struct({ type: Schema.Literal("drop"), note: Note, files: Files }),
  /** Words or files for its bot. The task stays open and waits for the bot. */
  Schema.Struct({ type: Schema.Literal("reply"), note: Note, files: Files }),
  /** Null brings it back now. */
  Schema.Struct({ type: Schema.Literal("snooze"), until: Schema.NullOr(IsoDateTime) }),
  Schema.Struct({ type: Schema.Literal("undo") }),
  /** More or less like this, or null to take that back. The task and its version stay as they are. */
  Schema.Struct({
    type: Schema.Literal("rate"),
    rating: Schema.NullOr(ForkUpdateRating),
    reason: Schema.optional(line(200)),
    words: Schema.optional(line(FORK_FEEDBACK_WORDS_MAX)),
  }),
]);
export type ForkTaskAction = typeof ForkTaskAction.Type;

export const ForkTaskActInput = Schema.Struct({
  taskId: ForkTaskId,
  version: PositiveInt,
  action: ForkTaskAction,
});
export type ForkTaskActInput = typeof ForkTaskActInput.Type;

const MESSAGES = {
  gone: "This task no longer exists.",
  changed: "This task changed. Look at it again first.",
  closed: "This task is already closed.",
  open: "This task is still open.",
  withdrawn: "Its bot took this task back.",
  empty: "Write something or add a file first.",
  told: "Its bot already has this.",
  failed: "The task could not be saved.",
} as const;

export class ForkTaskError extends Schema.TaggedError<ForkTaskError>()("ForkTaskError", {
  reason: Schema.Literals(Object.keys(MESSAGES) as Array<keyof typeof MESSAGES>),
}) {
  override get message(): string {
    return MESSAGES[this.reason];
  }
}

/** What every app offers: a task given without outcomes has one, which asks its old questions. */
export const forkTaskOutcomes = (
  task: Pick<ForkTaskSaved, "outcomes" | "questions">,
  /** In the app's own language. */
  done: string,
): readonly ForkTaskOutcome[] =>
  task.outcomes ?? [
    {
      label: done,
      questions: (task.questions ?? []).map((question, index) => ({
        id: `question-${index}`,
        label: question,
        question,
      })),
    },
  ];

/** What a payment without a part is saved with. Plain, so every app and server writes it the same. */
export const forkPaymentPart = ({
  payee,
  amount,
  currency,
}: Pick<ForkTaskPayment, "payee" | "amount" | "currency">) =>
  `Pay ${payee} ${currency === "USD" ? "$" : `${currency} `}${amount.replace(/\.00?$/, "")}.`;

/** What the page says above a task's card. Null where a payment's card says all of it. */
export const forkTaskPart = ({ part, payment }: Pick<ForkTaskSaved, "part" | "payment">) =>
  payment && part === forkPaymentPart(payment) ? null : part;
