import { forkInboxThreadSource } from "@t3tools/contracts/forkInboxList";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowUpRightIcon } from "lucide-react";

import { useThreadShell } from "../../state/entities";
import { useInboxBots } from "../../state/forkInbox";
import { buildThreadRouteParams } from "../../threadRoutes";

/** What the Inbox calls a thread: its bot's name, or its own title. Empty without a thread. */
export function useForkThreadName(threadRef: ScopedThreadRef | null) {
  const botId = useThreadShell(threadRef)?.botId;
  const bots = useInboxBots();
  return threadRef
    ? bots.name(`${threadRef.environmentId}\n${botId ?? forkInboxThreadSource(threadRef.threadId)}`)
    : "";
}

export function ForkThreadName({ threadRef }: { threadRef: ScopedThreadRef }) {
  return useForkThreadName(threadRef);
}

/** Names the other thread a request belongs to, and leads there. */
export function ForkShownFrom({
  threadRef,
  sent = false,
}: {
  threadRef: ScopedThreadRef;
  /** The user's answer went there. */
  sent?: boolean;
}) {
  const gt = useGT();
  const name = useForkThreadName(threadRef);
  return (
    <span
      data-fork-shown-from
      className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
    >
      <span className="shrink-0">
        {sent
          ? gt({ context: "before the name of the thread an answer went to" })`sent to`
          : gt({ context: "before the name of the thread that asked" })`from`}
      </span>
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(threadRef)}
        className="inline-flex min-w-0 items-center gap-0.5 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span dir="auto" className="truncate">
          {name}
        </span>
        <ArrowUpRightIcon aria-hidden className="size-3 shrink-0" />
      </Link>
    </span>
  );
}
