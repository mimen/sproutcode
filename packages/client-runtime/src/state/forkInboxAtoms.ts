// oxlint-disable effecttsgo/global-timers -- The watch belongs to a screen, outside an Effect runtime.

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { forkInboxThreadSource, isForkInboxThreadSource } from "@t3tools/contracts/forkInboxList";
import type { ForkTodayRow } from "@t3tools/contracts/forkToday";
import type { ForkUpdateVerdict } from "@t3tools/contracts/forkUpdates";
import type { ForkBot } from "@t3tools/contracts/forkBots";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { type ForkInboxBriefingEntry, forkInboxBriefingId } from "./forkInboxBriefings.ts";
import { type createForkInboxAtoms, forkBackgroundActions } from "./forkBots.ts";
import { deprioritizedThreadKeys } from "./forkBotsSection.ts";
import {
  type ForkInboxEntry,
  type ForkInboxHeld,
  type ForkInboxHistoryEntry,
  forkInboxReach,
  type ForkInboxUpdateEntry,
  forkInboxTalkId,
  forkInboxVersionId,
  splitForkInbox,
} from "./forkInboxList.ts";
import { isForkUpdateWithBot } from "./forkInboxUpdates.ts";
import type { ForkInboxSessionState } from "./forkInboxSession.ts";
import { threadPullRequestsOf } from "../threadPullRequests.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import type { EnvironmentConnectionSummary } from "./presentation.ts";
import { effectiveSnoozed } from "./threadSettled.ts";

/** The id settles updates one report sent together, so a cleared one can keep its place. */
const newestUpdateFirst = (left: ForkInboxUpdateEntry, right: ForkInboxUpdateEntry) =>
  right.at.localeCompare(left.at) || left.id.localeCompare(right.id);

/** What a read needs of an entry. An update takes this shape through `forkInboxUpdateItem`. */
type ForkInboxReadable = Pick<
  ForkInboxEntry,
  "environmentId" | "threadId" | "key" | "type" | "talk"
>;

type Queries = Pick<
  ReturnType<typeof createForkInboxAtoms>,
  "inboxList" | "inboxItem" | "inboxHistory" | "inboxBriefings"
>;

/** Items by their thread and their id. */
type Named = readonly (readonly [ThreadId, string])[];
const namedIn = ({ threadId, requests }: ForkInboxBriefingEntry): Named =>
  (requests ?? []).map((id) => [threadId, id]);

const WORK_POLL_MS = 4_000;
/** As long as a page takes to turn, and then some. */
const WARM_MS = 5_000;

const byNewest = (left: { readonly at: string }, right: { readonly at: string }) =>
  right.at.localeCompare(left.at);

/** What the app already knows of the checks of a request's pull request, from its thread's links. */
function checksOf({ pullRequest }: ForkInboxEntry, shell: EnvironmentThreadShell | undefined) {
  if (!pullRequest || !shell) return undefined;
  const host = (pullRequest.host ?? "github.com").toLowerCase();
  const repository = pullRequest.repository.toLowerCase();
  const { snapshot } =
    threadPullRequestsOf(shell).find(
      (link) =>
        link.number === pullRequest.number &&
        link.repository.toLowerCase() === repository &&
        link.host.toLowerCase() === host,
    ) ?? {};
  return snapshot?.state === "open" ? (snapshot.checksState ?? undefined) : undefined;
}

/** The Inbox of every machine as one list, from one bounded read of each. */
export function createForkInboxListAtoms(input: {
  readonly queries: Queries;
  readonly machinesAtom: Atom.Atom<readonly EnvironmentConnectionSummary[]>;
  readonly shellsAtom: Atom.Atom<readonly EnvironmentThreadShell[]>;
}) {
  const { queries } = input;
  const listAtom = (environmentId: EnvironmentId) =>
    queries.inboxList({ environmentId, input: {} });
  const itemAtom = (entry: Pick<ForkInboxReadable, "environmentId" | "threadId" | "key">) =>
    queries.inboxItem({
      environmentId: entry.environmentId,
      input: { threadId: entry.threadId, key: entry.key },
    });

  const inboxAtom = Atom.make((get) => {
    const entries: ForkInboxEntry[] = [];
    const updates: ForkInboxUpdateEntry[] = [];
    const verdicts: ForkUpdateVerdict[] = [];
    const briefings: ForkInboxBriefingEntry[] = [];
    const issues: (ForkTodayRow & { readonly environmentId: EnvironmentId })[] = [];
    let more = 0;
    const machines = get(input.machinesAtom).flatMap((machine) => {
      if (!machine.isEnabled) return [];
      const { environmentId } = machine;
      const result = get(listAtom(environmentId));
      const value = AsyncResult.getOrElse(result, () => null);
      if (value?.today && machine.connectionState === "connected" && result._tag === "Success")
        issues.push({ ...value.today, environmentId });
      const rates = value?.rates ? { rates: true as const } : {};
      for (const row of value?.rows ?? []) entries.push({ ...row, environmentId, ...rates });
      for (const update of value?.updates ?? []) updates.push({ ...update, environmentId });
      verdicts.push(...(value?.verdicts ?? []));
      for (const row of value?.briefings ?? []) briefings.push({ ...row, environmentId });
      more += value?.more ?? 0;
      const answered =
        result._tag === "Failure" ? Option.getOrUndefined(result.previousSuccess) : result;
      // A server too old to have the list fails the read, and so counts as not reached.
      const failed =
        result._tag === "Failure" ||
        !(machine.connectionState === "connected" || machine.connectionState === "connecting");
      return [
        {
          environmentId,
          label: machine.environmentLabel,
          reachedAt: answered?._tag === "Success" ? answered.timestamp : undefined,
          answer: failed
            ? ("failed" as const)
            : value !== null && machine.connectionState === "connected"
              ? ("answered" as const)
              : ("pending" as const),
        },
      ];
    });
    const putOff: EnvironmentThreadShell[] = [];
    const shells = get(input.shellsAtom);
    const deprioritized = deprioritizedThreadKeys(shells);
    if (entries.some(({ pullRequest }) => pullRequest)) {
      const byKey = new Map(shells.map((shell) => [`${shell.environmentId}\n${shell.id}`, shell]));
      for (const [index, entry] of entries.entries()) {
        const checks = checksOf(entry, byKey.get(`${entry.environmentId}\n${entry.threadId}`));
        if (checks) entries[index] = { ...entry, checks };
      }
    }
    // Work a bot's provider can only finish with the user lives in the thread, not in the index.
    for (const thread of shells) {
      if (!thread.botId) {
        if (thread.snoozedUntil != null) putOff.push(thread);
        continue;
      }
      for (const action of forkBackgroundActions(thread))
        entries.push({
          environmentId: action.environmentId,
          threadId: action.threadId,
          botId: thread.botId,
          key: action.requestId,
          type: "wait",
          title: action.description ?? thread.title,
          category: "access",
          createdAt: action.createdAt ?? thread.updatedAt,
        });
    }
    return {
      entries,
      /** Ordinary threads with a snooze. Whether it still holds is a question of the time. */
      ...(putOff.length ? { putOff } : {}),
      /** Thread keys (`environmentId\nthreadId`) hidden from the default Inbox view. */
      ...(deprioritized.size ? { deprioritized } : {}),
      ...(issues.length ? { issues: issues.sort(byNewest) } : {}),
      updates: updates.sort(newestUpdateFirst),
      ...(verdicts.length ? { verdicts } : {}),
      briefings: briefings.sort(byNewest),
      more,
      reach: forkInboxReach(machines),
    };
  });

  const historyAtom = Atom.make((get) => {
    const rows: ForkInboxHistoryEntry[] = [];
    const briefings: ForkInboxBriefingEntry[] = [];
    let pending = false;
    for (const { environmentId, connectionState } of get(input.machinesAtom)) {
      if (connectionState !== "connected") continue;
      const result = get(queries.inboxHistory({ environmentId, input: {} }));
      pending ||= result._tag === "Initial";
      const value = AsyncResult.getOrElse(result, () => null);
      const rates = value?.rates ? { rates: true as const } : {};
      for (const row of value?.rows ?? []) rows.push({ ...row, environmentId, ...rates });
      for (const row of value?.briefings ?? []) briefings.push({ ...row, environmentId });
    }
    return {
      pending,
      rows: rows.sort((a, b) => b.closedAt.localeCompare(a.closedAt)),
      /** The latest finished report of each series. A client lists them with the rows. */
      briefings,
    };
  });

  /** One bot's past reports, read when someone looks at them. */
  const pastBriefingsAtom = Atom.family((key: string) => {
    const [environmentId, threadId] = JSON.parse(key) as [EnvironmentId, ThreadId];
    return Atom.make((get) => {
      const result = get(queries.inboxBriefings({ environmentId, input: { threadId } }));
      const rows = AsyncResult.getOrElse(result, () => null)?.briefings;
      return {
        pending: result._tag === "Initial",
        failed: result._tag === "Failure" && rows === undefined,
        briefings: (rows ?? []).map((row): ForkInboxBriefingEntry => ({ ...row, environmentId })),
      };
    });
  });

  /** The reads of several items at once, each by its thread and its id. */
  const itemsAtom = Atom.family((named: string) => {
    const [environmentId, items] = JSON.parse(named) as [EnvironmentId, Named];
    return Atom.make((get) =>
      items.map(([threadId, key]) =>
        get(queries.inboxItem({ environmentId, input: { threadId, key } })),
      ),
    );
  });
  const namedItemsAtom = (environmentId: EnvironmentId | null, items: Named) =>
    itemsAtom(JSON.stringify([environmentId, items]));
  /** Reads them now, every few seconds while an agent `has` one, and once more when that is over. */
  const watchItems = (
    registry: AtomRegistry.AtomRegistry,
    environmentId: EnvironmentId,
    items: Named,
    has: boolean,
  ): (() => void) => {
    const read = () => {
      for (const [threadId, key] of items)
        registry.refresh(queries.inboxItem({ environmentId, input: { threadId, key } }));
    };
    read();
    if (!has) return () => undefined;
    const timer = setInterval(read, WORK_POLL_MS);
    return () => {
      clearInterval(timer);
      read();
    };
  };

  const settled = <A, E>(
    registry: AtomRegistry.AtomRegistry,
    atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  ) =>
    Effect.runPromise(
      AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true }).pipe(
        Effect.timeout("10 seconds"),
        Effect.orElseSucceed(() => null),
      ),
    );

  return {
    inboxAtom,
    historyAtom,
    itemAtom,
    pastBriefingsAtom: (bot: {
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId;
    }) => pastBriefingsAtom(JSON.stringify([bot.environmentId, bot.threadId])),
    briefingItemsAtom: (briefing: ForkInboxBriefingEntry) =>
      namedItemsAtom(briefing.environmentId, namedIn(briefing)),
    itemsAtom: namedItemsAtom,
    watchItems,
    /** Reads the list again. Resolves false when it could not be read. */
    async refresh(registry: AtomRegistry.AtomRegistry, environmentId: EnvironmentId) {
      const list = listAtom(environmentId);
      registry.refresh(list);
      return (await settled(registry, list)) !== null;
    },
    /** For something done to a closed entry, which no list of open ones tells of. */
    refreshHistory(registry: AtomRegistry.AtomRegistry, environmentId: EnvironmentId) {
      registry.refresh(queries.inboxHistory({ environmentId, input: {} }));
    },
    /**
     * Reads an entry again now, and every few seconds while its bot has it: what the bot is doing
     * changes without anything on the thread's own row changing. Only for the entry on screen.
     */
    watchItem(registry: AtomRegistry.AtomRegistry, entry: ForkInboxReadable): () => void {
      const item = itemAtom(entry);
      registry.refresh(item);
      if (!entry.talk?.waitingSince) return () => undefined;
      const timer = setInterval(() => registry.refresh(item), WORK_POLL_MS);
      return () => clearInterval(timer);
    },
    /**
     * The same for a report's questions: now, every few seconds while its bot `has` one, and once
     * more when that is over.
     */
    watchBriefing(
      registry: AtomRegistry.AtomRegistry,
      briefing: ForkInboxBriefingEntry,
      has: boolean,
    ): () => void {
      return watchItems(registry, briefing.environmentId, namedIn(briefing), has);
    },
    /** Reads an entry a finger is moving towards, so it is there when the page arrives. */
    warmItem(registry: AtomRegistry.AtomRegistry, entry: ForkInboxReadable): void {
      if (entry.type === "wait") return;
      const release = registry.mount(itemAtom(entry));
      setTimeout(release, WARM_MS);
    },
    /**
     * An entry's content, for something done to it from the list. Null when it is gone or could not
     * be read, which the next call tries again.
     */
    readItem(registry: AtomRegistry.AtomRegistry, entry: ForkInboxEntry) {
      const item = itemAtom(entry);
      const before = registry.get(item);
      if (before._tag === "Failure" || (before._tag === "Success" && before.value.item === null))
        registry.refresh(item);
      return settled(registry, item);
    },
  };
}
export type ForkInboxListAtoms = ReturnType<typeof createForkInboxListAtoms>;
export type ForkInboxData = Atom.Type<ForkInboxListAtoms["inboxAtom"]>;

export const forkInboxUpdateId = (update: ForkInboxUpdateEntry) =>
  forkInboxVersionId({ ...update, key: update.id });

/** Items whose last words did not go out, by `forkInboxTalkId`. They are back in the list. */
export const forkInboxUnsent = ({
  outgoing,
}: Pick<ForkInboxSessionState, "outgoing">): ReadonlySet<string> =>
  new Set(outgoing.flatMap(({ about, phase }) => (phase === "failed" ? [about] : [])));

/** What to say on the row of an entry that came back, or whose last words did, or null. */
export const forkInboxReturned = (
  state: Pick<ForkInboxSessionState, "errors" | "unconfirmed" | "outgoing">,
  entry: Parameters<typeof forkInboxVersionId>[0] & Parameters<typeof forkInboxTalkId>[0],
): "unsent" | "unconfirmed" | null => {
  const id = forkInboxVersionId(entry);
  if (state.unconfirmed.has(id)) return "unconfirmed";
  return state.errors.has(id) || forkInboxUnsent(state).has(forkInboxTalkId(entry))
    ? "unsent"
    : null;
};

/** What this client's own unsent words say about where items belong. */
export const forkInboxHeld = ({
  outgoing,
}: Pick<ForkInboxSessionState, "outgoing">): ForkInboxHeld => ({
  sending: new Set(
    outgoing.flatMap(({ about, phase }) =>
      phase === "sending" || phase === "held" ? [about] : [],
    ),
  ),
});
/** An update marked "less like this". It keeps its place, greyed, until the user moves on. */
export interface ForkInboxLess {
  readonly update: ForkInboxUpdateEntry;
  readonly reason?: string | undefined;
}

/** `less` while its rating stands: undone or refused, the update is unread and an ordinary row. */
export const forkInboxStandingLess = (
  updates: readonly ForkInboxUpdateEntry[],
  less: ForkInboxLess | null,
) =>
  less && !updates.some((update) => forkInboxUpdateId(update) === forkInboxUpdateId(less.update))
    ? less
    : null;

/** What an updates page lists: one update, or with null all but the one the list already shows. */
export function forkInboxUpdatesPage(
  updates: readonly ForkInboxUpdateEntry[],
  only: string | null,
  marked: ForkInboxLess | null,
) {
  const unread =
    only === null
      ? updates.slice(updates.length > 1 ? 1 : 0)
      : updates.filter((update) => forkInboxUpdateId(update) === only);
  const less = forkInboxStandingLess(updates, marked);
  return { unread, less, rows: less ? [...unread, less.update].sort(newestUpdateFirst) : unread };
}

/** The Inbox as this client shows it: without what it has already closed. */
export function viewForkInbox(
  {
    entries,
    putOff,
    deprioritized,
    updates,
    verdicts,
    briefings,
    more,
    reach,
    issues,
  }: ForkInboxData,
  closed: ReadonlySet<string>,
  nowMs: number,
  held?: ForkInboxHeld,
) {
  const now = DateTime.formatIso(DateTime.makeUnsafe(nowMs));
  const asleep = new Set(
    putOff
      ?.filter((thread) => effectiveSnoozed(thread, { now }))
      .map((thread) => `${thread.environmentId}\n${thread.id}`),
  );
  const kept =
    closed.size || asleep.size
      ? entries.filter(
          (entry) =>
            !closed.has(forkInboxVersionId(entry)) &&
            !(
              isForkInboxThreadSource(entry.botId) &&
              asleep.has(`${entry.environmentId}\n${entry.threadId}`)
            ),
        )
      : entries;
  const openUpdates = closed.size
    ? updates.filter((update) => !closed.has(forkInboxUpdateId(update)))
    : updates;
  const openBriefings = closed.size
    ? briefings.filter((briefing) => !closed.has(forkInboxBriefingId(briefing)))
    : briefings;
  const isDeprioritized = (row: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
  }) => deprioritized !== undefined && deprioritized.has(`${row.environmentId}\n${row.threadId}`);
  const activeEntries = deprioritized?.size
    ? kept.filter((entry) => !isDeprioritized(entry))
    : kept;
  const deprioritizedEntries = deprioritized?.size ? kept.filter(isDeprioritized) : [];
  const activeUpdates = deprioritized?.size
    ? openUpdates.filter((update) => !isDeprioritized(update))
    : openUpdates;
  const deprioritizedUpdates = deprioritized?.size ? openUpdates.filter(isDeprioritized) : [];
  const activeBriefings = deprioritized?.size
    ? openBriefings.filter((briefing) => !isDeprioritized(briefing))
    : openBriefings;
  const deprioritizedBriefings = deprioritized?.size ? openBriefings.filter(isDeprioritized) : [];
  return {
    ...splitForkInbox(activeEntries, nowMs, held),
    ...(issues ? { issues } : {}),
    updates: activeUpdates,
    /** Those to read now. One its bot has the user's words about waits with the agents, as a request does. */
    toRead: activeUpdates.filter((update) => !isForkUpdateWithBot(update, held)),
    ...(verdicts ? { verdicts } : {}),
    /** Unread reports. They ask nothing, so no count of what is open includes them. */
    briefings: activeBriefings,
    /** Pending items from deprioritized bots and their owned child threads, hidden by default. */
    deprioritized: {
      ...splitForkInbox(deprioritizedEntries, nowMs, held),
      updates: deprioritizedUpdates,
      briefings: deprioritizedBriefings,
    },
    more,
    reach,
    nowMs,
  };
}
export type ForkInboxView = ReturnType<typeof viewForkInbox>;

/** Every open/held/snoozed/waiting entry across both active and deprioritized views. */
export const forkInboxAllEntries = (inbox: ForkInboxView): readonly ForkInboxEntry[] => [
  ...inbox.open,
  ...inbox.bots,
  ...inbox.snoozed,
  ...inbox.waiting,
  ...inbox.deprioritized.open,
  ...inbox.deprioritized.bots,
  ...inbox.deprioritized.snoozed,
  ...inbox.deprioritized.waiting,
];

/** The open entry a version id names, such as the one an undo brought back. */
export const forkInboxEntryOfVersion = (
  entries: readonly ForkInboxEntry[],
  version: string | null,
) =>
  version === null ? undefined : entries.find((entry) => forkInboxVersionId(entry) === version);

/**
 * What the Inbox can say of itself with nothing left in it. Only an answer from every machine makes
 * it clear.
 */
export function forkInboxStanding({
  open,
  updates,
  reach,
}: Pick<ForkInboxView, "open" | "updates" | "reach">): "open" | "loading" | "unreached" | "clear" {
  if (open.length > 0 || updates.length > 0) return "open";
  if (reach.unreached.length > 0) return "unreached";
  return reach.pending ? "loading" : "clear";
}

/** Names a bot by its brief, or by its thread while the briefs load, and a thread by its title. */
export function forkInboxBotNames(
  bots: ReadonlyMap<string, ForkBot>,
  shells: readonly Pick<EnvironmentThreadShell, "environmentId" | "id" | "botId" | "title">[],
) {
  const titles = new Map<string, string>(
    shells.map((thread) => [
      `${thread.environmentId}\n${thread.botId ?? forkInboxThreadSource(thread.id)}`,
      thread.title,
    ]),
  );
  return {
    of: (key: string) => bots.get(key) ?? null,
    name: (key: string) =>
      bots.get(key)?.name ?? titles.get(key) ?? key.slice(key.indexOf("\n") + 1),
  };
}
export type ForkInboxBots = ReturnType<typeof forkInboxBotNames>;
