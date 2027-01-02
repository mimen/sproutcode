import { useAtomValue } from "@effect/atom-react";
import {
  createForkRuleAtoms,
  FORK_RULE_ALL_USES,
  forkRuleLook,
} from "@t3tools/client-runtime/state/fork-rules";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import { ForkRuleId } from "@t3tools/contracts/forkRules";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useEnvironmentQuery } from "./query";
import { useAtomCommand } from "./use-atom-command";

/** fork: rules */
const atoms = createForkRuleAtoms(connectionAtomRuntime);

export const useForkRuleLook = (environmentId: EnvironmentId, ruleId: string) =>
  useAtomValue(atoms.list({ environmentId, input: {} }), (result) => forkRuleLook(result, ruleId));

export interface ForkRulePlace {
  readonly environmentId: EnvironmentId;
  readonly ruleId: string;
  /** The reply it stands in, so it reads as it did then. */
  readonly messageId?: string | undefined;
}
export const useForkRule = ({ environmentId, ruleId, messageId }: ForkRulePlace, all = false) =>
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
