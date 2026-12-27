import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as Effect from "effect/Effect";

import type * as EnvironmentSupervisor from "../connection/supervisor.ts";
import * as Fork from "../operations/forkCommands.ts";
import type { AtomCommand } from "./runtime.ts";

/** Upstream's builder of one thread command, queued with the others for the same thread. */
type ThreadCommand<E> = <Input extends { readonly threadId: ThreadId }, A, CE>(
  name: string,
  execute: (
    input: Input,
  ) => Effect.Effect<
    A,
    CE,
    EnvironmentSupervisor.EnvironmentSupervisor | SecureRandom.SecureRandom
  >,
) => AtomCommand<{ readonly environmentId: EnvironmentId; readonly input: Input }, A, CE | E>;

/** The thread commands only the fork has. */
export function forkThreadCommands<E>(threadCommand: ThreadCommand<E>) {
  return {
    setBot: threadCommand("set-bot", Fork.setThreadBot),
    editOwner: threadCommand("edit-owner", Fork.editThreadOwner),
    snoozeBotItem: threadCommand("snooze-bot-item", Fork.snoozeThreadBotItem),
    snoozeUserInput: threadCommand("snooze-user-input", Fork.snoozeThreadUserInput),
    actOnInbox: threadCommand("act-on-inbox", Fork.actOnThreadInbox),
  };
}
