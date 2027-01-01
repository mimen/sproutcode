import { createForkInboxAtoms } from "@t3tools/client-runtime/state/fork-bots";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "./atom-registry";
import { environmentThreadShells } from "./threads";

export const forkInbox = createForkInboxAtoms(
  connectionAtomRuntime,
  environmentThreadShells.threadShellsAtom,
);

export function refreshForkWaiting(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(forkInbox.inboxList({ environmentId, input: {} }));
}
