// fork: agent-messages. Who an agent is: a bot by its own icon, a thread by its project's.
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ForkAgentPeer } from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { MessagesSquareIcon } from "lucide-react";
import { use } from "react";

import { SideThreadsOpenContext } from "../../hooks/useSideThreadTrigger";
import { useProject, useQuietThreadShell } from "../../state/entities";
import { useForkBot } from "../../state/forkBots";
import { useThreadTitle } from "../../state/threadTitles";
import { ForkBotIcon } from "../ForkBotIcon";
import { ProjectFavicon } from "../ProjectFavicon";

function KnownThreadIcon({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const { environmentId } = threadRef;
  const shell = useQuietThreadShell(threadRef);
  const bot = useForkBot(environmentId, shell?.botId ?? null);
  const project = useProject(shell ? scopeProjectRef(environmentId, shell.projectId) : null);
  if (shell?.botId) return <ForkBotIcon bot={bot} className="size-4" />;
  if (project) return <ProjectFavicon project={project} className="size-4" />;
  return <MessagesSquareIcon aria-hidden className="size-4 text-muted-foreground" />;
}

/** All in one box, so that the names beside them line up. */
export function ForkAgentIcon({ threadRef }: { readonly threadRef: ScopedThreadRef | null }) {
  const canRead = use(SideThreadsOpenContext);
  return (
    <span className="inline-flex size-4 shrink-0 items-center justify-center [&_svg]:mx-0!">
      {threadRef && canRead ? (
        <KnownThreadIcon threadRef={threadRef} />
      ) : (
        <MessagesSquareIcon aria-hidden className="size-4 text-muted-foreground" />
      )}
    </span>
  );
}

/** Its thread's title now, else the one it had when it wrote. */
export function useForkAgentName(peer: ForkAgentPeer, environmentId: EnvironmentId): string {
  const gt = useGT();
  const canRead = use(SideThreadsOpenContext);
  const title = useThreadTitle(canRead ? peer.ref : null, environmentId);
  return title || peer.title || gt({ context: "sender of a message from another agent" })`Agent`;
}

export function ForkAgentName(props: {
  readonly peer: ForkAgentPeer;
  readonly environmentId: EnvironmentId;
}) {
  return useForkAgentName(props.peer, props.environmentId);
}
