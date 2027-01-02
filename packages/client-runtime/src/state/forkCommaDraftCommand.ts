import type { ForkCommaDraftActInput } from "@t3tools/contracts/forkCommaDrafts";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import { EnvironmentRpcUnavailableError, requestGuarded } from "../rpc/client.ts";
import { createEnvironmentRpcCommand } from "./runtime.ts";

/** `sendBy` stays on this device: after that time the message may no longer leave it. */
export type ForkCommaDraftCommand = ForkCommaDraftActInput & {
  readonly sendBy?: number | undefined;
};

/** Actions on one draft wait for each other, so a send looks at the time again when its turn comes. */
const actInTime = Effect.fnUntraced(function* ({ sendBy, ...input }: ForkCommaDraftCommand) {
  if (sendBy !== undefined && (yield* Clock.currentTimeMillis) > sendBy) {
    const { target } = yield* EnvironmentSupervisor.EnvironmentSupervisor;
    return yield* new EnvironmentRpcUnavailableError({
      environmentId: target.environmentId,
      message: "The message was not sent in time.",
    });
  }
  return yield* requestGuarded(WS_METHODS.forkCommaDraftAct, input);
});

export const createForkCommaDraftCommands = <R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) => ({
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
  /** Asks the server who wrote last in email threads. The answer comes with the list. */
  readCommaLastMessages: createEnvironmentRpcCommand(runtime, {
    label: "environment-data:server:fork-comma-drafts:last-messages",
    tag: WS_METHODS.forkCommaDraftLastMessages,
    concurrency: { mode: "singleFlight", key: ({ environmentId }) => environmentId },
  }),
  actOnCommaDraft: createEnvironmentRpcCommand(runtime, {
    label: "environment-data:server:fork-comma-drafts:act",
    tag: WS_METHODS.forkCommaDraftAct,
    execute: (input: ForkCommaDraftCommand) => actInTime(input),
    concurrency: {
      // Save, send and discard must never receive another action's result.
      mode: "serial",
      key: ({ environmentId, input }) =>
        JSON.stringify([environmentId, input.threadId, input.turnItemId]),
    },
  }),
});
