import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import {
  CommandId,
  type EnvironmentId,
  MessageId,
  RuntimeRequestId,
  ThreadId,
  type TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type {
  ForkCommaDraftAction,
  ForkCommaDraftActInput,
  ForkCommaDraftActResult,
} from "@t3tools/contracts/forkCommaDrafts";
import type { ForkInboxAct } from "@t3tools/contracts/forkInbox";
import { isForkSnoozedForever } from "@t3tools/contracts/forkSnoozeNews";
import type { ForkInboxItemResult } from "@t3tools/contracts/forkInboxList";
import { forkUpdateKey, type ForkUpdateRating } from "@t3tools/contracts/forkUpdates";
import type { ForkOfferTimes } from "@t3tools/contracts/forkCalendar";
import type { ForkInboxTalkRun, ForkInboxTalkSend } from "@t3tools/contracts/forkInboxTalk";
import { forkInboxReply } from "@t3tools/contracts/forkBots";
import {
  type ForkPullRequestState,
  forkPullRequestEnding,
  forkPullRequestEnds,
} from "@t3tools/contracts/forkInboxPullRequest";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import type {
  ProviderInteractionMode,
  ProviderUserInputAnswers,
  RuntimeMode,
  UserInputAttachments,
} from "@t3tools/contracts/providerPolicy";
import type { ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { SecretRequestAnswerInput } from "@t3tools/contracts/secretRequest";
import * as Schema from "effect/Schema";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { thrownErrorMessage } from "../errors/index.ts";
import { accessReason } from "../forkAccessCard.ts";
import { scopeThreadRef } from "../environment/scoped.ts";
import type {
  CancelQueuedRunInput,
  DismissThreadUserInputInput,
  InterruptThreadTurnInput,
  RespondToThreadUserInputInput,
  StartThreadTurnInput,
  ThreadCommandInput,
} from "../operations/commands.ts";
import { EnvironmentRpcUnavailableError } from "../rpc/client.ts";
import {
  type CommaDraftEdit,
  commaDraftFields,
  commaDraftMovedLine,
  FORK_BOT_DISMISS_TEXT,
} from "./forkBots.ts";
import type { ForkCommaDraftCommand } from "./forkCommaDraftCommand.ts";
import { type ForkInboxBriefingEntry, forkInboxBriefingId } from "./forkInboxBriefings.ts";
import { forkInboxUpdateId } from "./forkInboxAtoms.ts";
import { forkInboxUpdateItem, forkInboxUpdateTalkId } from "./forkInboxUpdates.ts";
import type { ForkInboxTalkItem } from "./forkInboxExchange.ts";
import type { ForkFeedbackInput } from "./forkItemFeedback.ts";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
} from "./forkInboxList.ts";
import type {
  ForkInboxDid,
  ForkInboxHolding,
  ForkInboxMessage,
  ForkInboxOutcome,
  ForkInboxSession,
  ForkInboxSubmission,
  ForkInboxSubmissionKind,
  ForkInboxSubmitted,
} from "./forkInboxSession.ts";
import {
  type ForkInboxDraftItem,
  type ForkInboxQuestionItem,
  type ForkInboxSecretItem,
  forkInboxThreadBrief,
} from "./forkInboxText.ts";
import { forkAccepts } from "./forkInvite.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "./runtime.ts";

type Target = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

interface MessageJob extends Target {
  readonly type: "message";
  readonly commandId: CommandId;
  readonly messageId: MessageId;
  readonly text: string;
  /** The item these words are about, which they leave open. */
  readonly talk?: ForkInboxTalkSend | undefined;
  /** When the user pressed Send, by this device's clock. */
  readonly typedAt?: number | undefined;
  readonly attachments: readonly ChatAttachment[];
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
}
interface ActJob extends Target {
  readonly type: "act";
  readonly commandId: CommandId;
  readonly change: ForkInboxAct["change"];
}

/**
 * What a submission does, as plain data. Its ids are chosen when it is made, so the server knows a
 * repeat of it for the same command and runs it once.
 */
export type ForkInboxJob =
  | (Target & {
      readonly type: "answer";
      readonly commandId: CommandId;
      readonly requestId: RuntimeRequestId;
      readonly answers: ProviderUserInputAnswers;
      readonly attachmentsByQuestionId?: UserInputAttachments | undefined;
      readonly modelSelection?: ModelSelection | undefined;
      readonly forkOffer?: ForkOfferTimes | undefined;
      readonly forkAnsweredIn?: ThreadId | undefined;
      /** It turns the question down, so what was typed as an answer was not sent. */
      readonly dismisses?: true;
    })
  | (Target & {
      readonly type: "dismiss";
      readonly commandId: CommandId;
      readonly requestId: RuntimeRequestId;
      readonly forkRevision?: number | undefined;
    })
  | (Target & {
      readonly type: "draft";
      readonly turnItemId: TurnItemId;
      readonly expected: NonNullable<ForkCommaDraftActInput["expected"]>;
      readonly action: ForkCommaDraftAction;
      readonly forkAnsweredIn?: ThreadId | undefined;
      readonly recipientName: string;
      /** The draft as it was on screen, for the user's words to go back into it. */
      readonly written?: Pick<
        ForkInboxDraftItem,
        "text" | "subject" | "to" | "cc" | "recipientAddress" | "platform"
      >;
    })
  | (Target & {
      readonly type: "decline";
      readonly turnItemId: TurnItemId;
      readonly forkRevision?: number | undefined;
    })
  | (Target & {
      readonly type: "snooze";
      readonly commandId: CommandId;
      readonly what:
        | { readonly requestId: RuntimeRequestId; readonly revision: number }
        | { readonly itemId: string };
      readonly snoozedUntil: string;
    })
  | MessageJob
  | {
      readonly type: "acknowledge";
      readonly batches: readonly { readonly reply?: MessageJob; readonly read: ActJob }[];
    };

export const forkInboxJobMachines = (job: ForkInboxJob): readonly EnvironmentId[] =>
  job.type === "acknowledge"
    ? job.batches.map(({ read }) => read.environmentId)
    : [job.environmentId];

export interface ForkInboxNotice {
  readonly type: "error" | "success";
  readonly title: string;
  readonly description?: string;
  /** A thread the notice offers to open. */
  readonly thread?: ScopedThreadRef;
  /** The entry it says something about, by its id. */
  readonly about?: string;
}

type Run<Input, A = unknown> = (value: {
  readonly environmentId: EnvironmentId;
  readonly input: Input;
}) => Promise<AtomCommandResult<A, unknown>>;

/** What each app brings: its commands, its stores, and its way to tell the user something. */
export interface ForkInboxClient {
  readonly respond: Run<RespondToThreadUserInputInput>;
  readonly dismiss: Run<DismissThreadUserInputInput>;
  readonly startTurn: Run<StartThreadTurnInput>;
  readonly actOnInbox: Run<ThreadCommandInput & { readonly change: ForkInboxAct["change"] }>;
  readonly snoozeQuestion: Run<
    ThreadCommandInput & {
      readonly requestId: RuntimeRequestId;
      readonly revision: number;
      readonly snoozedUntil: string | null;
    }
  >;
  readonly snoozeItem: Run<
    ThreadCommandInput & { readonly itemId: string; readonly snoozedUntil: string | null }
  >;
  readonly actOnDraft: Run<ForkCommaDraftCommand, ForkCommaDraftActResult>;
  readonly answerSecret: Run<SecretRequestAnswerInput>;
  /** An edit to a draft that Comma does not have yet, in an app that keeps one. */
  readonly readDraftEdit?:
    | ((environmentId: EnvironmentId, item: ForkInboxDraftItem) => CommaDraftEdit | null)
    | undefined;
  /** The times as the user changed them on a calendar, or undefined where they did not. */
  readonly readTimes?:
    | ((target: Target, item: ForkInboxQuestionItem) => ForkOfferTimes["windows"] | undefined)
    | undefined;
  readonly interruptTurn: Run<InterruptThreadTurnInput>;
  readonly cancelQueuedRun: Run<CancelQueuedRunInput>;
  readonly scheduleTask: Run<ScheduledTaskUpsertInput>;
  readonly readThread: (ref: ScopedThreadRef) => EnvironmentThreadShell | null;
  /** Resolves false where the list could not be read. */
  readonly refresh: (environmentId: EnvironmentId) => Promise<boolean | void>;
  /**
   * An entry as the list last read has it. With it, what was sent stays out of the list until a read
   * shows that the server moved it, so an older read never puts it back for a moment.
   */
  readonly listed?: ((entry: ForkInboxSubject) => ForkInboxListed | null) | undefined;
  /** Typed words can be undone before they leave, as answers can. */
  readonly undoesReplies?: boolean;
  readonly readItem: (entry: ForkInboxEntry) => Promise<ForkInboxItemResult | null>;
  readonly newId: () => string;
  readonly messages: M;
  readonly notify: (notice: ForkInboxNotice) => void;
  /** The server took it: what the app kept in case it did not can go. */
  readonly onSent?: ((job: ForkInboxJob, closes: readonly string[]) => void) | undefined;
  readonly creationSource?: StartThreadTurnInput["creationSource"];
  /** The session keeps what finds no connection, so there is nothing to report about it yet. */
  readonly holds?: boolean;
}

const TAKE_BACK =
  "I take back what I chose here. Stop acting on it and undo what you can. Tell me about anything you can't undo. The question is open again in my Inbox, so don't ask it a second time.";

const isUnavailable = Schema.is(EnvironmentRpcUnavailableError);

/** Why Comma did not take an action, in its own words, or null when the failure was not its. */
export const commaDraftErrorMessage = (failure: unknown): string | null =>
  typeof failure === "object" &&
  failure !== null &&
  "_tag" in failure &&
  failure._tag === "ForkCommaDraftError" &&
  "message" in failure &&
  typeof failure.message === "string"
    ? failure.message
    : null;

/** The server names an agent's model setup and project by their ids, which tell the user nothing. */
const MODEL_OFF = /^Provider instance ".+" is disabled for project /;

/** Why the server did not take something, in words for the user. */
function forkInboxRefusal(failure: unknown, m: M): string {
  const message = thrownErrorMessage(failure, m);
  if (message !== null && MODEL_OFF.test(message))
    return m(msg("This agent's model is turned off for its project. Turn it on, then try again."));
  return message ?? m(msg("Failed to send the answer."));
}

const SENT: ForkInboxOutcome = { type: "sent" };
const refused = (error: string): ForkInboxOutcome => ({ type: "refused", error });

function forkInboxOutcomeOf(
  result: AtomCommandResult<unknown, unknown>,
  explain: (failure: unknown) => string,
): ForkInboxOutcome {
  if (result._tag === "Success") return SENT;
  if (isAtomCommandInterrupted(result)) return { type: "unknown", error: explain(null) };
  const failure = squashAtomCommandFailure(result);
  const error = explain(failure);
  if (isAtomCommandOutcomeUnknown(result)) return { type: "unknown", error };
  return { type: isUnavailable(failure) ? "unreached" : "refused", error };
}

/** The server has its own clock, so it is told how old the words are and not when they were typed. */
const withAge = (talk: ForkInboxTalkSend, typedAt: number | undefined): ForkInboxTalkSend =>
  typedAt === undefined
    ? talk
    : // oxlint-disable-next-line effecttsgo/global-date -- a device's own clock, outside Effect
      { ...talk, typedMsAgo: Math.max(0, Date.now() - typedAt) };

/** What words were typed in, where the app lets go of them on Send rather than when they leave. */
export interface ForkInboxReplyBox {
  /** They were taken back. */
  readonly onUndo: () => void;
  /** They are out, so nothing can bring them back. */
  readonly onSent: () => void;
}

/** Runs one submission. Running the same one again repeats nothing the server already did. */
async function runForkInboxJob(
  client: ForkInboxClient,
  job: ForkInboxJob,
  sendBy?: number,
): Promise<ForkInboxOutcome> {
  const m = client.messages;
  const explain = (failure: unknown) => forkInboxRefusal(failure, m);
  switch (job.type) {
    case "answer": {
      const { environmentId, type: _type, dismisses: _dismisses, ...input } = job;
      return forkInboxOutcomeOf(
        await client.respond({ environmentId, input: withoutUndefined(input) }),
        explain,
      );
    }
    case "dismiss": {
      const { environmentId, type: _type, ...input } = job;
      return forkInboxOutcomeOf(await client.dismiss({ environmentId, input }), explain);
    }
    case "snooze": {
      const { environmentId, threadId, commandId, what, snoozedUntil } = job;
      const input = { threadId, commandId, snoozedUntil };
      return forkInboxOutcomeOf(
        await ("itemId" in what
          ? client.snoozeItem({ environmentId, input: { ...input, itemId: what.itemId } })
          : client.snoozeQuestion({ environmentId, input: { ...input, ...what } })),
        explain,
      );
    }
    case "decline":
      return forkInboxOutcomeOf(
        await client.answerSecret({
          environmentId: job.environmentId,
          input: {
            threadId: job.threadId,
            turnItemId: job.turnItemId,
            ...(job.forkRevision === undefined ? {} : { forkRevision: job.forkRevision }),
            answer: { type: "decline" },
          },
        }),
        explain,
      );
    case "message":
      return forkInboxOutcomeOf(
        await client.startTurn({
          environmentId: job.environmentId,
          input: {
            commandId: job.commandId,
            threadId: job.threadId,
            message: {
              messageId: job.messageId,
              role: "user",
              text: job.text,
              attachments: job.attachments,
            },
            runtimeMode: job.runtimeMode,
            interactionMode: job.interactionMode,
            ...(job.talk ? { forkInboxTalk: withAge(job.talk, job.typedAt) } : {}),
            ...(client.holds ? { resendAfterSocketLoss: false } : {}),
            dispatchMode: "auto",
          },
        }),
        explain,
      );
    case "draft": {
      const result = await client.actOnDraft({
        environmentId: job.environmentId,
        input: {
          threadId: job.threadId,
          turnItemId: job.turnItemId,
          expected: job.expected,
          action: job.action,
          ...(job.forkAnsweredIn ? { forkAnsweredIn: job.forkAnsweredIn } : {}),
          ...(sendBy === undefined ? {} : { sendBy }),
        },
      });
      if (result._tag !== "Success")
        return forkInboxOutcomeOf(
          result,
          (failure) =>
            commaDraftErrorMessage(failure) ?? m(msg("Could not reach Comma. Try again.")),
        );
      const name = job.recipientName;
      if (result.value.moved)
        return refused(
          `${commaDraftMovedLine(result.value.moved, m)}. ${m(msg("Nothing was sent."))}`,
        );
      if (result.value.outcome === "changed")
        return refused(
          m(
            msg`The draft to ${{ name }} was edited in Comma. Check the new text and submit again.`,
          ),
        );
      return result.value.outcome === "gone"
        ? refused(m(msg`The draft to ${{ name }} is no longer in Comma.`))
        : SENT;
    }
    case "acknowledge": {
      for (const { reply, read } of job.batches) {
        const said = reply ? await runForkInboxJob(client, reply) : SENT;
        if (said.type !== "sent") return said;
        const { environmentId, threadId, commandId, change } = read;
        const outcome = forkInboxOutcomeOf(
          await client.actOnInbox({ environmentId, input: { threadId, commandId, change } }),
          explain,
        );
        await client.refresh(environmentId);
        // A reply that went out must not be offered again because the update stayed unread.
        if (outcome.type !== "sent" && !reply) return outcome;
      }
      return SENT;
    }
  }
}

const withoutUndefined = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };

/** Runs a submission left by an earlier start of the app, and tells what became of it if it failed. */
export async function replayForkInboxJob(
  client: ForkInboxClient,
  job: ForkInboxJob,
  submission: { readonly label: string; readonly closes: readonly string[] },
  sendBy?: number,
) {
  const outcome = await runForkInboxJob(client, job, sendBy).catch(
    (cause: unknown): ForkInboxOutcome => ({
      type: "unknown",
      error: thrownErrorMessage(cause, client.messages) ?? null,
    }),
  );
  if (outcome.type === "sent") client.onSent?.(job, submission.closes);
  if (outcome.type === "sent" || outcome.type === "refused")
    for (const environmentId of new Set(forkInboxJobMachines(job)))
      await client.refresh(environmentId);
  return outcome;
}

/** Tells the user that a message to a person did not go out, or that nobody can tell. */
export const forkInboxSends = (
  client: Pick<ForkInboxClient, "messages" | "notify">,
  giveBack: ForkInboxHolding<ForkInboxJob>["sends"]["giveBack"],
): ForkInboxHolding<ForkInboxJob>["sends"] => ({
  giveBack,
  explain: (job, title, reason) => {
    const m = client.messages;
    const about =
      job.type === "draft"
        ? { about: forkInboxEntryId({ ...job, key: String(job.turnItemId) }) }
        : {};
    if (reason === "unconfirmed") {
      client.notify({
        type: "error",
        title: m(msg("Couldn't confirm this was sent")),
        description: title,
        ...about,
      });
      return m(msg("Couldn't confirm this was sent. Check in Comma before you send it again."));
    }
    const why = m(msg("It could not go out within a minute of Send. Press Send to try again."));
    client.notify({
      type: "error",
      title: m(msg`Not sent: ${{ title }}`),
      description: why,
      ...about,
    });
    return `${m(msg("Not sent"))}. ${why}`;
  },
});

/** Something ready to send, or what makes it ready, which can still find a reason not to. */
type Ready<T> = T | (() => Promise<T | { readonly error: string }>);

export interface ForkInboxPreparedAnswer {
  readonly answers: ProviderUserInputAnswers;
  readonly attachmentsByQuestionId?: UserInputAttachments;
  readonly modelSelection?: ModelSelection;
}
export interface ForkInboxPreparedReply {
  readonly text: string;
  readonly attachments: readonly ChatAttachment[];
}

/** What a message about an entry needs of it, open or closed. */
export type ForkInboxSubject = Pick<
  ForkInboxEntry,
  "environmentId" | "threadId" | "key" | "version" | "title" | "answeredIn"
>;

/** What a read of the list has to say of it, a request or an update. */
export type ForkInboxListed = ForkInboxSubject & Pick<ForkInboxEntry, "talk" | "snoozedUntil">;

/** Reads that still show an entry as it was, before the list is believed over the send. */
const STALE_READS = 5;
/** A list out of reach is tried for minutes, since its old state says nothing about the send. */
const MAX_READS = 24;
const FIRST_WAIT_MS = 250;
const LONGEST_WAIT_MS = 15_000;

/** Per-session sets so React re-renders keep server-confirmed ratings without leaking across sessions. */
const settledBySession = new WeakMap<object, Set<string>>();
const ratedBySession = new WeakMap<object, Set<string>>();
const sessionSet = (map: WeakMap<object, Set<string>>, session: object) => {
  let set = map.get(session);
  if (set === undefined) {
    set = new Set<string>();
    map.set(session, set);
  }
  return set;
};

type Submission = ForkInboxSubmission<ForkInboxJob>;

/** How many commands or reads of one action a machine gets at the same time. */
const LANE_WIDTH = 4;

/** One machine's share of an action on several items. */
function createLane(confirm: (sent: readonly ForkInboxEntry[]) => Promise<void>) {
  const limited = (onIdle?: () => void) => {
    const queue: (() => Promise<void>)[] = [];
    let running = 0;
    const next = () => {
      const work = running < LANE_WIDTH ? queue.shift() : undefined;
      if (work) {
        running++;
        void work().finally(() => {
          running--;
          next();
        });
      } else if (running === 0 && onIdle)
        // Those that had less to wait for come first. The others are only a moment behind.
        // oxlint-disable-next-line effecttsgo/global-timers -- between commands of a screen, outside Effect
        setTimeout(() => running === 0 && queue.length === 0 && onIdle(), 0);
    };
    return <T>(work: () => Promise<T>) =>
      new Promise<T>((resolve, reject) => {
        queue.push(() => work().then(resolve, reject));
        next();
      });
  };
  let sent: ForkInboxEntry[] = [];
  let waiting: (() => void)[] = [];
  const send = limited(() => {
    const [entries, done] = [sent, waiting];
    [sent, waiting] = [[], []];
    if (done.length) void confirm(entries).finally(() => done.forEach((resolve) => resolve()));
  });
  return {
    read: limited(),
    /** Resolves once the list was read after the last of those that left together. */
    async send(entry: ForkInboxEntry | null, work: () => Promise<ForkInboxOutcome>) {
      let isRead: Promise<void> | undefined;
      const outcome = await send(async () => {
        const outcome = await work();
        // Out of reach, there is nothing to read.
        if (outcome.type === "sent" || outcome.type === "refused") {
          if (entry && outcome.type === "sent") sent.push(entry);
          isRead = new Promise((resolve) => waiting.push(resolve));
        }
        return outcome;
      });
      await isRead;
      return outcome;
    },
  };
}

type OpenItem = ForkInboxQuestionItem | ForkInboxDraftItem | ForkInboxSecretItem;

/** What closing a request for an ended pull request needs. A thread's own card has no Inbox entry. */
export type ForkInboxSettleEntry = Pick<
  ForkInboxEntry,
  "environmentId" | "threadId" | "key" | "title" | "createdAt"
>;
export type ForkInboxSettleItem = Pick<ForkInboxQuestionItem, "requestId" | "questions" | "status">;

/**
 * What the user can do to an Inbox entry. Everything names the request and version on screen, and the
 * server refuses it once that is no longer the open one, so an answer lands once or comes back.
 */
export function createForkInboxActions(
  client: ForkInboxClient,
  session: ForkInboxSession<ForkInboxJob>,
) {
  // Read at each use: a client outside React changes language without making new actions.
  const m = ((...message: Parameters<M>) => client.messages(...message)) as M;
  const commandId = () => CommandId.make(client.newId());
  const refOf = (entry: Target) => scopeThreadRef(entry.environmentId, entry.threadId);

  /** Why a command did not go through, or null when it did. */
  const failure = (result: AtomCommandResult<unknown, unknown>) =>
    failureOf(forkInboxOutcomeOf(result, (cause) => forkInboxRefusal(cause, m)));
  const failureOf = (outcome: ForkInboxOutcome) => (outcome.type === "sent" ? null : outcome.error);
  const settled = sessionSet(settledBySession, session);
  /** Updates whose rating the server has, so taking back a later change of it is not enough. */
  const rated = sessionSet(ratedBySession, session);

  const submit = (
    subject: { readonly label: string; readonly closes: readonly string[] },
    kind: ForkInboxSubmissionKind,
    ready: Ready<ForkInboxJob>,
    options: {
      readonly message?: ForkInboxMessage;
      readonly undoTo?: string | undefined;
      readonly did?: ForkInboxDid | undefined;
      readonly onLeave?: (() => void) | undefined;
      readonly onUndo?: (() => void) | undefined;
      /** The same words without what is still being prepared. */
      readonly words?: ForkInboxJob | null;
      readonly staysOpen?: boolean;
      readonly submitted?: ForkInboxSubmitted | undefined;
      readonly onSent?: (() => void) | undefined;
      readonly settled?: (outcome: ForkInboxOutcome) => Promise<void>;
    } = {},
  ) => {
    // A second try sends the very same command, so what was prepared once stays prepared. It is
    // prepared now rather than when it leaves, so it can be stored while it can still be undone.
    let prepared = typeof ready === "function" ? null : ready;
    let preparing = typeof ready === "function" ? ready() : null;
    const job =
      prepared ??
      preparing!.then(
        (made) => ("error" in made ? null : made),
        () => null,
      );
    return session.submit({
      ...subject,
      kind,
      staysOpen: options.staysOpen,
      message: options.message,
      undoTo: options.undoTo,
      did: options.did,
      onLeave: options.onLeave,
      onUndo: options.onUndo,
      submitted: options.submitted,
      ...(preparing && options.words
        ? {
            unready: {
              job: options.words,
              reason: m(msg("The app closed before the files were ready. Add them again.")),
            },
          }
        : {}),
      job,
      dispatch: async (sendBy) => {
        let outcome: ForkInboxOutcome;
        try {
          const first = preparing;
          preparing = null;
          const job =
            prepared ?? (await (first ?? (typeof ready === "function" ? ready() : ready)));
          if (!("error" in job)) prepared = job;
          outcome =
            "error" in job ? refused(job.error) : await runForkInboxJob(client, job, sendBy);
          if (outcome.type === "sent" && !("error" in job)) {
            options.onSent?.();
            client.onSent?.(job, subject.closes);
          }
        } catch (cause) {
          outcome = refused(forkInboxRefusal(cause, m));
        }
        await options.settled?.(outcome);
        return outcome;
      },
    });
  };

  /** Reads a list until it shows what the server did with its entries, or insists it did nothing. */
  const confirm = async (
    environmentId: EnvironmentId,
    entries: readonly ForkInboxListed[],
    isReply = false,
  ) => {
    const { listed } = client;
    if (!listed) return void (await client.refresh(environmentId));
    const isAsSent = (entry: (typeof entries)[number]) => {
      const row = listed(entry);
      if (!row || forkInboxVersionId(row) !== forkInboxVersionId(entry)) return false;
      // Putting it off leaves it as it was, but for the time.
      if (row.snoozedUntil !== entry.snoozedUntil) return false;
      // Opening it clears old news, which is not the server moving it.
      const news = row.talk?.news;
      return !isReply || (!row.talk?.waitingSince && (!news || news === entry.talk?.news));
    };
    for (let read = 1, stale = 0, wait = FIRST_WAIT_MS; read <= MAX_READS; read++) {
      const wasRead = (await client.refresh(environmentId)) !== false;
      if (wasRead && (!entries.some(isAsSent) || ++stale >= STALE_READS)) return;
      // oxlint-disable-next-line effecttsgo/global-timers -- between reads for a screen, outside Effect
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, LONGEST_WAIT_MS);
    }
  };

  const submitEntry = (
    entry: ForkInboxSubject,
    kind: ForkInboxSubmissionKind,
    ready: Ready<ForkInboxJob>,
    options?: Pick<
      NonNullable<Parameters<typeof submit>[3]>,
      | "staysOpen"
      | "onSent"
      | "message"
      | "submitted"
      | "undoTo"
      | "onLeave"
      | "onUndo"
      | "words"
      | "did"
    >,
  ) => {
    const closes = options?.message ? [] : [forkInboxVersionId(entry)];
    submit({ label: entry.title, closes }, kind, ready, {
      ...options,
      settled: async (outcome) => {
        if (client.holds && (outcome.type === "unreached" || outcome.type === "unknown")) {
          // Not repeated, so only the list can still tell whether it went out.
          if (kind === "send" && outcome.type === "unknown")
            void client.refresh(entry.environmentId);
          return;
        }
        if (outcome.type === "sent" && !options?.staysOpen)
          await confirm(entry.environmentId, [entry], options?.message !== undefined);
        else await client.refresh(entry.environmentId);
        // The user has moved on, and a changed entry comes back as another version of itself.
        const error = failureOf(outcome);
        if (error !== null)
          client.notify({
            type: "error",
            title: m(msg`Not sent: ${{ title: entry.title }}`),
            description: error,
          });
      },
    });
  };

  const submitted = (
    { environmentId, threadId, key, itemId, version, title, answeredIn }: ForkInboxEntry,
    kind: ForkInboxSubmitted["kind"],
    answers?: ProviderUserInputAnswers,
  ): ForkInboxSubmitted => ({
    kind,
    about: withoutUndefined({
      environmentId,
      threadId,
      key,
      itemId,
      version,
      title,
      answeredIn,
    }),
    ...(answers ? { answers } : {}),
    // oxlint-disable-next-line effecttsgo/global-date -- when the user did it, outside Effect
    at: new Date().toISOString(),
  });

  const then =
    <T extends object>(ready: Ready<T>, make: (value: T) => ForkInboxJob | { error: string }) =>
    async () => {
      const value = typeof ready === "function" ? await ready() : ready;
      return "error" in value ? (value as { readonly error: string }) : make(value as T);
    };
  /** Data stays data, so the client can store it. */
  const map = <T extends object>(
    ready: Ready<T>,
    make: (value: T) => ForkInboxJob | { error: string },
  ): Ready<ForkInboxJob> => {
    if (typeof ready === "function") return then(ready, make);
    const made = make(ready);
    return "error" in made ? async () => made : made;
  };

  const message = (
    entry: Target,
    text: string,
    attachments: readonly ChatAttachment[] = [],
    messageId = MessageId.make(client.newId()),
  ): MessageJob | { readonly error: string } => {
    const thread = client.readThread(refOf(entry));
    if (!thread) return { error: m(msg("Thread unavailable")) };
    return {
      type: "message",
      environmentId: entry.environmentId,
      threadId: entry.threadId,
      commandId: commandId(),
      messageId,
      text,
      attachments,
      runtimeMode: thread.runtimeMode,
      interactionMode: thread.interactionMode,
    };
  };
  const say = async (entry: Target, text: string) => {
    const job = message(entry, text);
    return "error" in job ? job.error : failureOf(await runForkInboxJob(client, job));
  };

  /**
   * Takes back what the server has already, on every machine that has it. One that fails does not
   * keep the others from it.
   */
  const takeBack = async (
    updates: readonly ForkInboxUpdateEntry[],
    changes: readonly (Target & { readonly change: ForkInboxAct["change"] })[],
  ) => {
    // A repeat that arrives after this would do again what the user just took back.
    await session.drop(...updates.map(forkInboxUpdateId));
    let error: string | null = null;
    for (const { environmentId, threadId, change } of changes) {
      const failed = failure(
        await client.actOnInbox({ environmentId, input: { threadId, change } }),
      );
      error ??= failed;
      await client.refresh(environmentId);
    }
    if (error !== null)
      client.notify({
        type: "error",
        title: m(msg("Could not take it back")),
        description: error,
      });
    return error === null;
  };

  const readJob = (target: Target, updateIds: readonly string[]): ActJob => ({
    type: "act",
    ...target,
    commandId: commandId(),
    change: { type: "acknowledge", updateIds },
  });

  const decline = (environmentId: EnvironmentId, item: ForkInboxSecretItem): ForkInboxJob => ({
    type: "decline",
    environmentId,
    threadId: item.threadId,
    turnItemId: item.id,
    ...(item.forkRevision === undefined ? {} : { forkRevision: item.forkRevision }),
  });

  const draft = (
    environmentId: EnvironmentId,
    item: ForkInboxDraftItem,
    action: ForkCommaDraftAction,
    answeredIn?: ThreadId,
  ): ForkInboxJob => ({
    type: "draft",
    environmentId,
    threadId: item.threadId,
    turnItemId: item.id,
    expected: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
    action,
    ...(answeredIn ? { forkAnsweredIn: answeredIn } : {}),
    recipientName: item.recipientName,
    ...(action.type === "send"
      ? {
          written: {
            text: item.text,
            recipientAddress: item.recipientAddress,
            platform: item.platform,
            ...(item.subject === undefined ? {} : { subject: item.subject }),
            ...(item.to === undefined ? {} : { to: item.to }),
            ...(item.cc === undefined ? {} : { cc: item.cc }),
          },
        }
      : {}),
  });

  /**
   * On a server whose agent waits inside its run, putting a card off closes it and wakes the bot at
   * that time to ask again. The wake is set first: without it, nothing would.
   */
  const putOffSecret = async (entry: ForkInboxEntry, item: ForkInboxSecretItem, until: string) => {
    const thread = client.readThread(refOf(entry));
    if (!thread) return m(msg("Thread unavailable"));
    const label = item.label.replace(/\s+/g, " ");
    const scheduled = failure(
      await client.scheduleTask({
        environmentId: entry.environmentId,
        input: {
          title: m(msg`Ask again: ${{ label }}`),
          prompt: `[T3 Code: the user put off entering "${label}" until now. If you still need it, ask again with request_secret, the same way as before, and continue what was waiting on it. Reason you gave: ${accessReason(item)}]`,
          enabled: true,
          schedule: { type: "once", runAt: until },
          projectId: thread.projectId,
          threadId: entry.threadId,
          threadMode: "continue",
          workspaceStrategy: { type: "root" },
          modelSelection: thread.modelSelection,
          runtimeMode: thread.runtimeMode,
          interactionMode: thread.interactionMode,
        },
      }),
    );
    if (scheduled !== null) return scheduled;
    const told = await say(
      entry,
      forkInboxReply(
        item.label,
        `Not now. T3 wakes you at ${until} to ask me again. Leave this until then, and do anything else that does not need it.`,
      ),
    );
    if (told !== null) return told;
    // The message can end the run that was waiting, which closes the card before this does.
    await runForkInboxJob(client, decline(entry.environmentId, item));
    return null;
  };

  /** What an entry asks for, read for something done to it from its row. */
  const openItem = async (entry: ForkInboxEntry): Promise<OpenItem | null> => {
    const item = (await client.readItem(entry))?.item;
    return item?.type === "user_input_request" ||
      item?.type === "comma_draft" ||
      item?.type === "secret_request"
      ? item
      : null;
  };

  /** What a phone still holds of an edit, which it saves to Comma only when the page closes. */
  const unsavedDraftText = (item: ForkInboxDraftItem, text: string) =>
    text.trim() && text !== item.text ? text : undefined;

  /** The draft exactly as it is on this screen, which a typed go-ahead may send. */
  const shownDraft = (environmentId: EnvironmentId, item: ForkInboxDraftItem) => {
    const { text, subject } = commaDraftFields(
      item,
      client.readDraftEdit?.(environmentId, item) ?? null,
    );
    return {
      draftId: item.draftId,
      draftUpdatedAt: item.draftUpdatedAt,
      text,
      ...(item.subject === undefined ? {} : { subject }),
    };
  };

  const talkOf = (
    entry: ForkInboxSubject,
    item: ForkInboxTalkItem,
  ): Omit<ForkInboxTalkSend, "text"> => {
    const revision =
      item.type === "comma_draft"
        ? (item.forkTalk?.drafts?.length ?? 0) + 1
        : item.questions[0]?.forkRevision;
    const reported = item.type === "comma_draft" ? undefined : item.questions[0]?.forkReportItemId;
    return {
      requestId: RuntimeRequestId.make(item.type === "comma_draft" ? item.id : entry.key),
      ...(revision ? { revision } : {}),
      ...(reported ? { itemId: reported } : {}),
      ...(entry.answeredIn ? { forkAnsweredIn: entry.answeredIn } : {}),
    };
  };

  /** What was typed, on its own, or null where there is nothing but files. */
  const wordsOf = (
    text: string,
    jobOf: (reply: ForkInboxPreparedReply) => ForkInboxJob | { readonly error: string },
  ) => {
    const job = text.trim() ? jobOf({ text, attachments: [] }) : null;
    return job && !("error" in job) ? job : null;
  };

  const dismissal = (entry: ForkInboxEntry, item: OpenItem): ForkInboxJob => {
    const { environmentId } = entry;
    if (item.type === "secret_request") return decline(environmentId, item);
    if (item.type === "comma_draft")
      return draft(environmentId, item, { type: "discard" }, entry.answeredIn);
    const target = {
      environmentId,
      threadId: item.threadId,
      commandId: commandId(),
      requestId: item.requestId,
    };
    return item.responseMode === "message"
      ? { ...target, type: "dismiss", forkRevision: item.questions[0]?.forkRevision }
      : // A live picker blocks its run, so it needs an answer rather than a dismissal.
        {
          ...target,
          type: "answer",
          dismisses: true,
          answers: Object.fromEntries(item.questions.map(({ id }) => [id, FORK_BOT_DISMISS_TEXT])),
        };
  };

  /** What is read for an entry is what its row showed when the user picked it among others. */
  const isSameVersion = (entry: ForkInboxEntry, item: OpenItem) => {
    if (entry.reported || !entry.version) return true;
    const version =
      item.type === "comma_draft"
        ? item.draftUpdatedAt
        : item.type === "secret_request"
          ? item.forkRevision
          : item.questions[0]?.forkRevision;
    return String(version ?? "") === entry.version;
  };
  const changed = () => ({ error: m(msg("This changed since you selected it. Check it again.")) });

  /**
   * Something done to several items at once. Each is a submission of its own, so one that fails or
   * waits for its machine leaves the others alone, and all share one Undo. Nothing is told for each:
   * the list shows which came back. A machine gets a few at a time, and its list is read once after.
   */
  const together = (
    kind: ForkInboxSubmissionKind,
    count: number,
    label: string,
    make: (
      carry: (entry: ForkInboxEntry, ready: Ready<ForkInboxJob>) => Submission,
      run: (
        environmentId: EnvironmentId,
        closes: readonly string[],
        entry: ForkInboxEntry | null,
        ready: Ready<ForkInboxJob>,
      ) => Submission,
    ) => readonly Submission[],
  ) => {
    const group = { id: client.newId(), count };
    const lanes = new Map<EnvironmentId, ReturnType<typeof createLane>>();
    const quiet: ForkInboxClient = { ...client, refresh: async () => {} };
    const run: Parameters<typeof make>[1] = (environmentId, closes, entry, ready) => {
      const lane = lanes.get(environmentId) ?? createLane((sent) => confirm(environmentId, sent));
      lanes.set(environmentId, lane);
      let made: ReturnType<Extract<Ready<ForkInboxJob>, () => unknown>> | null = null;
      const prepare = () =>
        (made ??=
          typeof ready === "function"
            ? lane.read(ready).catch((cause) => ({ error: forkInboxRefusal(cause, m) }))
            : Promise.resolve(ready));
      return {
        kind,
        label,
        closes,
        together: group,
        ...(entry && kind === "dismiss" ? { submitted: submitted(entry, "dismiss") } : {}),
        job:
          typeof ready === "function"
            ? prepare().then((job) => ("error" in job ? null : job))
            : ready,
        dispatch: () =>
          lane.send(entry, async () => {
            const job = await prepare();
            if ("error" in job) return refused(job.error);
            const outcome = await runForkInboxJob(quiet, job).catch((cause) =>
              refused(forkInboxRefusal(cause, m)),
            );
            if (outcome.type === "sent") client.onSent?.(job, closes);
            return outcome;
          }),
      };
    };
    session.submitAll(
      make(
        (entry, ready) => run(entry.environmentId, [forkInboxVersionId(entry)], entry, ready),
        run,
      ),
    );
  };

  const actions = {
    /**
     * Sends the user's words about an item to its bot. The item stays open, and is with the bot
     * until it did something with them.
     */
    say(
      entry: ForkInboxSubject,
      item: ForkInboxTalkItem,
      text: string,
      ready: Ready<ForkInboxPreparedReply>,
      /** The words are the message's from now on, so the box can let go of them. */
      onLeave?: () => void,
      box?: ForkInboxReplyBox,
      /** The answer that was pressed on an invite. `text` starts with it. */
      pick?: string,
    ) {
      // oxlint-disable-next-line effecttsgo/global-date -- when the user pressed Send, outside Effect
      const typedAt = Date.now();
      const messageId = MessageId.make(client.newId());
      const draft = item.type === "comma_draft" ? shownDraft(entry.environmentId, item) : undefined;
      const edited =
        item.type === "comma_draft" && draft ? unsavedDraftText(item, draft.text) : undefined;
      const times = item.type === "comma_draft" ? undefined : client.readTimes?.(entry, item);
      const talk = {
        ...talkOf(entry, item),
        ...(edited === undefined ? {} : { draftText: edited }),
        ...(draft?.text.trim() ? { draft } : {}),
        ...(times ? { times } : {}),
        ...(pick === undefined ? {} : { pick }),
      };
      const attachments = typeof ready === "function" ? undefined : ready.attachments;
      const asked = item.type === "user_input_request" ? item.questions[0] : undefined;
      const accepts = asked ? forkAccepts(asked) : [];
      const accepted =
        pick !== undefined && accepts.includes(pick)
          ? {
              type: "accepted" as const,
              name: asked!.forkInvite!.event.title,
              // "all" or "Jan 14", as its button has it.
              ...(accepts.length > 1 ? { part: pick.replace(/^Accept /, "") } : {}),
            }
          : undefined;
      const jobOf = (prepared: ForkInboxPreparedReply) => {
        const job = message(
          entry,
          forkInboxReply(entry.title, prepared.text),
          prepared.attachments,
          messageId,
        );
        return "error" in job ? job : { ...job, typedAt, talk: { ...talk, text: prepared.text } };
      };
      submitEntry(entry, "reply", map(ready, jobOf), {
        // What was pressed is no text to go on editing.
        words: pick === undefined ? wordsOf(text, jobOf) : null,
        message: {
          about: forkInboxEntryId({ ...entry, key: item.forkTalk?.id ?? entry.key }),
          messageId,
          text: text.trim(),
          // oxlint-disable-next-line effecttsgo/global-date -- a client stamps what it shows, outside Effect
          at: new Date().toISOString(),
          ...(attachments?.length ? { attachments } : {}),
          ...(pick === undefined ? {} : { pick }),
        },
        onLeave,
        ...box,
        ...(accepted ? { did: accepted } : {}),
        undoTo: client.undoesReplies ? forkInboxVersionId(entry) : undefined,
      });
      // Where it can be undone, that already says what became of it.
      if (client.undoesReplies) return;
      const bot = client.readThread(refOf(entry))?.title?.trim();
      client.notify({
        type: "success",
        title: bot ? m(msg`With ${{ bot }}`) : m(msg("With the agent")),
        description: entry.title,
        about: forkInboxEntryId(entry),
      });
    },

    /** Stops the bot's work on an item, which then comes back as it was. */
    async stop(entry: ForkInboxSubject, run: ForkInboxTalkRun) {
      const { environmentId, threadId } = entry;
      const { runId } = run;
      const error = failure(
        run.started
          ? await client.interruptTurn({ environmentId, input: { threadId, runId } })
          : await client.cancelQueuedRun({ environmentId, input: { threadId, runId } }),
      );
      if (error !== null)
        client.notify({ type: "error", title: m(msg("Could not stop it")), description: error });
      void client.refresh(environmentId);
    },

    /** The user has the item in front of them, so it is no longer marked in the list. */
    async seen(entry: Pick<ForkInboxSubject, "environmentId" | "threadId" | "key">) {
      const { environmentId, threadId } = entry;
      await client.actOnInbox({
        environmentId,
        input: {
          threadId,
          change: { type: "seen", requestId: RuntimeRequestId.make(entry.key) },
        },
      });
      void client.refresh(environmentId);
    },

    /** Shows an entry in another thread as well, which leaves it where it is. */
    async showIn(entry: ForkInboxSubject, thread: ScopedThreadRef) {
      const { threadId } = entry;
      const requests = [{ threadId, requestId: RuntimeRequestId.make(entry.key) }];
      const error = failure(
        await client.actOnInbox({
          environmentId: thread.environmentId,
          input: { threadId: thread.threadId, change: { type: "show", requests } },
        }),
      );
      if (error !== null)
        client.notify({
          type: "error",
          title: m(msg("Could not show it there")),
          description: error,
        });
      return error === null;
    },

    /** Takes a request of another thread off the one that shows it. */
    async hideFrom({ environmentId, threadId }: ScopedThreadRef, requestId: RuntimeRequestId) {
      const error = failure(
        await client.actOnInbox({
          environmentId,
          input: { threadId, change: { type: "unshow", requestId } },
        }),
      );
      if (error !== null)
        client.notify({ type: "error", title: m(msg("Could not remove it")), description: error });
    },

    /** Opens an item again that its bot settled from what the user typed, and stops the bot. */
    async undoSettled(entry: ForkInboxSubject, item: ForkInboxTalkItem) {
      const job = message(entry, forkInboxReply(entry.title, TAKE_BACK));
      const error =
        "error" in job
          ? job.error
          : failureOf(
              await runForkInboxJob(client, {
                ...job,
                talk: { ...talkOf(entry, item), text: "", undo: true },
              }),
            );
      await client.refresh(entry.environmentId);
      client.notify(
        error === null
          ? { type: "success", title: m(msg("Back in your Inbox")), description: entry.title }
          : { type: "error", title: m(msg("Could not take it back")), description: error },
      );
      return error === null;
    },

    answer(
      entry: ForkInboxEntry,
      requestId: RuntimeRequestId,
      ready: Ready<ForkInboxPreparedAnswer>,
      /** What was picked, where `ready` still has to work out what to send. */
      picked = typeof ready === "function" ? undefined : ready.answers,
      /** It says that a task is done. */
      isDone = false,
    ) {
      submitEntry(
        entry,
        "answer",
        map(ready, (prepared) => ({
          type: "answer",
          environmentId: entry.environmentId,
          threadId: entry.threadId,
          commandId: commandId(),
          requestId,
          ...(entry.answeredIn ? { forkAnsweredIn: entry.answeredIn } : {}),
          ...prepared,
        })),
        {
          submitted: submitted(entry, "answer", picked),
          ...(isDone ? { did: { type: "done", name: entry.title } as const } : {}),
        },
      );
    },

    /**
     * Hands the bot the times to offer, which sends nobody anything. It goes out as any answer does:
     * after the undo window, once, and when its machine is back.
     */
    offerTimes(
      entry: ForkInboxEntry,
      item: ForkInboxQuestionItem,
      windows: ForkOfferTimes["windows"],
      /** The same times in words, for whoever still shows the question. */
      labels: readonly string[],
    ) {
      const question = item.questions[0];
      if (!question?.forkRevision || windows.length === 0) return;
      submitEntry(
        entry,
        "answer",
        {
          type: "answer",
          environmentId: entry.environmentId,
          threadId: entry.threadId,
          commandId: commandId(),
          requestId: item.requestId,
          ...(entry.answeredIn ? { forkAnsweredIn: entry.answeredIn } : {}),
          answers: {},
          forkOffer: { revision: question.forkRevision, windows },
        },
        { submitted: submitted(entry, "answer", { [question.id]: [...labels] }) },
      );
    },

    /**
     * Closes a request whose pull request is merged or closed. That cannot be undone, so it leaves
     * at once. The server closes a request one time, so a repeat, or its own check, tells the bot
     * nothing twice. Resolves whether the request is over.
     */
    async settlePullRequest(
      entry: ForkInboxSettleEntry,
      item: ForkInboxSettleItem,
      pullRequest: ForkPullRequestState,
      /** When it was open on this page, the user is told how it ended. */
      watched: boolean,
    ): Promise<boolean> {
      const question = item.questions[0];
      const id = forkInboxEntryId(entry);
      if (
        !question ||
        item.status !== "waiting" ||
        settled.has(id) ||
        !forkPullRequestEnds(pullRequest)
      )
        return false;
      settled.add(id);
      const outcome = await runForkInboxJob(client, {
        type: "answer",
        environmentId: entry.environmentId,
        threadId: entry.threadId,
        commandId: commandId(),
        requestId: item.requestId,
        answers: { [question.id]: forkPullRequestEnding(pullRequest) },
      });
      const over = outcome.type === "sent" || outcome.type === "refused";
      // Out of reach, the bot's own machine or the next look does it.
      if (!over) settled.delete(id);
      await client.refresh(entry.environmentId);
      if (over && watched) {
        const number = String(pullRequest.number);
        client.notify({
          type: "success",
          title:
            pullRequest.state === "merged"
              ? m(msg`Merged #${{ number }}`)
              : m(msg`Closed #${{ number }} without merging`),
          description: entry.title,
        });
      }
      return over;
    },

    /** Sends a message about an entry that is not a question. The draft or secret stays open. */
    reply(entry: ForkInboxSubject, ready: Ready<ForkInboxPreparedReply>, onSent?: () => void) {
      submitEntry(
        entry,
        "reply",
        map(ready, ({ text, attachments }) => message(entry, text, attachments)),
        { staysOpen: true, onSent },
      );
    },

    dismiss(entry: ForkInboxEntry, item: OpenItem) {
      submitEntry(
        entry,
        "dismiss",
        dismissal(entry, item),
        item.type === "secret_request" ? {} : { submitted: submitted(entry, "dismiss") },
      );
    },

    /** Dismisses each of them, with one Undo. Leave out what `canDismissForkInboxTogether` does. */
    dismissTogether(entries: readonly ForkInboxEntry[]) {
      together("dismiss", entries.length, "", (carry) =>
        entries.map((entry) =>
          carry(entry, async () => {
            const item = await openItem(entry);
            return item && isSameVersion(entry, item) ? dismissal(entry, item) : changed();
          }),
        ),
      );
    },

    /** Puts each of them off, with one Undo. Leave out what `canSnoozeForkInboxTogether` does. */
    snoozeTogether(entries: readonly ForkInboxEntry[], snoozedUntil: string) {
      const dated = entries.filter(({ due }) => due).length;
      const label = isForkSnoozedForever(snoozedUntil)
        ? [
            m(msg("Until you bring them back")),
            ...(dated ? [m(msg`${{ count: String(dated) }} with a due date`)] : []),
          ].join(" · ")
        : "";
      together("snooze", entries.length, label, (carry) =>
        entries.map((entry) => {
          const { environmentId, threadId } = entry;
          const job = (what: Extract<ForkInboxJob, { type: "snooze" }>["what"]): ForkInboxJob => ({
            type: "snooze",
            environmentId,
            threadId,
            commandId: commandId(),
            what,
            snoozedUntil,
          });
          if (entry.reported && entry.itemId) return carry(entry, job({ itemId: entry.itemId }));
          if (entry.type !== "draft")
            return carry(
              entry,
              job({
                requestId: RuntimeRequestId.make(entry.key),
                revision: Number(entry.version),
              }),
            );
          return carry(entry, async () => {
            const item = await openItem(entry);
            return item?.type === "comma_draft" && isSameVersion(entry, item)
              ? draft(environmentId, item, { type: "snooze", snoozedUntil })
              : changed();
          });
        }),
      );
    },

    /** Clears updates, with one command for each of their threads and one Undo. */
    acknowledgeTogether(updates: readonly ForkInboxUpdateEntry[]) {
      together("answer", updates.length, "", (_carry, run) =>
        [...Map.groupBy(updates, (one) => `${one.environmentId}\n${one.threadId}`).values()].map(
          (batch) => {
            const { environmentId, threadId } = batch[0]!;
            const ids = batch.map(({ id }) => id);
            return run(environmentId, batch.map(forkInboxUpdateId), null, {
              type: "acknowledge",
              batches: [{ read: readJob({ environmentId, threadId }, ids) }],
            });
          },
        ),
      );
    },

    sendDraft(entry: ForkInboxEntry, item: ForkInboxDraftItem, action: ForkCommaDraftAction) {
      submitEntry(entry, "send", draft(entry.environmentId, item, action, entry.answeredIn));
    },

    async snooze(
      entry: ForkInboxEntry,
      item: OrchestrationV2TurnItem | null,
      snoozedUntil: string | null,
    ) {
      const { environmentId, threadId } = entry;
      let ok = true;
      if (entry.reported && entry.itemId) {
        const input = { threadId, itemId: entry.itemId, snoozedUntil };
        const error = failure(await client.snoozeItem({ environmentId, input }));
        if (error !== null) {
          ok = false;
          client.notify({
            type: "error",
            title: m(msg("Could not snooze it")),
            description: error,
          });
        }
      } else if (item?.type === "comma_draft") {
        const error = failureOf(
          await runForkInboxJob(
            client,
            draft(environmentId, item, { type: "snooze", snoozedUntil }),
          ),
        );
        if (error) {
          ok = false;
          client.notify({ type: "error", title: error });
        }
      } else if (item?.type === "secret_request" && item.forkRevision === undefined) {
        if (!snoozedUntil) return false;
        const error = await putOffSecret(entry, item, snoozedUntil);
        if (error) ok = false;
        client.notify(
          error
            ? { type: "error", title: m(msg("Could not snooze it")), description: error }
            : {
                type: "success",
                title: m(msg("The agent will ask again then")),
                description: entry.title,
              },
        );
      } else if (item?.type === "user_input_request" || item?.type === "secret_request") {
        const secret = item.type === "secret_request";
        const revision = secret ? item.forkRevision : item.questions[0]?.forkRevision;
        if (!revision) return false;
        const requestId = secret ? RuntimeRequestId.make(item.id) : item.requestId;
        const input = { threadId, requestId, revision, snoozedUntil };
        const error = failure(await client.snoozeQuestion({ environmentId, input }));
        if (error !== null) {
          ok = false;
          client.notify({
            type: "error",
            title: m(msg("Could not snooze it")),
            description: error,
          });
        }
      } else {
        return false;
      }
      if (ok && isForkSnoozedForever(snoozedUntil))
        client.notify({
          type: "success",
          title: m(msg("Snoozed until you bring it back")),
          description: entry.title,
        });
      void client.refresh(environmentId);
      return ok;
    },

    /** Opens a thread of the user's own on the request, which waits for them once it has read up. */
    async startThread(entry: ForkInboxEntry, item: OpenItem, brief: string) {
      const bot = client.readThread(refOf(entry));
      if (!bot) return false;
      const { environmentId } = entry;
      const { modelSelection, runtimeMode, interactionMode, projectId } = bot;
      const threadId = ThreadId.make(client.newId());
      const report = (error: string) =>
        client.notify({
          type: "error",
          title: m(msg("Could not start a thread")),
          description: error,
        });
      const started = failure(
        await client.startTurn({
          environmentId,
          input: {
            threadId,
            message: {
              messageId: MessageId.make(client.newId()),
              role: "user",
              text: brief,
              attachments: [],
            },
            modelSelection,
            titleSeed: entry.title,
            runtimeMode,
            interactionMode,
            ...(client.creationSource ? { creationSource: client.creationSource } : {}),
            bootstrap: {
              createThread: {
                projectId,
                title: entry.title,
                modelSelection,
                runtimeMode,
                interactionMode,
                branch: null,
                worktreePath: null,
                // oxlint-disable-next-line effecttsgo/global-date -- a client stamps the thread it starts, outside Effect
                createdAt: new Date().toISOString(),
              },
            },
          },
        }),
      );
      if (started !== null) {
        report(started);
        return false;
      }
      // Secrets stay in the list: only their own card can collect the credential.
      const handedId =
        item.type === "user_input_request"
          ? item.requestId
          : item.type === "comma_draft"
            ? RuntimeRequestId.make(item.id)
            : null;
      const handed =
        handedId === null
          ? null
          : failure(
              await client.actOnInbox({
                environmentId,
                input: {
                  threadId: entry.threadId,
                  change: {
                    type: "hand_off",
                    requestId: handedId,
                    startedThreadId: threadId,
                  },
                },
              }),
            );
      if (handed !== null) report(handed);
      else
        client.notify({
          type: "success",
          title: m(msg("Thread started")),
          description: entry.title,
          thread: scopeThreadRef(environmentId, threadId),
        });
      void client.refresh(environmentId);
      return handed === null;
    },

    /** From the history: asks the question anew, and tells the bot to stop acting on the answer. */
    async takeBackAnswer(entry: ForkInboxSubject, item: ForkInboxQuestionItem) {
      const { environmentId, threadId } = entry;
      const error =
        failure(
          await client.actOnInbox({
            environmentId,
            input: { threadId, change: { type: "reopen", requestId: item.requestId } },
          }),
        ) ??
        (await say(entry, forkInboxReply(item.questions[0]?.question ?? entry.title, TAKE_BACK)));
      await client.refresh(environmentId);
      client.notify(
        error === null
          ? { type: "success", title: m(msg("Back in your Inbox")), description: entry.title }
          : { type: "error", title: m(msg("Could not take it back")), description: error },
      );
      return error === null;
    },

    async takeBack(entry: ForkInboxEntry) {
      const error = failure(
        await client.actOnInbox({
          environmentId: entry.environmentId,
          input: {
            threadId: entry.threadId,
            change: {
              type: "hand_off",
              requestId: entry.key as RuntimeRequestId,
              startedThreadId: null,
            },
          },
        }),
      );
      if (error !== null) {
        client.notify({
          type: "error",
          title: m(msg("Could not take it back")),
          description: error,
        });
      }
      void client.refresh(entry.environmentId);
      return error === null;
    },

    acknowledge(updates: readonly ForkInboxUpdateEntry[], label: string, reply?: string) {
      const byThread = new Map<string, ForkInboxUpdateEntry[]>();
      for (const update of updates) {
        const key = `${update.environmentId}\n${update.threadId}`;
        byThread.set(key, [...(byThread.get(key) ?? []), update]);
      }
      const batches = [...byThread.values()].map((batch) => {
        const [{ environmentId, threadId }] = batch as [ForkInboxUpdateEntry];
        const said = reply ? message({ environmentId, threadId }, reply) : undefined;
        const read = readJob(
          { environmentId, threadId },
          batch.map(({ id }) => id),
        );
        return { said, read };
      });
      const failed = batches.flatMap(({ said }) => (said && "error" in said ? [said] : []))[0];
      submit(
        { label, closes: updates.map(forkInboxUpdateId) },
        reply ? "reply" : "answer",
        failed
          ? async () => failed
          : {
              type: "acknowledge",
              batches: batches.map(({ said, read }) =>
                said ? { reply: said as MessageJob, read } : { read },
              ),
            },
      );
    },

    /** Clears an update and tells the bots to send more or less like it. Rating it again replaces that. */
    rate(
      update: ForkInboxUpdateEntry,
      rating: ForkUpdateRating,
      reason?: string,
      /** About everything its bot sends. */
      scope?: "bot",
      /** The user's own, for the bots to read. */
      words?: string,
    ) {
      const id = forkInboxUpdateId(update);
      session.undo(id);
      const read: ActJob = {
        type: "act",
        environmentId: update.environmentId,
        threadId: update.threadId,
        commandId: commandId(),
        change: withoutUndefined({
          type: "rate" as const,
          updateId: update.id,
          rating,
          reason,
          scope,
          words,
        }),
      };
      submit(
        { label: update.text, closes: [id] },
        rating,
        { type: "acknowledge", batches: [{ read }] },
        { onSent: () => void rated.add(id) },
      );
    },

    /** What the user thought of a request, or null to take that back. The request stays as it is. */
    async giveFeedback(entry: ForkInboxSubject, given: ForkFeedbackInput | null) {
      const { environmentId, threadId } = entry;
      const error = failure(
        await client.actOnInbox({
          environmentId,
          input: {
            threadId,
            change: {
              type: "rate",
              updateId: entry.key,
              ...(given ? withoutUndefined(given) : { rating: null }),
            },
          },
        }),
      );
      if (error !== null)
        client.notify({
          type: "error",
          title: m(msg("Your feedback was not saved")),
          description: error,
        });
      await client.refresh(environmentId);
      return error === null;
    },

    /** Lower priority: it leaves now, stays unread, and comes back among the quiet ones. */
    lower(update: ForkInboxUpdateEntry) {
      const { environmentId, threadId } = update;
      submit({ label: update.text, closes: [forkInboxUpdateId(update)] }, "lower", {
        type: "acknowledge",
        batches: [
          {
            read: {
              type: "act",
              environmentId,
              threadId,
              commandId: commandId(),
              change: { type: "lower", updateId: update.id },
            },
          },
        ],
      });
    },

    /** Takes lower priority back, sent or not. */
    async unlower(update: ForkInboxUpdateEntry) {
      return (
        session.undo(forkInboxUpdateId(update)) ||
        (await takeBack(
          [update],
          [{ ...update, change: { type: "lower", updateId: update.id, undo: true } }],
        ))
      );
    },

    /** Takes Got it back for exactly the updates it cleared together, sent or not. */
    async restoreUpdates(updates: readonly ForkInboxUpdateEntry[]) {
      if (session.undo(...updates.map(forkInboxUpdateId))) return true;
      return await takeBack(
        updates,
        [...Map.groupBy(updates, (update) => `${update.environmentId}\n${update.threadId}`)].map(
          ([, batch]) => ({
            ...batch[0]!,
            change: { type: "restore" as const, updateIds: batch.map(({ id }) => id) },
          }),
        ),
      );
    },

    /**
     * Asks its bot about an update. It is with the bot from now on, and comes back with the answer.
     * An older server passes the words on and leaves the update where it is.
     */
    ask(
      update: ForkInboxUpdateEntry,
      text: string,
      ready: Ready<ForkInboxPreparedReply>,
      /** The words are the message's from now on, so the box can let go of them. */
      onLeave?: () => void,
      box?: ForkInboxReplyBox,
    ) {
      const item = forkInboxUpdateItem(update);
      const messageId = MessageId.make(client.newId());
      const attachments = typeof ready === "function" ? undefined : ready.attachments;
      const requestId = RuntimeRequestId.make(forkUpdateKey(update));
      const jobOf = (prepared: ForkInboxPreparedReply) => {
        const job = message(
          item,
          forkInboxReply(update.text, prepared.text),
          prepared.attachments,
          messageId,
        );
        return "error" in job ? job : { ...job, talk: { requestId, text: prepared.text } };
      };
      submitEntry(item, "reply", map(ready, jobOf), {
        words: wordsOf(text, jobOf),
        message: {
          about: forkInboxUpdateTalkId(update),
          messageId,
          text: text.trim(),
          // oxlint-disable-next-line effecttsgo/global-date -- a client stamps what it shows, outside Effect
          at: new Date().toISOString(),
          ...(attachments?.length ? { attachments } : {}),
        },
        onLeave,
        ...box,
        undoTo: client.undoesReplies ? forkInboxUpdateId(update) : undefined,
      });
    },

    /** Takes a rating back, sent or not. The update is unread again once this resolves true. */
    async unrate(update: ForkInboxUpdateEntry) {
      const id = forkInboxUpdateId(update);
      if (session.undo(id) && !rated.has(id)) return true;
      const undone = await takeBack(
        [update],
        [{ ...update, change: { type: "rate", updateId: update.id, rating: null } }],
      );
      if (undone) rated.delete(id);
      return undone;
    },
    finishBriefing(briefing: ForkInboxBriefingEntry) {
      const { environmentId, threadId, id } = briefing;
      submit({ label: briefing.report, closes: [forkInboxBriefingId(briefing)] }, "done", {
        type: "acknowledge",
        batches: [{ read: readJob({ environmentId, threadId }, [id]) }],
      });
    },
    async snoozeEntry(entry: ForkInboxEntry, snoozedUntil: string | null) {
      const item = entry.reported ? null : ((await client.readItem(entry))?.item ?? null);
      return await actions.snooze(entry, item, snoozedUntil);
    },
    async dismissEntry(entry: ForkInboxEntry) {
      const item = await openItem(entry);
      if (item) actions.dismiss(entry, item);
      return item !== null;
    },
    async startThreadForEntry(entry: ForkInboxEntry, botName: string) {
      const item = await openItem(entry);
      return item
        ? actions.startThread(entry, item, forkInboxThreadBrief(entry, botName, item))
        : false;
    },
    async wake(entry: ForkInboxEntry) {
      await actions.snoozeEntry(entry, null);
    },
  };
  return actions;
}
export type ForkInboxActions = ReturnType<typeof createForkInboxActions>;
