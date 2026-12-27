import { forkInboxKeyThread } from "@t3tools/client-runtime/state/fork-inbox-list";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { MessageSquareIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import { useProject, useThreadWorkspace } from "../../state/entities";
import type { useInboxBots } from "../../state/forkInbox";
import { ForkBotIcon } from "../ForkBotIcon";
import { ProjectFavicon } from "../ProjectFavicon";

type Bots = ReturnType<typeof useInboxBots>;

function ThreadProjectIcon(props: { threadRef: ScopedThreadRef; className: string }) {
  const projectId = useThreadWorkspace(props.threadRef)?.projectId;
  const project = useProject(
    projectId ? scopeProjectRef(props.threadRef.environmentId, projectId) : null,
  );
  // A thread without a project, or one this client no longer lists.
  if (!project)
    return (
      <MessageSquareIcon aria-hidden className={cn("shrink-0 text-icon-muted", props.className)} />
    );
  return <ProjectFavicon project={project} className={props.className} />;
}

/** Whose an entry is, by its `forkInboxBotKey`: a bot's own icon, or that of a thread's project. */
export function InboxSourceIcon(props: { source: string; bots: Bots; className?: string }) {
  const { source, bots, className = "size-3.5" } = props;
  const threadRef = forkInboxKeyThread(source);
  return threadRef ? (
    <ThreadProjectIcon threadRef={threadRef} className={className} />
  ) : (
    <ForkBotIcon bot={bots.of(source)} className={className} />
  );
}

export function InboxSource(props: { source: string; bots: Bots }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <InboxSourceIcon {...props} />
      <span dir="auto" className="min-w-0 truncate">
        {props.bots.name(props.source)}
      </span>
    </span>
  );
}
