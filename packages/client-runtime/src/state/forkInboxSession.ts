// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- The undo window belongs to a screen, outside an Effect runtime.

import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import type { ForkInboxEntry } from "./forkInboxList.ts";

/** How long an answer waits before it leaves, so it can be taken back. */
const FORK_INBOX_UNDO_WINDOW_MS = 6_000;

/**
 * How long after the press a message to a person may still leave. An answer to an agent can wait for
 * a connection, but nobody expects their own email to go out the next morning.
 */
const FORK_INBOX_SEND_LIMIT_MS = 60_000;

export type ForkInboxSubmissionKind =
  | "answer"
  | "dismiss"
  /** Goes to a person. It leaves within a minute of the press or not at all, and is never repeated. */
  | "send"
  | "reply"
  | "thread"
  | "more"
  | "less"
  | "lower"
  | "done";

/** What the user did with a question, for whoever still shows it. */
export interface ForkInboxSubmitted {
  readonly kind: "answer" | "dismiss";
  readonly about: Pick<
    ForkInboxEntry,
    "environmentId" | "threadId" | "key" | "itemId" | "version" | "title"
  >;
  readonly answers?: ProviderUserInputAnswers | undefined;
  readonly at: string;
}

export interface ForkInboxPending {
  readonly id: string;
  readonly closes: readonly string[];
  readonly kind: ForkInboxSubmissionKind;
  readonly label: string;
  /** Custom summary wording for batch submissions (e.g. "4 kept", "Sending to 4"). */
  readonly summary?: string | undefined;
  /** The undo window is over, and it waits for its machine to come back. */
  readonly held?: true;
}

/** A batch submission where some items succeeded and others failed; Retry replays ONLY failures. */
export interface ForkInboxPartialFailure {
  readonly id: string;
  readonly summary: string;
  readonly succeeded: number;
  readonly failed: number;
  readonly failedCloses: readonly string[];
  readonly error: string | null;
}

/**
 * How one attempt ended. `unreached` never left this device. `unknown` may have arrived, so it is
 * only ever repeated as the same command, which the server runs once.
 */
export type ForkInboxOutcome =
  | { readonly type: "sent" }
  | {
      readonly type: "refused" | "unreached" | "unknown";
      readonly error: string | null;
    }
  | {
      readonly type: "partial";
      readonly summary: string;
      readonly succeeded: number;
      readonly failed: number;
      readonly failedCloses: readonly string[];
      readonly error: string | null;
      readonly retry: () => Promise<ForkInboxOutcome>;
    };

/** Words the user typed about an item. They leave at once and stay on screen until they are there. */
export interface ForkInboxMessage {
  /** The item, by `forkInboxTalkId`. */
  readonly about: string;
  readonly messageId: string;
  readonly text: string;
  readonly at: string;
  readonly attachments?: readonly ChatAttachment[] | undefined;
}
export interface ForkInboxOutgoing extends ForkInboxMessage {
  /** The submission that carries it. */
  readonly id: string;
  /** `held` waits for its machine. `failed` waits for the user. */
  readonly phase: "sending" | "held" | "failed" | "sent";
  readonly error?: string | undefined;
  /** It certainly never arrived, so it can be changed and sent as something new. */
  readonly editable: boolean;
  /** It still waits out the undo window, so its words are also still in the reply box. */
  readonly undoable?: true;
}

export interface ForkInboxSubmission<Job> {
  readonly message?: ForkInboxMessage | undefined;
  /** Set where a message waits out the undo window as an answer does: the version Undo opens. */
  readonly undoTo?: string | undefined;
  readonly kind: ForkInboxSubmissionKind;
  readonly label: string;
  /** Custom summary wording shown in Undo status for batch submissions. */
  readonly summary?: string | undefined;
  /** Batch submissions keep their 6s Undo window across navigation and cancel safely on restart if unpersisted. */
  readonly batch?: boolean | undefined;
  /** Recovery slot key; submitting a replacement with the same key retires stale partial Retry rows. */
  readonly replaceKey?: string | undefined;
  /** Called when taken back during the Undo window to restore selection, focus, and Ask draft. */
  readonly onUndo?: (() => void) | undefined;
  /** Called when a batch submission fails completely after the Undo window (e.g. restore Ask draft without overwriting newer edits). */
  readonly onFailed?: (() => void) | undefined;
  /** Called when retrying a failed batch submission succeeds so unchanged restored drafts can clear. */
  readonly onRecovered?: (() => void) | undefined;
  /** What it closes, by version. It leaves the list now and comes back if this does not go through. */
  readonly closes: readonly string[];
  /** The entry stays open on the server, as a draft does while its bot reads a reply. */
  readonly staysOpen?: boolean | undefined;
  /** Kept with the first of what it closes. */
  readonly submitted?: ForkInboxSubmitted | undefined;
  /** It can no longer be undone, and is kept here from now on rather than where it was typed. */
  readonly onLeave?: (() => void) | undefined;
  /** Resolves once the list was read again after the attempt. Past `sendBy`, it must not leave. */
  readonly dispatch: (sendBy?: number) => Promise<ForkInboxOutcome>;
  /**
   * The same submission as data, so it outlives the app. Without it, it lives in memory only. A
   * promise stands for one still being prepared, null for one that cannot be sent.
   */
  readonly job?: Job | Promise<Job | null> | undefined;
  /**
   * The words alone, stored as not sent until `job` is known. If the app closes before that, they
   * come back with this reason and wait for the user, since they may mean little without the files.
   */
  readonly unready?: { readonly job: Job; readonly reason: string } | null | undefined;
}

export interface ForkInboxSavedSubmission<Job> {
  readonly message?: ForkInboxMessage | undefined;
  readonly id: string;
  readonly kind: ForkInboxSubmissionKind;
  readonly label: string;
  readonly closes: readonly string[];
  readonly staysOpen?: boolean | undefined;
  readonly submitted?: ForkInboxSubmitted | undefined;
  readonly job: Job;
  /** It was handed to the connection at least once, so it can no longer be taken back. */
  readonly attempted: boolean;
  /** Words the server refused, and why. They wait for the user, never for a connection. */
  readonly refused?: string | undefined;
  /** When the user pressed Send. A `send` without it is too old to go out. */
  readonly pressedAt?: number | undefined;
  /** With `refused`: it may have gone out all the same. */
  readonly unconfirmed?: true | undefined;
}

export interface ForkInboxSessionState {
  /** Versions of entries this client closed. */
  readonly closed: ReadonlySet<string>;
  /** What this client did with a question, by version, for as long as it was not undone or refused. */
  readonly submitted: ReadonlyMap<string, ForkInboxSubmitted>;
  /** Why an entry came back, by version. */
  readonly errors: ReadonlyMap<string, string>;
  /** Those of them that may have gone out all the same. */
  readonly unconfirmed: ReadonlySet<string>;
  /** What can still be taken back, oldest first. */
  readonly pending: readonly ForkInboxPending[];
  /** Partial batch failures waiting for Retry or dismissal, oldest first. */
  readonly partialFailures: readonly ForkInboxPartialFailure[];
  /** The entry an undo brought back, for the page to open again. */
  readonly returned: string | null;
  /** What the user wrote about items, oldest first. */
  readonly outgoing: readonly ForkInboxOutgoing[];
}

interface Waiting<Job> {
  readonly submission: ForkInboxSubmission<Job>;
  job: Job | undefined;
  /** Settles once `job` is known. */
  readonly preparing: Promise<void> | null;
  /** On its way to being sent, so a second call does not send it too. */
  leaving?: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  phase: "window" | "held" | "sending" | "failed";
  attempted: boolean;
  error?: string | undefined;
  /** An attempt got no reply, so the server may have it. */
  uncertain?: boolean;
  unclear?: number;
  pressedAt: number | undefined;
  /** Set once the user took it back on the server: it must not be repeated. Called when it is over. */
  onDropped?: () => void;
}

/** Words that leave at once are answered, not taken back: stopping the bot is their undo. */
const undoes = <Job>({ message, undoTo }: ForkInboxSubmission<Job>) =>
  !message || undoTo !== undefined;

const isEditable = <Job>({ phase, attempted, uncertain }: Waiting<Job>) =>
  !uncertain && (phase === "failed" || (phase === "held" && !attempted));

/** The item may be read a moment after its list was, so what was sent stays known for a while. */
const SENT_KEPT = 20;

/** What a client that keeps submissions across restarts and lost connections supplies. */
export interface ForkInboxHolding<Job> {
  /** Resolves once stored. Nothing is sent before what it would take to repeat it is stored. */
  readonly save: (submissions: readonly ForkInboxSavedSubmission<Job>[]) => Promise<void>;
  /** Whether the machines it goes to are connected. */
  readonly reachable: (job: Job) => boolean;
  readonly replay: (
    job: Job,
    submission: { readonly label: string; readonly closes: readonly string[] },
    sendBy?: number,
  ) => Promise<ForkInboxOutcome>;
  /** What becomes of a message to a person that did not go out, or that nobody can vouch for. */
  readonly sends: {
    /** Tells the user why it is back. */
    readonly explain: (job: Job, label: string, why: "late" | "unconfirmed") => string;
    /** Puts the user's words back where they were typed, unless newer ones are there. */
    readonly giveBack: (job: Job) => void;
  };
  /** Whether any version it closed is still open in the list as last read. */
  readonly stillOpen: (closes: readonly string[]) => boolean;
  /** Also stores words the server refused, so they come back as not sent after a restart. */
  readonly keepsRefused?: boolean;
  /**
   * How many attempts may end in an unclear error before it comes back as not sent. Being out of
   * reach never counts. Left out, it goes on trying.
   */
  readonly unclearAttempts?: number;
  readonly retryMs?: number;
}

const EMPTY: ForkInboxSessionState = {
  closed: new Set(),
  submitted: new Map(),
  errors: new Map(),
  unconfirmed: new Set(),
  pending: [],
  partialFailures: [],
  returned: null,
  outgoing: [],
};

const withSubmitted = (
  known: ForkInboxSessionState["submitted"],
  made: readonly Pick<ForkInboxSubmission<never>, "closes" | "submitted">[],
) =>
  new Map([
    ...known,
    ...made.flatMap(({ closes: [id], submitted }) =>
      id !== undefined && submitted ? [[id, submitted] as const] : [],
    ),
  ]);

/**
 * Submissions wait out the undo window in the order they were made. Each leaves once: undoing takes
 * it out, and flushing sends whatever still waits. With `holding`, one that finds no connection
 * waits for it rather than coming back, and one the app closed on is sent at the next start.
 */
export function createForkInboxSession<Job = never>(options: {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly windowMs?: number;
  readonly holding?: ForkInboxHolding<Job>;
}) {
  const { registry, holding } = options;
  const windowMs = options.windowMs ?? FORK_INBOX_UNDO_WINDOW_MS;
  const stateAtom = Atom.make<ForkInboxSessionState>(EMPTY).pipe(
    Atom.keepAlive,
    Atom.withLabel("fork-inbox:session"),
  );
  const waiting = new Map<string, Waiting<Job>>();
  const partials = new Map<
    string,
    {
      readonly failure: ForkInboxPartialFailure;
      readonly retry: () => Promise<ForkInboxOutcome>;
      readonly replaceKey?: string | undefined;
      readonly onRecovered?: (() => void) | undefined;
    }
  >();
  const latestByReplaceKey = new Map<string, string>();
  const stamp = Date.now().toString(36);
  let nextId = 0;
  let stored: Promise<void> = Promise.resolve();
  let retry: ReturnType<typeof setTimeout> | null = null;

  const update = (change: (state: ForkInboxSessionState) => Partial<ForkInboxSessionState>) =>
    registry.update(stateAtom, (state) => ({ ...state, ...change(state) }));

  const publish = () => {
    update((state) => ({
      pending: Array.from(waiting).flatMap(([id, { submission, phase, attempted }]) =>
        phase === "sending" || phase === "failed" || attempted || !undoes(submission)
          ? []
          : [
              {
                id,
                kind: submission.kind,
                label: submission.label,
                ...(submission.summary ? { summary: submission.summary } : {}),
                closes: submission.closes,
                ...(phase === "held" ? { held: true as const } : {}),
              },
            ],
      ),
      partialFailures: Array.from(partials.values(), ({ failure }) => failure),
      outgoing: [
        ...state.outgoing.filter(({ id, phase }) => phase === "sent" && !waiting.has(id)),
        ...Array.from(waiting).flatMap(([id, entry]) =>
          entry.submission.message
            ? [
                {
                  ...entry.submission.message,
                  id,
                  phase: entry.phase === "window" ? ("sending" as const) : entry.phase,
                  editable: isEditable(entry),
                  ...(entry.phase === "window" ? { undoable: true as const } : {}),
                  ...(entry.error ? { error: entry.error } : {}),
                },
              ]
            : [],
        ),
      ],
    }));
    if (!holding) return;
    const saved = Array.from(waiting).flatMap(
      ([id, { submission, job: made, attempted, phase, error, uncertain, pressedAt }]) => {
        const unready = made === undefined && holding.keepsRefused ? submission.unready : null;
        const job = made ?? unready?.job;
        return job === undefined ||
          (phase === "failed" && !holding.keepsRefused && submission.kind !== "send")
          ? []
          : [
              {
                id,
                kind: submission.kind,
                label: submission.label,
                closes: submission.closes,
                ...(submission.staysOpen ? { staysOpen: true } : {}),
                ...(submission.message ? { message: submission.message } : {}),
                ...(submission.submitted ? { submitted: submission.submitted } : {}),
                job,
                attempted: unready ? false : attempted,
                ...(submission.kind === "send" ? { pressedAt } : {}),
                ...(phase === "failed" || unready
                  ? { refused: (phase === "failed" && error) || (unready?.reason ?? "") }
                  : {}),
                ...(phase === "failed" && uncertain ? { unconfirmed: true as const } : {}),
              },
            ];
      },
    );
    // One write at a time, so an older list never lands on a newer one.
    stored = stored.catch(() => undefined).then(() => holding.save(saved));
    // A failed write is the sender's to handle; it awaits `stored` itself.
    stored.catch(() => undefined);
  };

  const reopen = (closes: readonly string[], error: string | null, undoTo = closes[0]) =>
    update((state) => {
      const errors = new Map(state.errors);
      for (const id of closes) {
        if (error) errors.set(id, error);
        else errors.delete(id);
      }
      return {
        closed: new Set([...state.closed].filter((id) => !closes.includes(id))),
        submitted: new Map([...state.submitted].filter(([id]) => !closes.includes(id))),
        errors,
        unconfirmed: new Set([...state.unconfirmed].filter((id) => !closes.includes(id))),
        // A failure waits in the list. The user may be reading the next entry by now.
        returned: error === null ? (undoTo ?? null) : state.returned,
      };
    });

  const finish = (id: string, { submission }: Waiting<Job>) => {
    waiting.delete(id);
    const { message } = submission;
    if (message)
      update((state) => ({
        outgoing: [
          ...state.outgoing,
          { ...message, id, phase: "sent" as const, editable: false },
        ].slice(-SENT_KEPT),
      }));
    publish();
    if (submission.staysOpen) return;
    // The list says what is open from here on. A failed delivery can bring a draft back.
    update((state) => ({
      closed: new Set([...state.closed].filter((closed) => !submission.closes.includes(closed))),
    }));
  };

  const sendBy = ({ pressedAt = 0 }: Waiting<Job>) => pressedAt + FORK_INBOX_SEND_LIMIT_MS;
  /** By the clock, since timers stop while a computer sleeps. One set back proves nothing. */
  const isLate = (entry: Waiting<Job>) =>
    entry.submission.kind === "send" &&
    (Date.now() > sendBy(entry) || Date.now() < (entry.pressedAt ?? 0));

  /** Back in the list with the user's words, and kept until the user does something with it. */
  const returnSend = (id: string, entry: Waiting<Job>, job: Job, error: string) => {
    const { closes } = entry.submission;
    entry.phase = "failed";
    entry.error = error;
    holding?.sends.giveBack(job);
    publish();
    reopen(closes, error);
    if (entry.uncertain)
      update((state) => ({ unconfirmed: new Set([...state.unconfirmed, ...closes]) }));
  };

  /** Out of reach, a returning connection resumes it. An attempt that failed also has to try again. */
  const hold = (id: string, entry: Waiting<Job>, failed: boolean) => {
    entry.phase = "held";
    // It comes back when its time is up, not when the connection does.
    if (entry.submission.kind === "send")
      entry.timer = setTimeout(() => void send(id), Math.max(0, sendBy(entry) - Date.now()) + 1);
    publish();
    if (!failed || retry !== null || !holding) return;
    retry = setTimeout(() => {
      retry = null;
      resume();
    }, holding.retryMs ?? 15_000);
  };

  const send = async (id: string) => {
    const entry = waiting.get(id);
    if (!entry || entry.phase === "sending" || entry.leaving) return;
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.timer = null;
    if (entry.preparing) {
      entry.leaving = true;
      await entry.preparing;
      entry.leaving = false;
      // Undone in the meantime.
      if (waiting.get(id) !== entry) return;
    }
    const { submission, job } = entry;
    // What could not be prepared stays where it was typed.
    if (entry.phase === "window" && (job !== undefined || !entry.preparing)) submission.onLeave?.();
    const kept = holding !== undefined && job !== undefined;
    const isSend = kept && submission.kind === "send";
    const returnLate = () =>
      returnSend(id, entry, job!, holding!.sends.explain(job!, submission.label, "late"));
    if (isSend && isLate(entry)) return returnLate();
    if (kept && !holding.reachable(job)) return hold(id, entry, false);
    const repeated = entry.attempted;
    entry.phase = "sending";
    entry.attempted = true;
    publish();
    // The mark that it may have left has to outlive the app before it leaves. Where it cannot be
    // stored, sending now still beats losing it.
    if (kept) await stored.catch(() => undefined);
    if (isSend && isLate(entry)) {
      entry.attempted = repeated;
      return returnLate();
    }
    const outcome = await submission.dispatch(isSend ? sendBy(entry) : undefined);
    if (entry.onDropped) {
      finish(id, entry);
      return entry.onDropped();
    }
    if (outcome.type === "partial") {
      waiting.delete(id);
      const superseded =
        submission.replaceKey !== undefined && latestByReplaceKey.get(submission.replaceKey) !== id;
      if (!superseded) {
        partials.set(id, {
          failure: {
            id,
            summary: outcome.summary,
            succeeded: outcome.succeeded,
            failed: outcome.failed,
            failedCloses: outcome.failedCloses,
            error: outcome.error,
          },
          retry: outcome.retry,
          ...(submission.replaceKey ? { replaceKey: submission.replaceKey } : {}),
          ...(submission.onRecovered ? { onRecovered: submission.onRecovered } : {}),
        });
      }
      publish();
      // Succeeded items stay settled; failed items reopen with their error.
      const succeededCloses = submission.closes.filter(
        (closed) => !outcome.failedCloses.includes(closed),
      );
      if (succeededCloses.length > 0 && !submission.staysOpen) {
        update((state) => ({
          closed: new Set([...state.closed].filter((closed) => !succeededCloses.includes(closed))),
        }));
      }
      reopen(outcome.failedCloses, outcome.error);
      if (!superseded && outcome.succeeded === 0) submission.onFailed?.();
      return;
    }
    entry.uncertain ||= outcome.type === "unknown";
    if (outcome.type === "sent") return finish(id, entry);
    // Sent again, the person could get it twice.
    if (isSend && outcome.type === "unknown")
      return returnSend(
        id,
        entry,
        job,
        holding.sends.explain(job, submission.label, "unconfirmed"),
      );
    if (isSend && outcome.type === "refused" && outcome.error !== null)
      return returnSend(id, entry, job, outcome.error);
    if (outcome.type === "unknown") entry.unclear = (entry.unclear ?? 0) + 1;
    const givesUp = (entry.unclear ?? 0) >= (holding?.unclearAttempts ?? Infinity);
    if (kept && outcome.type !== "refused" && !(givesUp && holding.reachable(job))) {
      if (outcome.type === "unreached") entry.attempted = repeated;
      return hold(id, entry, true);
    }
    if (submission.message) {
      entry.phase = "failed";
      entry.error = outcome.error ?? undefined;
      return publish();
    }
    // An earlier attempt with no reply can be the very thing that closed it.
    if (outcome.error === null || (kept && repeated && !holding.stillOpen(submission.closes)))
      return finish(id, entry);
    waiting.delete(id);
    publish();
    reopen(submission.closes, outcome.error);
  };

  /** Sends what waits for a connection, where there is one again. */
  function resume() {
    for (const [id, { phase }] of waiting) if (phase === "held") void send(id);
  }

  const takeBack = (id: string, entry: Waiting<Job>) => {
    if (entry.timer !== null) clearTimeout(entry.timer);
    waiting.delete(id);
    publish();
    reopen(entry.submission.closes, null, entry.submission.undoTo);
    entry.submission.onUndo?.();
  };
  const canTakeBack = ({ phase, attempted, submission }: Waiting<Job>) =>
    phase !== "sending" && phase !== "failed" && !attempted && undoes(submission);

  return {
    stateAtom,
    submit(submission: ForkInboxSubmission<Job>) {
      const id = `${stamp}-${++nextId}`;
      if (submission.replaceKey) {
        latestByReplaceKey.set(submission.replaceKey, id);
        for (const [oldPartialId, record] of partials) {
          if (record.replaceKey === submission.replaceKey) partials.delete(oldPartialId);
        }
      }
      // Whatever the user does with it now, a send of it that came back is over.
      for (const [old, entry] of waiting)
        if (
          entry.phase === "failed" &&
          entry.submission.kind === "send" &&
          entry.submission.closes.some((closed) => submission.closes.includes(closed))
        )
          waiting.delete(old);
      update((state) => {
        const errors = new Map(state.errors);
        for (const closed of submission.closes) errors.delete(closed);
        return {
          closed: new Set([...state.closed, ...submission.closes]),
          submitted: withSubmitted(state.submitted, [submission]),
          errors,
          unconfirmed: new Set(
            [...state.unconfirmed].filter((closed) => !submission.closes.includes(closed)),
          ),
          returned: null,
        };
      });
      const { job } = submission;
      const later = job instanceof Promise;
      const entry: Waiting<Job> = {
        submission,
        job: later ? undefined : job,
        preparing: later
          ? job.then(
              (made) => {
                if (made === null) return;
                entry.job = made;
                if (waiting.get(id) === entry) publish();
              },
              () => undefined,
            )
          : null,
        timer: undoes(submission) ? setTimeout(() => void send(id), windowMs) : null,
        phase: "window",
        attempted: false,
        pressedAt: Date.now(),
      };
      waiting.set(id, entry);
      publish();
      if (!undoes(submission)) void send(id);
    },
    /** Sends words again that did not go out. It is the same command, so they arrive once. */
    retry(id: string) {
      const entry = waiting.get(id);
      if (entry?.phase !== "failed") return;
      entry.error = undefined;
      entry.unclear = 0;
      entry.phase = "held";
      void send(id);
    },
    /** Drops words that did not go out, or are not out yet, and hands them back to be edited. */
    recall(id: string): string | null {
      const entry = waiting.get(id);
      if (!entry?.submission.message || !isEditable(entry)) return null;
      waiting.delete(id);
      publish();
      return entry.submission.message.text;
    },
    undoLatest() {
      const latest = [...waiting].findLast(([, entry]) => canTakeBack(entry));
      if (!latest) return false;
      takeBack(...latest);
      return true;
    },
    /** Takes back a specific unexpired pending submission by id so earlier Undos are never shadowed. */
    undoById(id: string) {
      const entry = waiting.get(id);
      if (!entry || !canTakeBack(entry)) return false;
      takeBack(id, entry);
      return true;
    },
    /** Retries ONLY the failed subset of a partial batch failure without replaying successes. */
    async retryPartial(id: string) {
      const record = partials.get(id);
      if (!record) return false;
      partials.delete(id);
      update((state) => {
        const errors = new Map(state.errors);
        for (const closed of record.failure.failedCloses) errors.delete(closed);
        return {
          closed: new Set([...state.closed, ...record.failure.failedCloses]),
          errors,
        };
      });
      publish();
      const outcome = await record.retry();
      if (outcome.type === "sent") {
        update((state) => ({
          closed: new Set(
            [...state.closed].filter((closed) => !record.failure.failedCloses.includes(closed)),
          ),
        }));
        record.onRecovered?.();
        return true;
      }
      if (outcome.type === "partial") {
        const superseded =
          record.replaceKey !== undefined && latestByReplaceKey.get(record.replaceKey) !== id;
        if (!superseded) {
          partials.set(id, {
            failure: {
              id,
              summary: outcome.summary,
              succeeded: outcome.succeeded,
              failed: outcome.failed,
              failedCloses: outcome.failedCloses,
              error: outcome.error,
            },
            retry: outcome.retry,
            ...(record.replaceKey ? { replaceKey: record.replaceKey } : {}),
            ...(record.onRecovered ? { onRecovered: record.onRecovered } : {}),
          });
        }
        publish();
        const recovered = record.failure.failedCloses.filter(
          (closed) => !outcome.failedCloses.includes(closed),
        );
        if (recovered.length > 0) {
          update((state) => ({
            closed: new Set([...state.closed].filter((closed) => !recovered.includes(closed))),
          }));
        }
        reopen(outcome.failedCloses, outcome.error);
        return false;
      }
      reopen(record.failure.failedCloses, outcome.error);
      return false;
    },
    dismissPartial(id: string) {
      if (!partials.delete(id)) return false;
      publish();
      return true;
    },
    /** Takes back what closed exactly these versions, unless it may have left already. */
    undo(...closed: readonly string[]) {
      const found = [...waiting].findLast(
        ([, entry]) =>
          canTakeBack(entry) &&
          entry.submission.closes.length === closed.length &&
          entry.submission.closes.every((id) => closed.includes(id)),
      );
      if (!found) return false;
      takeBack(...found);
      return true;
    },
    /**
     * Stops repeating what closed exactly these versions and may have left already. Resolves once no
     * attempt is on its way, so what takes it back on the server comes after it.
     */
    async drop(...closed: readonly string[]) {
      const found = [...waiting].filter(
        ([, { phase, submission }]) =>
          phase !== "failed" &&
          submission.closes.length === closed.length &&
          submission.closes.every((id) => closed.includes(id)),
      );
      for (const [id, entry] of found)
        if (entry.phase !== "sending") finish(id, entry);
        else await new Promise<void>((resolve) => (entry.onDropped = resolve));
    },
    /**
     * Sends what waits out its undo window. With `ending`, the app may be gone before a reply, which
     * would leave a message to a person unconfirmed, so that one waits for the next start instead.
     * Batch submissions keep their 6s Undo window across route navigation (`!ending`) and safely
     * cancel unsent unpersisted work on restart/unload (`ending`).
     */
    flush(ending = false) {
      for (const [id, entry] of waiting) {
        const { phase, submission, job } = entry;
        if (phase !== "window") continue;
        if (submission.batch) {
          if (ending && job === undefined) takeBack(id, entry);
          continue;
        }
        if (!(ending && submission.kind === "send")) void send(id);
      }
    },
    resume,
    /** Takes in what an earlier run of the app left behind, and sends what it can. */
    restore(saved: readonly ForkInboxSavedSubmission<Job>[]) {
      if (!holding || saved.length === 0) return;
      const made = [...waiting];
      waiting.clear();
      for (const saving of saved) {
        const { id, job, attempted, refused, pressedAt, unconfirmed, ...submission } = saving;
        waiting.set(id, {
          submission: {
            ...submission,
            job,
            dispatch: (sendBy) => holding.replay(job, submission, sendBy),
          },
          job,
          preparing: null,
          timer: null,
          phase: refused === undefined ? "held" : "failed",
          attempted,
          pressedAt,
          ...(refused ? { error: refused } : {}),
          ...(unconfirmed ? { uncertain: true } : {}),
        });
      }
      for (const [id, entry] of made) waiting.set(id, entry);
      update((state) => ({
        closed: new Set([...state.closed, ...saved.flatMap(({ closes }) => closes)]),
        submitted: withSubmitted(state.submitted, saved),
      }));
      publish();
      for (const [id, entry] of waiting) {
        const { submission, job, phase, attempted } = entry;
        if (submission.kind !== "send" || job === undefined || made.some(([old]) => old === id))
          continue;
        if (phase === "failed") returnSend(id, entry, job, entry.error ?? "");
        else if (attempted) {
          // The app closed on it before the reply came.
          entry.uncertain = true;
          returnSend(id, entry, job, holding.sends.explain(job, submission.label, "unconfirmed"));
        }
      }
      resume();
    },
  };
}

export type ForkInboxSession<Job = never> = ReturnType<typeof createForkInboxSession<Job>>;
