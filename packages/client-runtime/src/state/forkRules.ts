import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkRuleDetail, ForkRulesList, ForkRuleUse } from "@t3tools/contracts/forkRules";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

/** Fork: rules. What a chip shows and what it opens, the same on every client. */

/** How long an app offers to take a stop back. */
export const FORK_RULE_UNDO_MS = 10_000;
/** All that a full record opens with. */
export const FORK_RULE_ALL_USES = 200;

export function createForkRuleAtoms<R, E>(runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>) {
  /** Moves when the user stops a rule here, so every chip of it says so at once. */
  const changesAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make(0).pipe(
      Atom.keepAlive,
      Atom.withLabel(`environment-data:fork-rules:changes:${environmentId}`),
    ),
  );
  return {
    changesAtom,
    list: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:fork-rules:list",
      tag: WS_METHODS.forkRulesList,
      // One small list for each machine, and only while a chip is on screen.
      staleTimeMs: 5 * 60_000,
      refreshTrigger: ({ environmentId }) => changesAtom(environmentId),
    }),
    read: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:fork-rules:read",
      tag: WS_METHODS.forkRuleRead,
      staleTimeMs: 0,
      refreshTrigger: ({ environmentId }) => changesAtom(environmentId),
    }),
    stop: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:fork-rules:stop",
      tag: WS_METHODS.forkRuleStop,
      concurrency: { mode: "serial", key: ({ environmentId }) => environmentId },
    }),
  };
}

/** No color of the app stands for a rule, so these are its own: for what is written, and behind it. */
export const FORK_RULE_COLORS = {
  light: { ink: "#684393", tint: "#895ACB", fill: 0.1, edge: 0.36, stopped: "#66666E" },
  dark: { ink: "#D6BAFA", tint: "#B48BEF", fill: 0.14, edge: 0.4, stopped: "#A1A1AA" },
} as const;

/** `plain`: no such rule, or a server that knows of none, so its name is only text. */
export type ForkRuleLook = "active" | "stopped" | "plain";
export function forkRuleLook(
  result: AsyncResult.AsyncResult<ForkRulesList, unknown>,
  ruleId: string,
): ForkRuleLook {
  const list = AsyncResult.getOrElse(result, () => null);
  // Until the list is here it looks as it will most often, so the line does not move.
  if (!list) return AsyncResult.isFailure(result) ? "plain" : "active";
  const rule = list.rules.find(({ id }) => id === ruleId);
  return !rule ? "plain" : rule.state === "active" ? "active" : "stopped";
}

/** The words that held when the pressed reply was written, and whether they have changed since. */
export const forkRuleWords = (rule: ForkRuleDetail, today: boolean) =>
  today || !rule.before ? rule : rule.before;

/** One heading for each day, newest first. */
export function forkRuleDays(uses: readonly ForkRuleUse[], dayOf: (iso: string) => string) {
  const days = new Map<string, ForkRuleUse[]>();
  for (const use of uses) {
    const day = dayOf(use.at);
    days.set(day, [...(days.get(day) ?? []), use]);
  }
  return [...days].map(([day, entries]) => ({ day, entries }));
}
