import { useAtomValue } from "@effect/atom-react";
import {
  type RunningGroup,
  runningGroups,
  runningGroupSize,
  runningStartedAt,
} from "@t3tools/client-runtime/state/fork-running";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { hostPressureWarningKinds } from "@t3tools/contracts/resourceTelemetry";
import * as Atom from "effect/reactivity/Atom";

import { environmentHostPressureAtom } from "./presentation";
import { environmentThreadShells } from "./threads";

type Group = RunningGroup<EnvironmentThreadShell>;
const sameThread = (a: EnvironmentThreadShell, b: EnvironmentThreadShell) =>
  a.id === b.id &&
  a.environmentId === b.environmentId &&
  a.title === b.title &&
  runningStartedAt(a) === runningStartedAt(b);
const sameGroup = (a: Group, b: Group) =>
  a.rootRunning === b.rootRunning &&
  a.agents.length === b.agents.length &&
  sameThread(a.root, b.root) &&
  a.agents.every((agent, index) => sameThread(agent, b.agents[index]!));

// Reads every thread, those a tag filter hides included: they load the machine all the same.
// Threads change with each streamed token, and these rows only draw what `sameThread` compares.
const groupsAtom = Atom.make((get): readonly Group[] =>
  runningGroups(get(environmentThreadShells.threadShellsAtom)),
).pipe(
  Atom.withEquality(
    (a: readonly Group[], b: readonly Group[]) =>
      a.length === b.length && a.every((group, index) => sameGroup(group, b[index]!)),
  ),
);

// Numbers and booleans, so the sidebar item renders when they change and not on every thread update.
const countAtom = Atom.map(groupsAtom, (groups) =>
  groups.reduce((sum, group) => sum + runningGroupSize(group), 0),
);
const strainedAtom = Atom.make((get) =>
  [...get(environmentHostPressureAtom).values()].some(
    (pressure) => hostPressureWarningKinds(pressure).length > 0,
  ),
);
const botThreadsAtom = Atom.make((get) =>
  get(environmentThreadShells.quietThreadShellsAtom).filter(
    (thread) => thread.botId !== null && thread.archivedAt === null,
  ),
);
const hasBotsAtom = Atom.map(botThreadsAtom, (bots) => bots.length > 0);

export const useRunningGroups = () => useAtomValue(groupsAtom);
export const useRunningCount = () => useAtomValue(countAtom);
export const useMachineStrained = () => useAtomValue(strainedAtom);
export const useBotThreads = () => useAtomValue(botThreadsAtom);
export const useHasBots = () => useAtomValue(hasBotsAtom);
