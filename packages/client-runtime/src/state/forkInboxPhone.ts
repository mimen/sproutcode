// oxlint-disable effecttsgo/global-date -- Snooze times and counts follow the device's own clock.

import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { scopedThreadKey, scopeThreadRef } from "../environment/scoped.ts";
import { commaDraftEdits, formatEmailAddressList } from "./forkBots.ts";
import type { createForkDraftEdits } from "./forkDraftEdits.ts";
import type { ForkInboxTalkItem } from "./forkInboxExchange.ts";
import { countInboxByThread } from "./forkBotsSection.ts";
import { forkInboxBriefingId } from "./forkInboxBriefings.ts";
import {
  createForkInboxActions,
  type ForkInboxActions,
  type ForkInboxClient,
  type ForkInboxJob,
  forkInboxJobMachines,
  forkInboxSends,
  type ForkInboxNotice,
  type ForkInboxPreparedAnswer,
  type ForkInboxPreparedReply,
  type ForkInboxReplyBox,
  replayForkInboxJob,
} from "./forkInboxActions.ts";
import {
  forkInboxEntryOfVersion,
  forkInboxHeld,
  type ForkInboxLess,
  type ForkInboxListAtoms,
  forkInboxStandingLess,
  forkInboxUpdateId,
  type ForkInboxView,
  viewForkInbox,
} from "./forkInboxAtoms.ts";
import {
  canDismissForkInboxEntry,
  canSnoozeForkInboxEntry,
  canSnoozeForkInboxForever,
  canStartForkInboxThread,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxGrouping,
  type ForkInboxLine,
  forkInboxLines,
  type ForkInboxReach,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
  groupForkInbox,
} from "./forkInboxList.ts";
import {
  createForkInboxSession,
  type ForkInboxSavedSubmission,
  type ForkInboxSessionState,
} from "./forkInboxSession.ts";
import type { ForkInboxDraftItem } from "./forkInboxText.ts";
import { forkInboxUpdateTalkId } from "./forkInboxUpdates.ts";
import {
  forkThreadAnswers,
  forkThreadQuestionItem,
  forkThreadRequestEntry,
} from "./forkThreadAnswers.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import type { EnvironmentConnectionSummary } from "./presentation.ts";
import {
  resolveThreadListSnoozeMenuSelection,
  resolveThreadListSnoozePresets,
} from "./threadList.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";
import { snoozeWakeLabel } from "./threadSettled.ts";

/** Fork: what the Inbox of both phone apps does the same, whatever draws it. */

type ForkDraftEditStore = ReturnType<typeof createForkDraftEdits>;

/** How long a send waits for the reply box to be saved. It takes milliseconds. */
const SAVE_DRAFTS_LIMIT_MS = 500;

/** Resolves once `work` ended, well or not, or after `limitMs`. */
const settledWithin = (work: Promise<unknown>, limitMs: number) =>
  new Promise<void>((resolve) => {
    // oxlint-disable-next-line effecttsgo/global-timers -- a limit on a device write, outside Effect
    const timer = setTimeout(resolve, limitMs);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    work.then(done, done);
  });

/**
 * The Inbox of an app the system can close at any time. What the user answered is written to the
 * device first, so an answer outlives the app and a lost connection, and leaves once.
 */
export function createForkInboxPhone(input: {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly list: ForkInboxListAtoms;
  readonly machinesAtom: Atom.Atom<readonly EnvironmentConnectionSummary[]>;
  /** The app's own commands, which check what this connection may do. */
  readonly commands: Omit<ForkInboxClient, "refresh" | "readItem" | "notify" | "holds">;
  readonly read: () => Promise<string | null | undefined>;
  readonly write: (saved: string) => Promise<void>;
  /** Writes what the reply boxes hold now, which an app otherwise does a moment after each change. */
  readonly saveDrafts?: () => Promise<void>;
  /** What the user changed in message drafts. Without it a draft's card keeps that by itself. */
  readonly draftEdits?: ForkDraftEditStore;
}) {
  const { registry, list, machinesAtom, draftEdits } = input;
  /** The last thing the Inbox has to say that is not about an undo, until it was shown. */
  const noticeAtom = Atom.make<ForkInboxNotice | null>(null).pipe(Atom.keepAlive);
  const client: ForkInboxClient = {
    ...input.commands,
    // The app can change its language while it runs.
    get messages() {
      return input.commands.messages;
    },
    refresh: (environmentId) => list.refresh(registry, environmentId),
    readItem: (entry) => list.readItem(registry, entry),
    readDraftEdit: (environmentId, item) =>
      draftEdits
        ? draftEdits.readForInbox(environmentId, item)
        : registry.get(commaDraftEdits(environmentId, item)),
    onSent: (job, closes) => {
      draftEdits?.settle(job);
      input.commands.onSent?.(job, closes);
    },
    notify: (notice) => registry.set(noticeAtom, notice),
    holds: true,
  };
  const session = createForkInboxSession<ForkInboxJob>({
    registry,
    holding: {
      keepsRefused: true,
      save: async (submissions) => {
        await input.write(JSON.stringify(submissions));
        // Nothing is sent before this is done. An app closed right after sending would otherwise
        // start with the sent words in the box again. Second, so no words are ever in neither file.
        // Words still in the box are worth less than words that never go out.
        if (input.saveDrafts) await settledWithin(input.saveDrafts(), SAVE_DRAFTS_LIMIT_MS);
      },
      reachable: (job) => {
        const machines = registry.get(machinesAtom);
        return forkInboxJobMachines(job).every((id) =>
          machines.some(
            ({ environmentId, connectionState }) =>
              environmentId === id && connectionState === "connected",
          ),
        );
      },
      replay: (job, submission, sendBy) => replayForkInboxJob(client, job, submission, sendBy),
      sends: forkInboxSends(client, (job) => {
        if (draftEdits) return draftEdits.giveBack(job);
        if (job.type !== "draft" || job.action.type !== "send" || !job.written) return;
        const { action, expected, written } = job;
        const edits = commaDraftEdits(job.environmentId, {
          ...expected,
          ...written,
          subject: written.subject,
          threadId: job.threadId,
          id: job.turnItemId,
        });
        // The edit is dropped when nothing shows it, and the user may not look for hours.
        registry.mount(edits);
        if (registry.get(edits) !== null) return;
        registry.set(edits, {
          version: expected.draftUpdatedAt,
          text: action.text,
          subject: action.subject ?? written.subject ?? "",
          originalSubject: written.subject,
          ...(action.to === undefined ? {} : { toText: formatEmailAddressList(action.to) }),
          ...(action.cc === undefined ? {} : { ccText: formatEmailAddressList(action.cc) }),
          originalTo: written.to,
          originalCc: written.cc,
          originalText: written.text,
        });
      }),
      stillOpen: (closes) => {
        const { entries, updates, briefings } = registry.get(list.inboxAtom);
        return (
          updates.some((update) => closes.includes(forkInboxUpdateId(update))) ||
          entries.some((entry) => closes.includes(forkInboxVersionId(entry))) ||
          briefings.some((briefing) => closes.includes(forkInboxBriefingId(briefing)))
        );
      },
    },
  });
  // oxlint-disable-next-line effecttsgo/global-date -- phone badge clock tracks snooze wakeups outside Effect
  const nowAtom = Atom.make(Date.now()).pipe(Atom.keepAlive);
  const openAtom = Atom.make((get) => {
    const state = get(session.stateAtom);
    return viewForkInbox(get(list.inboxAtom), state.closed, get(nowAtom), forkInboxHeld(state))
      .open;
  });
  const connectedAtom = Atom.make((get) =>
    get(machinesAtom)
      .flatMap(({ environmentId, connectionState }) =>
        connectionState === "connected" ? [environmentId] : [],
      )
      .join(),
  );
  const actions = createForkInboxActions(client, session);
  /** Versions answered in their thread, where an undo brings them back in place. */
  const inThread = new Set<string>();
  const listedInThread = (ref: ScopedThreadRef, requestId: RuntimeRequestId) => {
    const id = forkInboxEntryId({ ...ref, key: requestId });
    return registry.get(list.inboxAtom).entries.find((entry) => forkInboxEntryId(entry) === id);
  };
  const entryInThread = (
    ref: ScopedThreadRef,
    request: ThreadPendingUserInput,
    item?: ForkInboxTalkItem,
  ) => {
    const draft = item?.type === "comma_draft" ? item : undefined;
    const listed = listedInThread(ref, request.requestId);
    const entry = forkThreadRequestEntry(ref, request, draft, listed);
    inThread.add(forkInboxVersionId(entry));
    return entry;
  };
  return {
    session,
    actions,
    /** What was done here with a thread's questions, for the state its screen drew. */
    answersInThread: (
      state: ForkInboxSessionState,
      ref: ScopedThreadRef,
      draftOf?: (requestId: RuntimeRequestId) => ForkInboxDraftItem | undefined,
    ) => forkThreadAnswers(state, ref, (requestId) => listedInThread(ref, requestId), draftOf),
    /** Answers a question where it was asked. It leaves as an answer on its Inbox page does. */
    answerInThread: (
      ref: ScopedThreadRef,
      request: ThreadPendingUserInput,
      prepared: ForkInboxPreparedAnswer,
      isDone = false,
    ) =>
      actions.answer(
        entryInThread(ref, request),
        request.requestId,
        prepared,
        prepared.answers,
        isDone,
      ),
    dismissInThread: (
      ref: ScopedThreadRef,
      request: ThreadPendingUserInput,
      item: ForkInboxTalkItem = forkThreadQuestionItem(ref, request),
    ) => actions.dismiss(entryInThread(ref, request, item), item),
    /** Sends a message from its thread, as its Inbox page does. */
    sendDraftInThread: (
      ref: ScopedThreadRef,
      request: ThreadPendingUserInput,
      item: ForkInboxDraftItem,
      action: ForkCommaDraftAction,
    ) => actions.sendDraft(entryInThread(ref, request, item), item, action),
    /** Sends the user's words about it to its agent, which leaves it open. */
    sayInThread: (
      ref: ScopedThreadRef,
      request: ThreadPendingUserInput,
      item: ForkInboxTalkItem,
      prepared: ForkInboxPreparedReply,
      box?: ForkInboxReplyBox,
      /** The answer that was pressed on an invite. */
      pick?: string,
    ) =>
      actions.say(
        entryInThread(ref, request, item),
        item,
        prepared.text,
        prepared,
        undefined,
        box,
        pick,
      ),
    noticeAtom,
    countAtom: Atom.map(openAtom, (open) => open.length),
    /** What is open now, by bot thread, under the same count as the Inbox. */
    threadCountsAtom: Atom.make((get) => {
      const counts = countInboxByThread(
        get(openAtom).map(({ environmentId, threadId }) => ({ environmentId, threadId })),
        get(nowAtom),
      );
      return (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
        counts.get(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)))?.count ?? 0;
    }),
    /**
     * Sends what is waiting when the app goes to the background, where its timers stop, and when a
     * machine comes back.
     */
    install(onAppState: (listener: (state: string) => void) => () => void): () => void {
      void input
        .read()
        .then((text) => {
          // This app wrote it. One it cannot read is worth less than starting up.
          const saved: unknown = text ? JSON.parse(text) : [];
          if (Array.isArray(saved))
            session.restore(saved as readonly ForkInboxSavedSubmission<ForkInboxJob>[]);
        })
        .catch(() => undefined);
      let wakeTimer: ReturnType<typeof setTimeout> | null = null;
      const scheduleWake = () => {
        if (wakeTimer !== null) {
          clearTimeout(wakeTimer);
          wakeTimer = null;
        }
        // oxlint-disable-next-line effecttsgo/global-date -- schedule next snooze wakeup on wall clock
        const now = Date.now();
        let nextMs = Number.POSITIVE_INFINITY;
        for (const entry of registry.get(list.inboxAtom).entries) {
          if (!entry.snoozedUntil) continue;
          const at = Date.parse(entry.snoozedUntil);
          if (Number.isFinite(at) && at > now && at < nextMs) nextMs = at;
        }
        if (!Number.isFinite(nextMs)) return;
        const delay = Math.max(100, Math.min(nextMs - now + 50, 15 * 60_000));
        // oxlint-disable-next-line effecttsgo/global-timers -- phone badge wakeup timer outside Effect
        wakeTimer = setTimeout(() => {
          wakeTimer = null;
          // oxlint-disable-next-line effecttsgo/global-date -- advance badge clock on snooze wakeup
          registry.set(nowAtom, Date.now());
          scheduleWake();
        }, delay);
      };
      const tickNow = () => {
        // oxlint-disable-next-line effecttsgo/global-date -- refresh badge clock on foreground/reconnect
        registry.set(nowAtom, Date.now());
        scheduleWake();
      };
      scheduleWake();
      const stops = [
        onAppState((state) => {
          if (state === "background") session.flush();
          else if (state === "active") {
            tickNow();
            session.resume();
          }
        }),
        registry.subscribe(connectedAtom, () => {
          tickNow();
          session.resume();
        }),
        registry.subscribe(list.inboxAtom, scheduleWake),
      ];
      return () => {
        if (wakeTimer !== null) clearTimeout(wakeTimer);
        for (const stop of stops) stop();
      };
    },
    /**
     * Takes back the last answer. Returns what it brings back, for its page to open again, or null
     * for a question answered in its thread.
     */
    undo(): string | null {
      if (!session.undoLatest()) return null;
      const { returned } = registry.get(session.stateAtom);
      if (returned !== null && inThread.delete(returned)) return null;
      const { entries, updates, briefings } = registry.get(list.inboxAtom);
      const update = updates.find((one) => forkInboxUpdateId(one) === returned);
      if (update) return forkInboxUpdateTalkId(update);
      if (briefings.some((briefing) => forkInboxBriefingId(briefing) === returned)) return returned;
      const entry = forkInboxEntryOfVersion(entries, returned);
      return entry ? forkInboxEntryId(entry) : null;
    },
  };
}

type Machine = ForkInboxReach["unreached"][number];

/** Every machine that did not answer, in one row: a few of them must not push the items away. */
export interface ForkInboxUnreached {
  readonly names: string;
  readonly environmentIds: readonly Machine["environmentId"][];
  /** Only for a single machine; several would each need their own. */
  readonly reachedAt?: number | undefined;
}

/** A row of the phone's list: what is open, between what could not be read and what is put off. */
export type ForkInboxPhoneLine =
  | ForkInboxLine<ForkInboxEntry>
  | { readonly type: "machine"; readonly id: string; readonly machine: ForkInboxUnreached }
  | {
      readonly type: "update";
      readonly id: string;
      readonly update: ForkInboxUpdateEntry;
      readonly last: boolean;
      /** Set once this is the update marked less. */
      readonly less?: ForkInboxLess;
    }
  | { readonly type: "updates"; readonly id: string; readonly count: number }
  | { readonly type: "more"; readonly id: string; readonly count: number }
  | {
      readonly type: "aside";
      readonly id: "bots" | "snoozed" | "waiting" | "deprioritized";
      readonly count: number;
      readonly open: boolean;
      readonly first: boolean;
    };

export function forkInboxUnreachedLine(
  machines: readonly Machine[],
): readonly Extract<ForkInboxPhoneLine, { readonly type: "machine" }>[] {
  const [only] = machines;
  if (!only) return [];
  return [
    {
      type: "machine",
      id: "machine",
      machine: {
        names: [...new Set(machines.map(({ label }) => label))].join(", "),
        environmentIds: machines.map(({ environmentId }) => environmentId),
        reachedAt: machines.length === 1 ? only.reachedAt : undefined,
      },
    },
  ];
}

export function forkInboxPhoneLines(
  inbox: ForkInboxView,
  options: {
    /** What is left of the open entries after the search and the Quick filter. */
    readonly visible: readonly ForkInboxEntry[];
    readonly grouping: ForkInboxGrouping;
    readonly searching: boolean;
    readonly quickOnly: boolean;
    readonly unfolded: ReadonlySet<string>;
    readonly openAsides: ReadonlySet<string>;
    readonly less: ForkInboxLess | null;
  },
): readonly ForkInboxPhoneLine[] {
  const { nowMs } = inbox;
  const plain = !options.searching && !options.quickOnly;
  const less = forkInboxStandingLess(inbox.updates, options.less);
  const [first, ...rest] = plain ? [...(less ? [less.update] : []), ...inbox.updates] : [];
  const deprioritizedEntries = [
    ...inbox.deprioritized.open,
    ...inbox.deprioritized.bots,
    ...inbox.deprioritized.waiting,
  ];
  const deprioritizedCount = deprioritizedEntries.length + inbox.deprioritized.updates.length;
  const asides = (["bots", "snoozed", "waiting", "deprioritized"] as const).filter(
    (id) => plain && (id === "deprioritized" ? deprioritizedCount > 0 : inbox[id].length > 0),
  );
  return [
    ...forkInboxUnreachedLine(inbox.reach.unreached),
    ...(first
      ? [
          {
            type: "update" as const,
            id: forkInboxUpdateId(first),
            update: first,
            last: rest.length === 0,
            ...(less ? { less } : {}),
          },
        ]
      : []),
    ...(rest.length ? [{ type: "updates" as const, id: "updates", count: rest.length }] : []),
    ...forkInboxLines(groupForkInbox(options.visible, options.grouping, nowMs), {
      nowMs,
      unfolded: options.unfolded,
      fold: !options.searching,
    }),
    ...(inbox.more > 0 ? [{ type: "more" as const, id: "more", count: inbox.more }] : []),
    ...asides.flatMap((id, index): ForkInboxPhoneLine[] => {
      const open = options.openAsides.has(id);
      if (id === "deprioritized") {
        return [
          { type: "aside", id, count: deprioritizedCount, open, first: index === 0 },
          ...(open
            ? [
                ...deprioritizedEntries.map((entry) => ({
                  type: "entry" as const,
                  id: forkInboxEntryId(entry),
                  entry,
                })),
                ...inbox.deprioritized.updates.map((update, updateIndex, list) => ({
                  type: "update" as const,
                  id: forkInboxUpdateId(update),
                  update,
                  last: updateIndex === list.length - 1,
                })),
              ]
            : []),
        ];
      }
      return [
        { type: "aside", id, count: inbox[id].length, open, first: index === 0 },
        ...(open
          ? inbox[id].map((entry) => ({
              type: "entry" as const,
              id: forkInboxEntryId(entry),
              entry,
            }))
          : []),
      ];
    }),
  ];
}

export interface ForkInboxMenuItem {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  /** An SF Symbol. */
  readonly icon?: string;
  readonly disabled?: boolean;
  readonly items?: readonly ForkInboxMenuItem[];
}

/**
 * What can be done with an entry besides answering it, the same from its row, a swipe and its page.
 * `run` takes the id of a chosen action.
 */
export function forkInboxEntryMenu(input: {
  readonly entry: ForkInboxEntry;
  readonly bot: string;
  readonly nowMs: number;
  readonly canOperate: boolean;
  readonly presets: readonly SnoozePresetSetting[] | undefined;
  readonly actions: ForkInboxActions;
  readonly m: M;
  readonly onShowInChat: (entry: ForkInboxEntry) => void;
  readonly onCustomSnooze: (entry: ForkInboxEntry) => void;
  /** Starts picking several with this one, where the list is in front. */
  readonly onSelect?: (() => void) | undefined;
  /** It left the list by the user's hand. */
  readonly onClosed: (entry: ForkInboxEntry) => void;
  readonly alert: (title: string, message: string) => void;
}) {
  const { entry, nowMs, canOperate, actions, m } = input;
  const disabled = !canOperate;
  const now = new Date(nowMs).toISOString();
  const canSnooze = canSnoozeForkInboxEntry(entry, nowMs) && !entry.snoozedUntil;
  const presets = canSnooze
    ? resolveThreadListSnoozePresets(
        { secondary: "snooze", now, presets: input.presets },
        m,
      ).filter(({ id }) => canSnoozeForkInboxForever(entry) || id !== "indefinite")
    : [];
  const snooze: readonly ForkInboxMenuItem[] = presets.map((preset) => ({
    id: `snooze:${preset.id}`,
    title: preset.label,
    subtitle: preset.whenLabel,
    disabled,
  }));
  return {
    snooze,
    /** Set apart from the presets, after them. */
    customSnooze: canSnooze
      ? {
          id: "snooze:custom",
          title: m(msg({ context: "custom snooze time" })`Custom…`),
          disabled,
        }
      : null,
    /** Set apart from the rest, at the end. */
    dismiss: canDismissForkInboxEntry(entry)
      ? { id: "dismiss", title: m(msg("Dismiss")), icon: "xmark", disabled }
      : null,
    items: [
      ...(input.onSelect
        ? [
            {
              id: "select",
              title: m(msg({ context: "verb, pick several" })`Select`),
              icon: "checkmark.circle",
            },
          ]
        : []),
      ...(entry.snoozedUntil
        ? [
            {
              id: "wake",
              title: m(msg({ context: "verb, end a snooze now" })`Wake`),
              subtitle: snoozeWakeLabel(entry.snoozedUntil, { now }, m),
              icon: "clock",
              disabled,
            },
          ]
        : []),
      ...(canSnooze
        ? [
            {
              id: "snooze",
              title: m(msg({ context: "verb, snooze the thread" })`Snooze`),
              icon: "clock",
              disabled,
              items: snooze,
            },
          ]
        : []),
      ...(entry.startedThreadId
        ? [
            {
              id: "take-back",
              title: m(msg("Take back")),
              icon: "arrow.uturn.backward",
              disabled,
            },
          ]
        : []),
      ...(canStartForkInboxThread(entry)
        ? [{ id: "start-thread", title: m(msg("Start thread")), icon: "plus.bubble", disabled }]
        : []),
      { id: "show-in-chat", title: m(msg("Show in chat")), icon: "arrow.up.right" },
    ] satisfies readonly ForkInboxMenuItem[],
    canOperate,
    run(id: string): void {
      if (id === "select") return input.onSelect?.();
      if (id === "show-in-chat") return input.onShowInChat(entry);
      if (!canOperate) return;
      if (id === "wake") return void actions.wake(entry);
      if (id === "take-back") return void actions.takeBack(entry);
      if (id === "dismiss") {
        void actions.dismissEntry(entry).then((dismissed) => {
          if (dismissed) input.onClosed(entry);
        });
        return;
      }
      if (id === "start-thread") {
        void actions.startThreadForEntry(entry, input.bot).then((started) => {
          // A secret stays in the list: only its own card can collect it.
          if (started && entry.type !== "secret") input.onClosed(entry);
        });
        return;
      }
      if (id === "snooze:custom") return input.onCustomSnooze(entry);
      const selection = resolveThreadListSnoozeMenuSelection({
        event: id,
        displayedPresets: presets,
        now: new Date(),
        presets: input.presets,
        resolve: m,
      });
      if (selection._tag === "selected") {
        void actions.snoozeEntry(entry, selection.preset.snoozedUntil).then((ok) => {
          if (ok) input.onClosed(entry);
        });
      } else if (selection._tag === "expired")
        input.alert(
          m(msg("Could not snooze it")),
          m(msg("That snooze time has passed. Choose another time.")),
        );
    },
  };
}
export type ForkInboxEntryMenu = ReturnType<typeof forkInboxEntryMenu>;

/** T3's own color for each kind of request, light and dark. */
export const FORK_INBOX_KIND_COLORS: Readonly<Record<string, readonly [string, string]>> = {
  decision: ["#4f39f6", "#a3b3ff"],
  message: ["#1b4ed8", "#4b7cf3"],
  date: ["#00a6f4", "#00a6f4"],
  code: ["#009966", "#00d492"],
  command: ["#71717b", "#818181"],
  access: ["#fe9a00", "#fe9a00"],
  review: ["#e12afb", "#ed6aff"],
  task: ["#ec003f", "#ff637e"],
  money: ["#009689", "#00d5be"],
};
