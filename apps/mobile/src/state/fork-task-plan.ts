import { useAtomValue } from "@effect/atom-react";
import {
  createForkTaskPlanAtoms,
  forkTaskGroups,
} from "@t3tools/client-runtime/state/fork-task-plan";
import { forkTaskPlanErrorLabel } from "@t3tools/client-runtime/state/fork-task-plan-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ForkTaskPlanError, type ForkTaskPlanInput } from "@t3tools/contracts/forkTaskPlan";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMessages } from "gt-react-native";
import { useRef, useState } from "react";

import { connectionAtomRuntime } from "../connection/runtime";
import { useNowMinuteMs } from "../lib/clock";
import { appAtomRegistry } from "./atom-registry";
import { type ForkTaskPlanned, forkTaskNoticeAtom } from "./fork-tasks";
import { environmentSummariesAtom } from "./presentation";

/** fork: tasks. When the user does them, as the scheduler bot and they planned it. */
const atoms = createForkTaskPlanAtoms(connectionAtomRuntime, environmentSummariesAtom);
const isPlanError = Schema.is(ForkTaskPlanError);

/** The machines where a bot plans the user's time, and the times they have for these tasks. */
export function useForkTaskPlan(open: readonly ForkTaskEntry[]) {
  const plans = useAtomValue(atoms.plansAtom);
  return { plans, groups: forkTaskGroups(open, plans, useNowMinuteMs()) };
}

export const useForkTaskWeek = (environmentId: EnvironmentId) =>
  Option.getOrNull(AsyncResult.value(useAtomValue(atoms.weekAtom({ environmentId, input: {} }))));

/** As long as the server waits before it tells the scheduler. */
const UNDO_MS = 10_000;
let plannedTimer: ReturnType<typeof setTimeout> | undefined;
function showPlanned(planned: ForkTaskPlanned) {
  clearTimeout(plannedTimer);
  const notice = { type: "planned" as const, ...planned };
  appAtomRegistry.set(forkTaskNoticeAtom, notice);
  plannedTimer = setTimeout(() => {
    if (appAtomRegistry.get(forkTaskNoticeAtom) === notice)
      appAtomRegistry.set(forkTaskNoticeAtom, null);
  }, UNDO_MS);
}

type Outcome = { readonly reason?: ForkTaskPlanError["reason"] } | null;
/** Null once the server has it. */
async function plan(environmentId: EnvironmentId, input: ForkTaskPlanInput): Promise<Outcome> {
  const result = await runAtomCommand(
    appAtomRegistry,
    atoms.act,
    { environmentId, input },
    { reportFailure: false },
  );
  if (result._tag === "Success") {
    const { block } = result.value;
    if (block && input.type !== "undo" && input.type !== "refresh")
      showPlanned({ environmentId, block });
    return null;
  }
  const error = squashAtomCommandFailure(result);
  return isPlanError(error) ? { reason: error.reason } : {};
}

/** Takes back what was just done with a time. */
export async function undoForkTaskPlan({ environmentId, block }: ForkTaskPlanned) {
  // Once is enough, and a second would be refused.
  appAtomRegistry.set(forkTaskNoticeAtom, null);
  const failure = await plan(environmentId, {
    type: "undo",
    blockId: block.id,
    version: block.version,
  });
  if (failure) appAtomRegistry.set(forkTaskNoticeAtom, { type: "plan-failed", ...failure });
}

/** Does something with a time. Answers whether the server took it. */
export function useForkTaskPlanAct(environmentId: EnvironmentId, offline = false) {
  const m = useMessages();
  const allowed = useAtomValue(atoms.act.permissionAtom(environmentId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Two taps can land before a render.
  const inFlight = useRef(false);
  const act = async (input: ForkTaskPlanInput) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const failure = await plan(environmentId, input);
    inFlight.current = false;
    setBusy(false);
    if (failure) setError(forkTaskPlanErrorLabel(failure.reason, m));
    return failure === null;
  };
  return { act, error, busy, disabled: busy || !allowed || offline };
}
