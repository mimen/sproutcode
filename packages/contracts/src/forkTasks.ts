// fork: tasks. The part of an agent's work that only the user can do, kept apart from the thread
// it came from so it outlives that thread.
import * as Schema from "effect/Schema";

import { IsoDateTime, PositiveInt, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ForkBotId } from "./forkBots.ts";

export const ForkTaskId = TrimmedNonEmptyString.pipe(Schema.brand("ForkTaskId"));
export type ForkTaskId = typeof ForkTaskId.Type;

/** How the user does it, which is what lets them do several alike in one go. */
export const ForkTaskKind = Schema.Literals(["conversation", "computer", "errand", "hands"]);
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

export const ForkTaskContentFields = {
  title: line(80),
  kind: ForkTaskKind.annotate({
    description:
      "conversation: talk to someone, by phone, video or in person. computer: on a screen. errand: go somewhere. hands: physical work.",
  }),
  part: line(500).annotate({ description: "The one thing left for the user." }),
  doneWhen: line(300).annotate({ description: "How they know it is finished." }),
  minutes: Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 480 })),
  did: list(line(300), 10)
    .check(Schema.isMinLength(1))
    .annotate({ description: "What you already finished, one step each. True facts only." }),
  why: ForkTaskWhy.annotate({
    description:
      "voice: they only talk to the user. identity: the user must sign or prove who they are. place: be somewhere. hands: physical work. choice: judge it in person.",
  }),
  stopped: line(500).annotate({ description: "What keeps an agent from doing this part." }),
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
  questions: Schema.optional(list(line(300), 10)).annotate({
    description: "What the user should find out. Each gets an answer box.",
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

/** What is missing before the user could do it, or null. */
export function forkTaskGap(task: ForkTaskContent): string | null {
  const { contact, person, place, links } = task;
  if (task.kind === "conversation" && !contact && !person)
    return "A conversation needs contact or person: who the user talks to.";
  if (task.kind === "conversation" && !(contact?.phone || contact?.email || place || links?.length))
    return "Say how to reach them: contact.phone, contact.email, a place, or a link to the video call. Find it first.";
  if ((task.kind === "errand" || task.kind === "hands") && !task.place)
    return "This kind needs place: where the user has to be.";
  if (task.why === "voice" && task.kind !== "conversation")
    return "voice is only for a conversation. Choose the reason that fits, or keep the work.";
  if (new Set(task.questions).size !== (task.questions?.length ?? 0))
    return "Two of the questions are the same.";
  if (task.deadline && task.notBefore && task.notBefore > task.deadline.date)
    return "notBefore is after the deadline.";
  return null;
}

/** What the user said when they finished with it. */
export const ForkTaskResult = Schema.Struct({
  /** In the order of `questions`. Empty for one left open. */
  answers: Schema.optional(Schema.Array(Schema.String)),
  note: Schema.optional(Schema.String),
  reason: Schema.optional(ForkTaskHandBackReason),
});
export type ForkTaskResult = typeof ForkTaskResult.Type;

/** As saved and shown. An app or server behind on updates still reads a kind it does not know. */
export const ForkTaskSaved = Schema.Struct({
  ...ForkTaskContentFields,
  kind: TrimmedNonEmptyString,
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
});
export type ForkTask = typeof ForkTask.Type;

/** Every open task on this server, and those that ended lately, newest first. */
export const ForkTasksSnapshot = Schema.Struct({
  open: Schema.Array(ForkTask),
  recent: Schema.Array(ForkTask),
});
export type ForkTasksSnapshot = typeof ForkTasksSnapshot.Type;

const Note = Schema.optional(Schema.String.check(Schema.isMaxLength(4000)));
export const ForkTaskAction = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("done"),
    answers: Schema.optional(
      Schema.Array(Schema.String.check(Schema.isMaxLength(2000))).check(Schema.isMaxLength(10)),
    ),
    note: Note,
  }),
  Schema.Struct({
    type: Schema.Literal("hand-back"),
    reason: Schema.optional(ForkTaskHandBackReason),
    note: Note,
  }),
  Schema.Struct({ type: Schema.Literal("drop") }),
  Schema.Struct({ type: Schema.Literal("undo") }),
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
  failed: "The task could not be saved.",
} as const;

export class ForkTaskError extends Schema.TaggedError<ForkTaskError>()("ForkTaskError", {
  reason: Schema.Literals(Object.keys(MESSAGES) as Array<keyof typeof MESSAGES>),
}) {
  override get message(): string {
    return MESSAGES[this.reason];
  }
}
