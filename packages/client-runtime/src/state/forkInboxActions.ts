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
import type { ForkInboxItemResult } from "@t3tools/contracts/forkInboxList";
import { forkUpdateKey, type ForkUpdateRating } from "@t3tools/contracts/forkUpdates";
import type { ForkOfferTimes } from "@t3tools/contracts/forkCalendar";
import type { ForkInboxTalkRun, ForkInboxTalkSend } from "@t3tools/contracts/forkInboxTalk";
import { forkInboxBatchReply, forkInboxReply } from "@t3tools/contracts/forkBots";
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
import {
  canSnoozeForkInboxEntry,
  type ForkInboxBatchAskTarget,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
} from "./forkInboxList.ts";
import type {
  ForkInboxHolding,
  ForkInboxMessage,
  ForkInboxOutcome,
  ForkInboxSession,
  ForkInboxSubmissionKind,
  ForkInboxSubmitted,
} from "./forkInboxSession.ts";
import {
  type ForkInboxDraftItem,
  type ForkInboxQuestionItem,
  type ForkInboxSecretItem,
  forkInboxThreadBrief,
} from "./forkInboxText.ts";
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
      readonly recipientName: string;
      /** The draft as it was on screen, for the user's words to go back into it. */
      readonly written?: Pick<
        ForkInboxDraftItem,
        "text" | "subject" | "recipientAddress" | "platform"
      >;
    })
  | (Target & {
      readonly type: "decline";
      readonly turnItemId: TurnItemId;
      readonly forkRevision?: number | undefined;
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

/** Runs one submission. Running the same one again repeats nothing the server already did. */
async function runForkInboxJob(
  client: ForkInboxClient,
  job: ForkInboxJob,
  sendBy?: number,
): Promise<ForkInboxOutcome> {
  const m = client.messages;
  const explain = (failure: unknown) =>
    thrownErrorMessage(failure, m) ?? m(msg("Failed to send the answer."));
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
            ...(job.talk ? { forkInboxTalk: job.talk } : {}),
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
  explain: (_job, title, reason) => {
    const m = client.messages;
    if (reason === "unconfirmed") {
      client.notify({
        type: "error",
        title: m(msg("Couldn't confirm this was sent")),
        description: title,
      });
      return m(msg("Couldn't confirm this was sent. Check in Comma before you send it again."));
    }
    const why = m(msg("It could not go out within a minute of Send. Press Send to try again."));
    client.notify({ type: "error", title: m(msg`Not sent: ${{ title }}`), description: why });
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
  "environmentId" | "threadId" | "key" | "version" | "title"
>;

/** What a read of the list has to say of it, a request or an update. */
export type ForkInboxListed = ForkInboxSubject & Pick<ForkInboxEntry, "talk">;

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
    failureOf(
      forkInboxOutcomeOf(
        result,
        (cause) => thrownErrorMessage(cause, m) ?? m(msg("Failed to send the answer.")),
      ),
    );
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
      readonly onLeave?: (() => void) | undefined;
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
      onLeave: options.onLeave,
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
          outcome = refused(thrownErrorMessage(cause, m) ?? m(msg("Failed to send the answer.")));
        }
        await options.settled?.(outcome);
        return outcome;
      },
    });
  };

  /** Reads the list until it shows what the server did with an entry, or insists it did nothing. */
  const confirm = async (
    entry: ForkInboxSubject & Pick<ForkInboxEntry, "talk">,
    isReply: boolean,
  ) => {
    const { listed } = client;
    if (!listed) return void (await client.refresh(entry.environmentId));
    const isAsSent = () => {
      const row = listed(entry);
      if (!row || forkInboxVersionId(row) !== forkInboxVersionId(entry)) return false;
      // Opening it clears old news, which is not the server moving it.
      const news = row.talk?.news;
      return !isReply || (!row.talk?.waitingSince && (!news || news === entry.talk?.news));
    };
    for (let read = 1, stale = 0, wait = FIRST_WAIT_MS; read <= MAX_READS; read++) {
      const wasRead = (await client.refresh(entry.environmentId)) !== false;
      if (wasRead && (!isAsSent() || ++stale >= STALE_READS)) return;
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
      "staysOpen" | "onSent" | "message" | "submitted" | "undoTo" | "onLeave" | "words"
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
          await confirm(entry, options?.message !== undefined);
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
    { environmentId, threadId, key, itemId, version, title }: ForkInboxEntry,
    kind: ForkInboxSubmitted["kind"],
    answers?: ProviderUserInputAnswers,
  ): ForkInboxSubmitted => ({
    kind,
    about: withoutUndefined({ environmentId, threadId, key, itemId, version, title }),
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
  ): ForkInboxJob => ({
    type: "draft",
    environmentId,
    threadId: item.threadId,
    turnItemId: item.id,
    expected: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
    action,
    recipientName: item.recipientName,
    ...(action.type === "send"
      ? {
          written: {
            text: item.text,
            recipientAddress: item.recipientAddress,
            platform: item.platform,
            ...(item.subject === undefined ? {} : { subject: item.subject }),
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
  const unsavedDraftText = (environmentId: EnvironmentId, item: ForkInboxDraftItem) => {
    const { text } = commaDraftFields(item, client.readDraftEdit?.(environmentId, item) ?? null);
    return text.trim() && text !== item.text ? text : undefined;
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
    ) {
      const messageId = MessageId.make(client.newId());
      const edited =
        item.type === "comma_draft" ? unsavedDraftText(entry.environmentId, item) : undefined;
      const times = item.type === "comma_draft" ? undefined : client.readTimes?.(entry, item);
      const talk = {
        ...talkOf(entry, item),
        ...(edited === undefined ? {} : { draftText: edited }),
        ...(times ? { times } : {}),
      };
      const attachments = typeof ready === "function" ? undefined : ready.attachments;
      const jobOf = (prepared: ForkInboxPreparedReply) => {
        const job = message(
          entry,
          forkInboxReply(entry.title, prepared.text),
          prepared.attachments,
          messageId,
        );
        return "error" in job ? job : { ...job, talk: { ...talk, text: prepared.text } };
      };
      submitEntry(entry, "reply", map(ready, jobOf), {
        words: wordsOf(text, jobOf),
        message: {
          about: forkInboxEntryId({ ...entry, key: item.forkTalk?.id ?? entry.key }),
          messageId,
          text: text.trim(),
          // oxlint-disable-next-line effecttsgo/global-date -- a client stamps what it shows, outside Effect
          at: new Date().toISOString(),
          ...(attachments?.length ? { attachments } : {}),
        },
        onLeave,
        undoTo: client.undoesReplies ? forkInboxVersionId(entry) : undefined,
      });
      // Where it can be undone, that already says what became of it.
      if (client.undoesReplies) return;
      const bot = client.readThread(refOf(entry))?.title?.trim();
      client.notify({
        type: "success",
        title: bot ? m(msg`With ${{ bot }}`) : m(msg("With the agent")),
        description: entry.title,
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
          ...prepared,
        })),
        { submitted: submitted(entry, "answer", picked) },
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
      const { environmentId } = entry;
      if (item.type === "secret_request")
        return submitEntry(entry, "dismiss", decline(environmentId, item));
      if (item.type === "comma_draft")
        return submitEntry(entry, "dismiss", draft(environmentId, item, { type: "discard" }));
      const target = {
        environmentId,
        threadId: item.threadId,
        commandId: commandId(),
        requestId: item.requestId,
      };
      submitEntry(
        entry,
        "dismiss",
        item.responseMode === "message"
          ? { ...target, type: "dismiss", forkRevision: item.questions[0]?.forkRevision }
          : // A live picker blocks its run, so it needs an answer rather than a dismissal.
            {
              ...target,
              type: "answer",
              dismisses: true,
              answers: Object.fromEntries(
                item.questions.map(({ id }) => [id, FORK_BOT_DISMISS_TEXT]),
              ),
            },
        { submitted: submitted(entry, "dismiss") },
      );
    },

    sendDraft(entry: ForkInboxEntry, item: ForkInboxDraftItem, action: ForkCommaDraftAction) {
      submitEntry(entry, "send", draft(entry.environmentId, item, action));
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
        }),
      };
      submit(
        { label: update.text, closes: [id] },
        rating,
        { type: "acknowledge", batches: [{ read }] },
        { onSent: () => void rated.add(id) },
      );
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

    /**
     * Batch-answers reversible (`confirm === false`) decisions behind the 6s Undo bar,
     * revalidating every item's revision before dispatch and supporting partial-failure Retry.
     */
    batchAnswer(input: {
      readonly entries: readonly ForkInboxEntry[];
      readonly optionLabel: string;
      readonly summary: string;
      readonly formatPartial: (succeeded: number, failed: number) => string;
      readonly onUndo?: (() => void) | undefined;
    }) {
      const { entries, optionLabel, summary, formatPartial, onUndo } = input;
      if (entries.length === 0) return;
      const runSubset = async (
        subset: readonly ForkInboxEntry[],
        priorSucceeded: number,
      ): Promise<ForkInboxOutcome> => {
        const failedEntries: ForkInboxEntry[] = [];
        let succeeded = priorSucceeded;
        let firstError: string | null = null;
        const envs = new Set<EnvironmentId>();
        for (const entry of subset) {
          envs.add(entry.environmentId);
          const item = await openItem(entry);
          const q =
            item?.type === "user_input_request" &&
            item.status === "waiting" &&
            item.questions.length === 1
              ? item.questions[0]
              : undefined;
          const versionOk = entry.reported
            ? item?.type === "user_input_request" && item.requestId === entry.key
            : String(q?.forkRevision ?? "") === (entry.version ?? "");
          if (
            !item ||
            item.type !== "user_input_request" ||
            !q ||
            !versionOk ||
            q.forkFacts?.confirm !== false ||
            !q.options.some(({ label }) => label === optionLabel)
          ) {
            failedEntries.push(entry);
            firstError ??= m(msg("This item changed or closed. Reselect it to act."));
            continue;
          }
          const outcome = await runForkInboxJob(client, {
            type: "answer",
            environmentId: entry.environmentId,
            threadId: entry.threadId,
            commandId: commandId(),
            requestId: item.requestId,
            answers: { [q.id]: optionLabel },
          });
          if (outcome.type === "sent") {
            succeeded += 1;
            client.onSent?.(
              {
                type: "answer",
                environmentId: entry.environmentId,
                threadId: entry.threadId,
                commandId: commandId(),
                requestId: item.requestId,
                answers: { [q.id]: optionLabel },
              },
              [forkInboxVersionId(entry)],
            );
          } else {
            failedEntries.push(entry);
            firstError ??= outcome.error ?? m(msg("Failed to send the answer."));
          }
        }
        for (const environmentId of envs) await client.refresh(environmentId);
        if (failedEntries.length === 0) return SENT;
        return {
          type: "partial",
          summary: formatPartial(succeeded, failedEntries.length),
          succeeded,
          failed: failedEntries.length,
          failedCloses: failedEntries.map(forkInboxVersionId),
          error: firstError ?? m(msg("Failed to send the answer.")),
          retry: () => runSubset(failedEntries, succeeded),
        };
      };
      session.submit({
        kind: "answer",
        label: optionLabel,
        summary,
        batch: true,
        closes: entries.map(forkInboxVersionId),
        onUndo,
        dispatch: () => runSubset(entries, 0),
      });
    },

    /**
     * Guarded `Ship all N`: held behind the 6s Undo bar and revalidates revision, `!since`,
     * unambiguous ship label, and live GitHub PR gates (open, non-draft, mergeable, green checks)
     * right before dispatching `[Approved · ...]` to each owning agent.
     */
    batchShipPullRequests(input: {
      readonly entries: readonly ForkInboxEntry[];
      readonly shipLabel: string;
      readonly summary: string;
      readonly formatPartial: (succeeded: number, failed: number) => string;
      readonly revalidatePullRequest: (
        entry: ForkInboxEntry,
        item: ForkInboxQuestionItem,
      ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }>;
      readonly onUndo?: (() => void) | undefined;
    }) {
      const { entries, shipLabel, summary, formatPartial, revalidatePullRequest, onUndo } = input;
      if (entries.length === 0) return;
      const runSubset = async (
        subset: readonly ForkInboxEntry[],
        priorSucceeded: number,
      ): Promise<ForkInboxOutcome> => {
        const failedEntries: ForkInboxEntry[] = [];
        let succeeded = priorSucceeded;
        let firstError: string | null = null;
        const envs = new Set<EnvironmentId>();
        for (const entry of subset) {
          envs.add(entry.environmentId);
          const item = await openItem(entry);
          const q =
            item?.type === "user_input_request" &&
            item.status === "waiting" &&
            item.questions.length === 1
              ? item.questions[0]
              : undefined;
          const versionOk = String(q?.forkRevision ?? "") === (entry.version ?? "");
          const pr = q?.forkFacts?.pullRequest;
          if (
            !item ||
            item.type !== "user_input_request" ||
            !q ||
            !versionOk ||
            !pr ||
            pr.since !== undefined ||
            !pr.ships?.includes(shipLabel)
          ) {
            failedEntries.push(entry);
            firstError ??= m(msg("This pull request changed or is no longer eligible to ship."));
            continue;
          }
          const gate = await revalidatePullRequest(entry, item);
          if (!gate.ok) {
            failedEntries.push(entry);
            firstError ??= gate.reason;
            continue;
          }
          const job: ForkInboxJob = {
            type: "answer",
            environmentId: entry.environmentId,
            threadId: entry.threadId,
            commandId: commandId(),
            requestId: item.requestId,
            answers: { [q.id]: shipLabel },
          };
          const outcome = await runForkInboxJob(client, job);
          if (outcome.type === "sent") {
            succeeded += 1;
            client.onSent?.(job, [forkInboxVersionId(entry)]);
          } else {
            failedEntries.push(entry);
            firstError ??= outcome.error ?? m(msg("Failed to approve pull request."));
          }
        }
        for (const environmentId of envs) await client.refresh(environmentId);
        if (failedEntries.length === 0) return SENT;
        return {
          type: "partial",
          summary: formatPartial(succeeded, failedEntries.length),
          succeeded,
          failed: failedEntries.length,
          failedCloses: failedEntries.map(forkInboxVersionId),
          error: firstError ?? m(msg("Failed to approve pull requests.")),
          retry: () => runSubset(failedEntries, succeeded),
        };
      };
      session.submit({
        kind: "answer",
        label: shipLabel,
        summary,
        batch: true,
        closes: entries.map(forkInboxVersionId),
        onUndo,
        dispatch: () => runSubset(entries, 0),
      });
    },

    batchSnooze(input: {
      readonly entries: readonly ForkInboxEntry[];
      readonly snoozedUntil: string;
      readonly summary: string;
      readonly formatPartial: (succeeded: number, failed: number) => string;
      readonly onUndo?: (() => void) | undefined;
    }) {
      const { entries, snoozedUntil, summary, formatPartial, onUndo } = input;
      if (entries.length === 0) return;
      const runSubset = async (
        subset: readonly ForkInboxEntry[],
        priorSucceeded: number,
      ): Promise<ForkInboxOutcome> => {
        const failedEntries: ForkInboxEntry[] = [];
        let succeeded = priorSucceeded;
        let firstError: string | null = null;
        const envs = new Set<EnvironmentId>();
        for (const entry of subset) {
          envs.add(entry.environmentId);
          if (!canSnoozeForkInboxEntry(entry)) {
            failedEntries.push(entry);
            firstError ??= m(msg("This item cannot be snoozed."));
            continue;
          }
          if (entry.reported && entry.itemId) {
            const error = failure(
              await client.snoozeItem({
                environmentId: entry.environmentId,
                input: { threadId: entry.threadId, itemId: entry.itemId, snoozedUntil },
              }),
            );
            if (error === null) succeeded += 1;
            else {
              failedEntries.push(entry);
              firstError ??= error;
            }
            continue;
          }
          const item = await openItem(entry);
          const q =
            item?.type === "user_input_request" && item.status === "waiting"
              ? item.questions[0]
              : undefined;
          const revision = q?.forkRevision;
          if (
            !item ||
            item.type !== "user_input_request" ||
            !revision ||
            String(revision) !== (entry.version ?? "")
          ) {
            failedEntries.push(entry);
            firstError ??= m(msg("This item changed or closed. Reselect it to snooze."));
            continue;
          }
          const error = failure(
            await client.snoozeQuestion({
              environmentId: entry.environmentId,
              input: {
                threadId: entry.threadId,
                requestId: item.requestId,
                revision,
                snoozedUntil,
              },
            }),
          );
          if (error === null) succeeded += 1;
          else {
            failedEntries.push(entry);
            firstError ??= error;
          }
        }
        for (const environmentId of envs) await client.refresh(environmentId);
        if (failedEntries.length === 0) return SENT;
        return {
          type: "partial",
          summary: formatPartial(succeeded, failedEntries.length),
          succeeded,
          failed: failedEntries.length,
          failedCloses: failedEntries.map(forkInboxVersionId),
          error: firstError ?? m(msg("Could not snooze items.")),
          retry: () => runSubset(failedEntries, succeeded),
        };
      };
      session.submit({
        kind: "answer",
        label: summary,
        summary,
        batch: true,
        closes: entries.map(forkInboxVersionId),
        onUndo,
        dispatch: () => runSubset(entries, 0),
      });
    },

    batchDismiss(input: {
      readonly entries: readonly ForkInboxEntry[];
      readonly summary: string;
      readonly formatPartial: (succeeded: number, failed: number) => string;
      readonly onUndo?: (() => void) | undefined;
    }) {
      const { entries, summary, formatPartial, onUndo } = input;
      if (entries.length === 0) return;
      const runSubset = async (
        subset: readonly ForkInboxEntry[],
        priorSucceeded: number,
      ): Promise<ForkInboxOutcome> => {
        const failedEntries: ForkInboxEntry[] = [];
        let succeeded = priorSucceeded;
        let firstError: string | null = null;
        const envs = new Set<EnvironmentId>();
        for (const entry of subset) {
          envs.add(entry.environmentId);
          const item = await openItem(entry);
          const q =
            item?.type === "user_input_request" &&
            item.status === "waiting" &&
            item.questions.length === 1
              ? item.questions[0]
              : undefined;
          const versionOk = entry.reported
            ? item?.type === "user_input_request" && item.requestId === entry.key
            : String(q?.forkRevision ?? "") === (entry.version ?? "");
          const reversible =
            q !== undefined &&
            !q.forkTask &&
            !q.forkSignInInstanceId &&
            !q.forkManualAuth &&
            (q.forkFacts?.confirm === false || Boolean(q.forkFacts?.pullRequest));
          if (!item || item.type !== "user_input_request" || !q || !versionOk || !reversible) {
            failedEntries.push(entry);
            firstError ??= m(msg("This item changed or can no longer be dismissed in a batch."));
            continue;
          }
          const outcome = await runForkInboxJob(
            client,
            item.responseMode === "message"
              ? {
                  type: "dismiss",
                  environmentId: entry.environmentId,
                  threadId: entry.threadId,
                  commandId: commandId(),
                  requestId: item.requestId,
                  forkRevision: q.forkRevision,
                }
              : {
                  type: "answer",
                  environmentId: entry.environmentId,
                  threadId: entry.threadId,
                  commandId: commandId(),
                  requestId: item.requestId,
                  dismisses: true,
                  answers: Object.fromEntries(
                    item.questions.map(({ id }) => [id, FORK_BOT_DISMISS_TEXT]),
                  ),
                },
          );
          if (outcome.type === "sent") succeeded += 1;
          else {
            failedEntries.push(entry);
            firstError ??= outcome.error ?? m(msg("Failed to dismiss item."));
          }
        }
        for (const environmentId of envs) await client.refresh(environmentId);
        if (failedEntries.length === 0) return SENT;
        return {
          type: "partial",
          summary: formatPartial(succeeded, failedEntries.length),
          succeeded,
          failed: failedEntries.length,
          failedCloses: failedEntries.map(forkInboxVersionId),
          error: firstError ?? m(msg("Failed to dismiss items.")),
          retry: () => runSubset(failedEntries, succeeded),
        };
      };
      session.submit({
        kind: "dismiss",
        label: summary,
        summary,
        batch: true,
        closes: entries.map(forkInboxVersionId),
        onUndo,
        dispatch: () => runSubset(entries, 0),
      });
    },

    /**
     * Shared one-line `Ask` batch-prompt dispatch behind the 6s Undo bar.
     * Strictly feedback/steering — never closes or approves any card.
     * Consolidated `[Inbox batch reply · N items]` when multiple items share a thread;
     * one `[Inbox reply]` per owning thread when single-item per thread.
     */
    batchAsk(input: {
      readonly targets: readonly ForkInboxBatchAskTarget[];
      readonly text: string;
      readonly summary: string;
      readonly formatPartial: (succeeded: number, failed: number) => string;
      readonly replaceKey?: string | undefined;
      readonly onUndo?: (() => void) | undefined;
      readonly onFailed?: (() => void) | undefined;
      readonly onRecovered?: (() => void) | undefined;
      readonly onLeave?: (() => void) | undefined;
    }) {
      const {
        targets,
        text,
        summary,
        formatPartial,
        replaceKey,
        onUndo,
        onFailed,
        onRecovered,
        onLeave,
      } = input;
      const trimmed = text.trim();
      if (targets.length === 0 || !trimmed) return;
      const recoverySlot =
        replaceKey ??
        `ask:${[...targets]
          .map((target) => target.versionId)
          .sort()
          .join(",")}`;
      const runSubset = async (
        subset: readonly ForkInboxBatchAskTarget[],
        priorSucceeded: number,
      ): Promise<ForkInboxOutcome> => {
        const failedTargets: ForkInboxBatchAskTarget[] = [];
        const validByThread = new Map<string, ForkInboxBatchAskTarget[]>();
        let succeeded = priorSucceeded;
        let firstError: string | null = null;
        const envs = new Set<EnvironmentId>();

        for (const target of subset) {
          envs.add(target.environmentId);
          if (!target.isUpdate) {
            const detail = await client.readItem({
              environmentId: target.environmentId,
              threadId: target.threadId,
              botId: target.botId,
              key: target.key,
              type: "question",
              title: target.title,
              category: "decision",
              createdAt: "",
              ...(target.revision ? { version: target.revision } : {}),
            });
            const item = detail?.item;
            const q =
              item?.type === "user_input_request" && item.status === "waiting"
                ? item.questions[0]
                : undefined;
            const versionOk =
              q !== undefined &&
              (target.revision === undefined || String(q.forkRevision ?? "") === target.revision);
            if (!versionOk) {
              failedTargets.push(target);
              firstError ??= m(msg("One or more items changed or closed. Reselect to ask."));
              continue;
            }
          }
          const threadKey = `${target.environmentId}\n${target.threadId}`;
          validByThread.set(threadKey, [...(validByThread.get(threadKey) ?? []), target]);
        }

        for (const group of validByThread.values()) {
          const first = group[0]!;
          const body =
            group.length >= 2
              ? forkInboxBatchReply(
                  group.map((item) => ({
                    requestId: item.key,
                    revision: item.revision,
                    reportItemId: item.reportItemId,
                    title: item.title,
                  })),
                  trimmed,
                )
              : forkInboxReply(first.title, trimmed);
          const job = message(
            { environmentId: first.environmentId, threadId: first.threadId },
            body,
          );
          if ("error" in job) {
            failedTargets.push(...group);
            firstError ??= job.error;
            continue;
          }
          const outcome = await runForkInboxJob(client, job);
          if (outcome.type === "sent") succeeded += group.length;
          else {
            failedTargets.push(...group);
            firstError ??= outcome.error ?? m(msg("Failed to send batch feedback."));
          }
        }
        for (const environmentId of envs) await client.refresh(environmentId);
        if (failedTargets.length === 0) return SENT;
        return {
          type: "partial",
          summary: formatPartial(succeeded, failedTargets.length),
          succeeded,
          failed: failedTargets.length,
          failedCloses: failedTargets.map((target) => target.versionId),
          error: firstError ?? m(msg("Failed to send batch feedback.")),
          retry: () => runSubset(failedTargets, succeeded),
        };
      };
      session.submit({
        kind: "reply",
        label: summary,
        summary,
        batch: true,
        replaceKey: recoverySlot,
        staysOpen: true,
        closes: [],
        onUndo,
        onFailed,
        onRecovered,
        onLeave,
        dispatch: () => runSubset(targets, 0),
      });
    },

    batchAcknowledgeUpdates(input: {
      readonly updates: readonly ForkInboxUpdateEntry[];
      readonly summary: string;
      readonly formatPartial: (succeeded: number, failed: number) => string;
      readonly onUndo?: (() => void) | undefined;
    }) {
      const { updates, summary, formatPartial, onUndo } = input;
      if (updates.length === 0) return;
      const runSubset = async (
        subset: readonly ForkInboxUpdateEntry[],
        priorSucceeded: number,
      ): Promise<ForkInboxOutcome> => {
        const byThread = new Map<string, ForkInboxUpdateEntry[]>();
        for (const update of subset) {
          const key = `${update.environmentId}\n${update.threadId}`;
          byThread.set(key, [...(byThread.get(key) ?? []), update]);
        }
        const failedUpdates: ForkInboxUpdateEntry[] = [];
        let succeeded = priorSucceeded;
        let firstError: string | null = null;
        const envs = new Set<EnvironmentId>();
        for (const group of byThread.values()) {
          const [{ environmentId, threadId }] = group as [ForkInboxUpdateEntry];
          envs.add(environmentId);
          const error = failure(
            await client.actOnInbox({
              environmentId,
              input: {
                threadId,
                commandId: commandId(),
                change: { type: "acknowledge", updateIds: group.map(({ id }) => id) },
              },
            }),
          );
          if (error === null) succeeded += group.length;
          else {
            failedUpdates.push(...group);
            firstError ??= error;
          }
        }
        for (const environmentId of envs) await client.refresh(environmentId);
        if (failedUpdates.length === 0) return SENT;
        return {
          type: "partial",
          summary: formatPartial(succeeded, failedUpdates.length),
          succeeded,
          failed: failedUpdates.length,
          failedCloses: failedUpdates.map(forkInboxUpdateId),
          error: firstError ?? m(msg("Failed to mark updates read.")),
          retry: () => runSubset(failedUpdates, succeeded),
        };
      };
      session.submit({
        kind: "answer",
        label: summary,
        summary,
        batch: true,
        closes: updates.map(forkInboxUpdateId),
        onUndo,
        dispatch: () => runSubset(updates, 0),
      });
    },

    batchRateUpdatesLess(input: {
      readonly updates: readonly ForkInboxUpdateEntry[];
      readonly summary: string;
      readonly formatPartial: (succeeded: number, failed: number) => string;
      readonly onUndo?: (() => void) | undefined;
    }) {
      const { updates, summary, formatPartial, onUndo } = input;
      if (updates.length === 0) return;
      const runSubset = async (
        subset: readonly ForkInboxUpdateEntry[],
        priorSucceeded: number,
      ): Promise<ForkInboxOutcome> => {
        const failedUpdates: ForkInboxUpdateEntry[] = [];
        let succeeded = priorSucceeded;
        let firstError: string | null = null;
        const envs = new Set<EnvironmentId>();
        for (const update of subset) {
          envs.add(update.environmentId);
          const error = failure(
            await client.actOnInbox({
              environmentId: update.environmentId,
              input: {
                threadId: update.threadId,
                commandId: commandId(),
                change: { type: "rate", updateId: update.id, rating: "less" },
              },
            }),
          );
          if (error === null) {
            succeeded += 1;
            rated.add(forkInboxUpdateId(update));
          } else {
            failedUpdates.push(update);
            firstError ??= error;
          }
        }
        for (const environmentId of envs) await client.refresh(environmentId);
        if (failedUpdates.length === 0) return SENT;
        return {
          type: "partial",
          summary: formatPartial(succeeded, failedUpdates.length),
          succeeded,
          failed: failedUpdates.length,
          failedCloses: failedUpdates.map(forkInboxUpdateId),
          error: firstError ?? m(msg("Failed to rate updates.")),
          retry: () => runSubset(failedUpdates, succeeded),
        };
      };
      session.submit({
        kind: "less",
        label: summary,
        summary,
        batch: true,
        closes: updates.map(forkInboxUpdateId),
        onUndo,
        dispatch: () => runSubset(updates, 0),
      });
    },
  };
  return actions;
}
export type ForkInboxActions = ReturnType<typeof createForkInboxActions>;
