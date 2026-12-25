import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { Platform } from "react-native";

import type { WorkspaceSelections } from "../../../persistence/mobile-preferences";
import { appAtomRegistry } from "../../../state/atom-registry";
import { environmentThreadShells } from "../../../state/threads";
import type { WorkspaceSelectionCheck } from "./workspace-tab-navigation";

let botsTabSplit = Platform.OS === "ios";

/** Record whether the Bots tab is split out of Chats from persisted mobile preferences. */
export function noteForkChatsSplit(hiddenTabs: readonly unknown[] | undefined) {
  botsTabSplit = Platform.OS === "ios" && !hiddenTabs?.includes("bots");
}

function isForkBotThreadSelection(selection: {
  readonly environmentId: string;
  readonly threadId: string;
}) {
  const thread = appAtomRegistry
    .get(
      environmentThreadShells.environmentThreadIndexAtom(selection.environmentId as EnvironmentId),
    )
    .get(selection.threadId as ThreadId);
  return thread?.botId != null;
}

/** Keep Chats' remembered thread when the user opens a bot in a separate Bots tab. */
export function forkFilterChatsSelection(
  next: WorkspaceSelections,
  previous: WorkspaceSelections,
  split = botsTabSplit,
): WorkspaceSelections {
  if (!split || Platform.OS !== "ios" || !next.threads || !isForkBotThreadSelection(next.threads)) {
    return next;
  }
  const { threads: _, ...rest } = next;
  return previous.threads ? { ...rest, threads: previous.threads } : rest;
}

/** Chats should never restore a bot selected in a separate Bots tab. */
export function forkChatsSelectionCheck(
  check: WorkspaceSelectionCheck,
  split = botsTabSplit,
): WorkspaceSelectionCheck {
  if (!split || Platform.OS !== "ios") return check;
  return {
    ...check,
    thread: (selection) => check.thread(selection) && !isForkBotThreadSelection(selection),
  };
}

/** Apply the Chats bot filter only when pre-rendering the Chats tab. */
export function forkTabSelectionCheck(
  tab: string,
  check: WorkspaceSelectionCheck,
  split = botsTabSplit,
): WorkspaceSelectionCheck {
  return tab === "threads" ? forkChatsSelectionCheck(check, split) : check;
}
