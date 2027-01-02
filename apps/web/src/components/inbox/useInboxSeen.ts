import {
  type ForkInboxEntry,
  forkInboxEntryId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { useEffect } from "react";

import { useEnvironmentScope } from "../../state/session";
import type { InboxActions } from "./useInboxActions";

/**
 * Tells the server that what a bot sent back is on screen, however it got there. An Inbox that opens
 * on it is drawn before the app knows what it may do, and says so once it does.
 */
export function useInboxSeen(
  item: Pick<ForkInboxEntry, "environmentId" | "threadId" | "key" | "talk"> & {
    readonly snoozeNews?: true | undefined;
  },
  actions: InboxActions,
) {
  const canOperate = useEnvironmentScope(item.environmentId, AuthOrchestrationOperateScope);
  const news = canOperate ? (item.snoozeNews ?? item.talk?.news) : undefined;
  const id = forkInboxEntryId(item);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the server what is on screen
  useEffect(() => {
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each time it comes back, not for each new object for it
    if (news) void actions.seen(item);
  }, [id, news]);
}
