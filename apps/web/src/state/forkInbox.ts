import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  createForkInboxListAtoms,
  forkInboxAllEntries,
  forkInboxBotNames,
  forkInboxHeld,
  viewForkInbox,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import { createForkInboxPlaces } from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  forkInboxKeyThread,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkShown,
  forkShownEntries,
  forkShownStage,
} from "@t3tools/client-runtime/state/fork-shown-requests";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  forkInboxBriefingRequests,
  forkInboxBriefingStage,
} from "@t3tools/client-runtime/state/fork-inbox-requests";
import {
  deriveLogicalProjectKeyFromSettings,
  deriveProjectGroupLabel,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { forkInboxUpdateItem } from "@t3tools/client-runtime/state/fork-inbox-updates";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ForkShownRequest } from "@t3tools/contracts/forkInbox";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useMessages } from "gt-react";
import { useEffect } from "react";

import { inboxSession } from "../components/inbox/inboxSession";
import { useNowMinute } from "../hooks/useNowMinute";
import { useClientSettings } from "../hooks/useSettings";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useProject, useProjects, useThreadWorkspace } from "./entities";
import { forkBotsEnvironment, useForkBotsByKey } from "./forkBots";
import { environmentSummaries } from "./presentation";
import { useEnvironmentQuery } from "./query";
import { environmentThreadShells } from "./threads";

const atoms = createForkInboxListAtoms({
  queries: forkBotsEnvironment,
  machinesAtom: environmentSummaries.environmentsAtom,
  shellsAtom: environmentThreadShells.threadShellsAtom,
});

const noPastReportsAtom = Atom.make({
  pending: false,
  failed: false,
  briefings: [] as readonly ForkInboxBriefingEntry[],
});

export const forkInboxDataAtom = atoms.inboxAtom;

/** What bots want from the user on every machine, and what this tab did with it, before the time counts. */
export const useForkInboxSource = () => ({
  data: useAtomValue(atoms.inboxAtom),
  session: useAtomValue(inboxSession.stateAtom),
});

/** Everything bots want from the user on every machine, without what this tab already answered. */
export function useForkInbox() {
  const { data, session } = useForkInboxSource();
  // The minute tick is a UTC time with its `Z` cut off.
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  return viewForkInbox(data, session.closed, nowMs, forkInboxHeld(session));
}

export function useForkInboxItem(entry: ForkInboxEntry | ForkInboxHistoryEntry | null) {
  const open = entry && "createdAt" in entry && entry.talk ? entry : null;
  const stage = open && [forkInboxEntryId(open), open.talk?.waitingSince, open.talk?.news].join();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the server for the item on screen, for as long as its bot has it
  useEffect(
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the stage says when the entry moved, and a new object for the same one must not restart the watch
    () => (open ? atoms.watchItem(appAtomRegistry, open) : undefined),
    [stage],
  );
  return useEnvironmentQuery(
    entry === null || ("createdAt" in entry && entry.type === "wait")
      ? null
      : atoms.itemAtom(entry),
  );
}

/** An update's body, detail and exchange, read again when its story or its bot moves on. */
export function useForkInboxUpdate(
  update: ForkInboxUpdateEntry,
  /** What opens after it, read ahead. */
  next: ForkInboxUpdateEntry | null,
) {
  const item = forkInboxUpdateItem(update);
  const stage = [
    forkInboxEntryId(item),
    update.id,
    item.talk?.waitingSince,
    item.talk?.news,
  ].join();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the server for the update on screen, for as long as its bot has it
  useEffect(
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the stage says when the update moved, and a new object for the same one must not restart the watch
    () => atoms.watchItem(appAtomRegistry, item),
    [stage],
  );
  const ahead = next && forkInboxUpdateItem(next);
  const aheadId = ahead && forkInboxEntryId(ahead);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- warms the query cache for the next update, so it is there on the key press
  useEffect(() => {
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each update, not for each new object for it
    if (ahead) atoms.warmItem(appAtomRegistry, ahead);
  }, [aheadId]);
  return useEnvironmentQuery(atoms.itemAtom(item));
}

/** A report's questions as they stand, read while the report is on screen. */
export function useForkReportRequests(briefing: ForkInboxBriefingEntry) {
  const inbox = useForkInbox();
  const requests = forkInboxBriefingRequests(
    briefing,
    forkInboxAllEntries(inbox),
    useAtomValue(atoms.briefingItemsAtom(briefing)),
    useAtomValue(inboxSession.stateAtom),
  );
  const { key: stage, waits } = forkInboxBriefingStage(requests);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the server for the report on screen, for as long as there is an exchange about one of its questions
  useEffect(() => {
    if (!stage) return;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new object for the same report must not restart the watch
    return atoms.watchBriefing(appAtomRegistry, briefing, waits);
  }, [stage, waits, briefing.id]);
  return requests;
}

/** What a thread shows of others, as it is now. A thread that shows nothing reads nothing. */
export function useForkShown(here: ScopedThreadRef | null, refs: readonly ForkShownRequest[]) {
  const { entries: listed } = useAtomValue(atoms.inboxAtom);
  const entries = here && refs.length > 0 ? forkShownEntries(here, refs, listed) : [];
  // One that is over is read by the id it was shown with.
  const named = entries.map(
    (entry, index) => [refs[index]!.threadId, entry?.key ?? refs[index]!.requestId] as const,
  );
  // Without a thread there is nothing named, and so nothing to read from any machine.
  const reads = useAtomValue(atoms.itemsAtom(here?.environmentId ?? null, here ? named : []));
  const items = reads.map((read) => AsyncResult.getOrElse(read, () => null)?.item ?? null);
  const shown = here
    ? forkShown(
        refs,
        entries,
        items,
        ({ threadId }, key) =>
          forkShownEntries(here, [{ threadId, requestId: key as never, at: "" }], listed)[0]!,
      )
    : [];
  const { key, waits } = forkShownStage(shown);
  const environmentId = here?.environmentId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the requests of other threads again when their line in the Inbox moved, and polls while an agent has one
  useEffect(() => {
    if (environmentId && named.length > 0)
      // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the key is everything that says what was read may be old
      return atoms.watchItems(appAtomRegistry, environmentId, named, waits);
  }, [environmentId, key, waits]);
  return shown;
}

/** Reads one again after something was done to it here. */
export const rereadForkInboxItem = (entry: Parameters<typeof atoms.itemAtom>[0]) =>
  appAtomRegistry.refresh(atoms.itemAtom(entry));

/** One bot's past reports, read while they are on screen. */
export const useForkPastReports = (
  bot: Pick<ForkInboxEntry, "environmentId" | "threadId"> | null,
) => useAtomValue(bot ? atoms.pastBriefingsAtom(bot) : noPastReportsAtom);

export const useForkInboxHistory = () => useAtomValue(atoms.historyAtom);

/** Reads the list again. Resolves false when it could not be read. */
export const refreshForkInbox = (environmentId: EnvironmentId) =>
  atoms.refresh(appAtomRegistry, environmentId);
export const refreshForkInboxHistory = (environmentId: EnvironmentId) =>
  atoms.refreshHistory(appAtomRegistry, environmentId);

/** A request or an update as the list last read has it. */
export const readForkInboxRow = (entry: Parameters<typeof forkInboxEntryId>[0]) => {
  const { entries, updates } = appAtomRegistry.get(atoms.inboxAtom);
  const id = forkInboxEntryId(entry);
  return (
    entries.find((row) => forkInboxEntryId(row) === id) ??
    updates.map(forkInboxUpdateItem).find((item) => forkInboxEntryId(item) === id) ??
    null
  );
};

/** An entry's content, for something done to it from the list. */
export const readForkInboxItem = (entry: ForkInboxEntry) => atoms.readItem(appAtomRegistry, entry);

/** Names a bot by its brief, or by its thread while the briefs load. */
export function useInboxBots() {
  return forkInboxBotNames(
    useForkBotsByKey(),
    useAtomValue(environmentThreadShells.threadShellsAtom),
  );
}

/** Where each entry comes from, for the filter and the groups. */
export function useInboxPlaces() {
  const bots = useForkBotsByKey();
  const shells = useAtomValue(environmentThreadShells.threadShellsAtom);
  const projects = useProjects();
  const projectGrouping = useClientSettings(selectProjectGroupingSettings);
  const machines = useAtomValue(environmentSummaries.environmentsAtom);
  const m = useMessages();
  return createForkInboxPlaces({ shells, bots, projects, projectGrouping, machines, m });
}

/** The project an ordinary thread belongs to, by its `forkInboxBotKey`, as the sidebar groups it. */
export function useInboxProject(source: string) {
  const threadRef = forkInboxKeyThread(source);
  const projectId = useThreadWorkspace(threadRef)?.projectId;
  const project = useProject(
    threadRef && projectId ? scopeProjectRef(threadRef.environmentId, projectId) : null,
  );
  const settings = useClientSettings(selectProjectGroupingSettings);
  const projects = useProjects();
  if (!project) return null;
  const key = deriveLogicalProjectKeyFromSettings(project, settings);
  return {
    key,
    project,
    label: deriveProjectGroupLabel({
      groupKey: key,
      representative: project,
      members: projects.filter(
        (other) => deriveLogicalProjectKeyFromSettings(other, settings) === key,
      ),
    }),
  };
}

export const inboxThreadRef = (entry: Pick<ForkInboxEntry, "environmentId" | "threadId">) =>
  scopeThreadRef(entry.environmentId, entry.threadId);
