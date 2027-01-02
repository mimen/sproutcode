import { useAtomValue } from "@effect/atom-react";
import {
  createForkRuleAtoms,
  FORK_RULE_ALL_USES,
  forkRuleLook,
} from "@t3tools/client-runtime/state/fork-rules";
import { type EnvironmentId, MessageId } from "@t3tools/contracts/baseSchemas";
import { ForkRuleId, type ForkRulesList } from "@t3tools/contracts/forkRules";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "./atom-registry";
import { useEnvironmentQuery } from "./query";
import { useAtomCommand } from "./use-atom-command";

/** fork: rules */
const atoms = createForkRuleAtoms(connectionAtomRuntime);
const noneAtom = Atom.make<AsyncResult.AsyncResult<ForkRulesList, never>>(AsyncResult.initial());

/** How each rule stands. It asks the server only where there is one on screen. */
export function useForkRuleLooks(environmentId: EnvironmentId | null) {
  const list = useAtomValue(environmentId ? atoms.list({ environmentId, input: {} }) : noneAtom);
  return (ruleId: string) => forkRuleLook(list, ruleId);
}

export interface ForkRulePlace {
  readonly environmentId: EnvironmentId;
  readonly ruleId: string;
  readonly name: string;
  /** The reply it stands in, so it reads as it did then. */
  readonly messageId?: string | undefined;
  /** The page it was pressed on, which is the one to show it. */
  readonly from: string;
}
/** The rule whose details are open. */
export const openForkRuleAtom = Atom.make<ForkRulePlace | null>(null).pipe(Atom.keepAlive);
export const openForkRule = (place: ForkRulePlace | null) =>
  appAtomRegistry.set(openForkRuleAtom, place);

export const useForkRule = ({ environmentId, ruleId, messageId }: ForkRulePlace, all: boolean) =>
  useEnvironmentQuery(
    atoms.read({
      environmentId,
      input: {
        ruleId: ForkRuleId.make(ruleId),
        ...(messageId ? { messageId: MessageId.make(messageId) } : {}),
        ...(all ? { uses: FORK_RULE_ALL_USES } : {}),
      },
    }),
  );

/** Resolves false where it was not saved. */
export function useStopForkRule({ environmentId, ruleId }: ForkRulePlace) {
  const run = useAtomCommand(atoms.stop, { reportFailure: false });
  return async (stopped: boolean) => {
    const result = await run({
      environmentId,
      input: { ruleId: ForkRuleId.make(ruleId), stopped },
    });
    appAtomRegistry.update(atoms.changesAtom(environmentId), (changes) => changes + 1);
    return result._tag === "Success";
  };
}
