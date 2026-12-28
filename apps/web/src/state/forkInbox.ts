import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  createForkInboxListAtoms,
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
} from "@t3tools/client-runtime/state/fork-inbox-list";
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
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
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

/** Everything bots want from the user on every machine, without what this tab already answered. */
export function useForkInbox() {
  const data = useAtomValue(atoms.inboxAtom);
  const session = useAtomValue(inboxSession.stateAtom);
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

/** A report's questions as they stand, read while the report is on screen. */
export function useForkReportRequests(briefing: ForkInboxBriefingEntry) {
  const { open, bots, snoozed, waiting } = useForkInbox();
  const requests = forkInboxBriefingRequests(
    briefing,
    [...open, ...bots, ...snoozed, ...waiting],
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

/** One bot's past reports, read while they are on screen. */
export const useForkPastReports = (
  bot: Pick<ForkInboxEntry, "environmentId" | "threadId"> | null,
) => useAtomValue(bot ? atoms.pastBriefingsAtom(bot) : noPastReportsAtom);

export const useForkInboxHistory = () => useAtomValue(atoms.historyAtom);

/** Reads the list again. Resolves false when it could not be read. */
export const refreshForkInbox = (environmentId: EnvironmentId) =>
  atoms.refresh(appAtomRegistry, environmentId);

/** An entry as the list last read has it. */
export const readForkInboxRow = (entry: Parameters<typeof forkInboxEntryId>[0]) =>
  appAtomRegistry
    .get(atoms.inboxAtom)
    .entries.find((row) => forkInboxEntryId(row) === forkInboxEntryId(entry)) ?? null;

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
