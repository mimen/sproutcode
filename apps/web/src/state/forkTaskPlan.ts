import { useAtomValue } from "@effect/atom-react";
import {
  createForkTaskPlanAtoms,
  forkTaskGroups,
} from "@t3tools/client-runtime/state/fork-task-plan";
import { forkTaskPlanErrorLabel } from "@t3tools/client-runtime/state/fork-task-plan-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  type ForkTaskBlock,
  ForkTaskPlanError,
  type ForkTaskPlanInput,
} from "@t3tools/contracts/forkTaskPlan";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useMessages } from "gt-react";
import { useRef, useState } from "react";

import { connectionAtomRuntime } from "../connection/runtime";
import { useNowMinute } from "../hooks/useNowMinute";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentSummaries } from "./presentation";
import { useAtomCommand } from "./use-atom-command";

/** fork: tasks. When the user does them, as the scheduler bot and they planned it. */
const atoms = createForkTaskPlanAtoms(connectionAtomRuntime, environmentSummaries.environmentsAtom);
const isPlanError = Schema.is(ForkTaskPlanError);

// The minute tick is a UTC time with its `Z` cut off.
export const useNowMs = () => Date.parse(`${useNowMinute()}Z`);

/** The machines where a bot plans the user's time, and the times they have for these tasks. */
export function useForkTaskPlan(open: readonly ForkTaskEntry[]) {
  const plans = useAtomValue(atoms.plansAtom);
  const nowMs = useNowMs();
  return { plans, groups: forkTaskGroups(open, plans, nowMs), nowMs };
}

export const useForkTaskWeek = (environmentId: EnvironmentId) =>
  Option.getOrNull(AsyncResult.value(useAtomValue(atoms.weekAtom({ environmentId, input: {} }))));

const UNDO_MS = 10_000;
export interface ForkTaskPlanned {
  readonly environmentId: EnvironmentId;
  readonly block: ForkTaskBlock;
}
/** What the user just did with a time, for as long as the page offers to take it back. */
const plannedAtom = Atom.make<ForkTaskPlanned | null>(null).pipe(Atom.keepAlive);
let plannedTimer: ReturnType<typeof setTimeout> | undefined;
function showPlanned(planned: ForkTaskPlanned | null) {
  clearTimeout(plannedTimer);
  appAtomRegistry.set(plannedAtom, planned);
  if (planned) plannedTimer = setTimeout(() => appAtomRegistry.set(plannedAtom, null), UNDO_MS);
}
export const useForkTaskPlanned = () => useAtomValue(plannedAtom);

/** Does something with a time. Answers whether the server took it. */
export function useForkTaskPlanAct(environmentId: EnvironmentId, offline = false) {
  const m = useMessages();
  const send = useAtomCommand(atoms.act, { label: "plan a task", reportFailure: false });
  const allowed = useAtomValue(atoms.act.permissionAtom(environmentId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Two clicks can land before a render.
  const inFlight = useRef(false);
  const act = async (input: ForkTaskPlanInput) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const result = await send({ environmentId, input });
    inFlight.current = false;
    setBusy(false);
    if (result._tag === "Success") {
      const { block } = result.value;
      if (input.type !== "refresh")
        showPlanned(block && input.type !== "undo" ? { environmentId, block } : null);
      return true;
    }
    const failure = squashAtomCommandFailure(result);
    setError(forkTaskPlanErrorLabel(isPlanError(failure) ? failure.reason : undefined, m));
    return false;
  };
  return { act, error, disabled: busy || !allowed || offline };
}
