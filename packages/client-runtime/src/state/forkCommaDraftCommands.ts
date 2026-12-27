import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

import type * as EnvironmentRegistry from "../connection/registry.ts";
import { createEnvironmentRpcCommand } from "./runtime.ts";

export function createForkCommaDraftCommands<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, E>,
) {
  return {
    getCommaDraftHistory: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:server:fork-comma-drafts:history",
      tag: WS_METHODS.forkCommaDraftHistory,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) =>
          JSON.stringify([
            environmentId,
            input.threadId,
            input.turnItemId,
            input.expected.draftId,
            input.expected.draftUpdatedAt,
            input.cursor,
          ]),
      },
    }),
    actOnCommaDraft: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:server:fork-comma-drafts:act",
      tag: WS_METHODS.forkCommaDraftAct,
      concurrency: {
        // Save, send and discard must never receive another action's result.
        mode: "serial",
        key: ({ environmentId, input }) =>
          JSON.stringify([environmentId, input.threadId, input.turnItemId]),
      },
    }),
  };
}
