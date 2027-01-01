// fork: agent-messages. Upstream's thread header, with the filter beside it or the open exchange in its place.
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scratchProjectDefaultLabel } from "@t3tools/client-runtime/state/scratch-project-title";
import { useGT, useMessages } from "gt-react";
import { ArrowLeftIcon, ArrowUpRightIcon } from "lucide-react";
import { type ComponentProps, useLayoutEffect, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { ChatHeader } from "./ChatHeader";
import { ForkAgentFilter } from "./ForkAgentFilter";
import { ForkAgentName } from "./ForkAgentIdentity";
import {
  useForkAgentConversation,
  useForkAgentFilter,
  useForkAgentMessages,
} from "./forkAgentView";

/** Below this the tabs would leave the title no room. */
const TABS_MIN_WIDTH = 720;

type Props = ComponentProps<typeof ChatHeader> & {
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
};

/** The panel buttons float over the header's end, which upstream keeps clear in the same way. */
const panelButtonsClassName = (rightPanelOpen: boolean) =>
  rightPanelOpen ? "pr-10" : "pr-28 md:pr-24";

export function ForkChatHeader({ onOpenThread, ...props }: Props) {
  const threadRef = scopeThreadRef(props.activeThreadEnvironmentId, props.activeThreadId);
  const threadKey = scopedThreadKey(threadRef);
  const messages = useForkAgentMessages(threadRef);
  const filter = useForkAgentFilter(threadKey);
  const { conversation, leave } = useForkAgentConversation(threadRef);
  const [marker, setMarker] = useState<HTMLElement | null>(null);
  const [isNarrow, setIsNarrow] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the header's room depends on the sidebar and the right panel, which only layout knows
  useLayoutEffect(() => {
    const header = marker?.parentElement;
    if (!header) return;
    return observeResize(header, () => setIsNarrow(header.clientWidth < TABS_MIN_WIDTH));
  }, [marker]);
  // Just me changes nothing without messages between agents, so there is nothing to turn off.
  const isShown = messages.length > 0 || filter.show === "agents";
  const peer = messages.find((message) => message.peer.key === conversation?.peer)?.peer;
  if (conversation && peer)
    return <ConversationHeader {...props} onOpenThread={onOpenThread} peer={peer} leave={leave} />;
  return (
    <>
      <span ref={setMarker} hidden />
      <div
        className={cn(
          "contents",
          isShown && "[&>div]:pr-2",
          // The filter's name takes the project's room, so the thread's own title still reads.
          isShown &&
            isNarrow &&
            filter.show !== "everything" &&
            "[&_nav_li:not([aria-current])]:hidden",
        )}
      >
        <ChatHeader {...props} />
      </div>
      {isShown ? (
        <div className={cn("flex min-w-0 shrink-0", panelButtonsClassName(props.rightPanelOpen))}>
          <ForkAgentFilter
            threadKey={threadKey}
            environmentId={threadRef.environmentId}
            filter={filter}
            messages={messages}
            isNarrow={isNarrow}
          />
        </div>
      ) : null}
    </>
  );
}

function ConversationHeader({
  activeProject,
  activeThreadTitle,
  activeThreadEnvironmentId,
  rightPanelOpen,
  onOpenThread,
  peer,
  leave,
}: Props & {
  readonly peer: ComponentProps<typeof ForkAgentName>["peer"];
  readonly leave: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { ref } = peer;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 items-center gap-2",
        panelButtonsClassName(rightPanelOpen),
      )}
    >
      <Button
        size="icon-sm"
        variant="ghost-muted"
        aria-label={gt`Back to the thread`}
        onClick={leave}
      >
        <ArrowLeftIcon className="rtl:rotate-180" />
      </Button>
      <WorkspaceBreadcrumb
        ariaLabel={gt`Thread breadcrumb`}
        className="flex-1 overflow-clip [overflow-clip-margin:2px]"
      >
        {activeProject ? (
          <>
            <WorkspaceBreadcrumbItem className="max-md:hidden">
              <span className="inline-flex items-center gap-1.5">
                <ProjectFavicon project={activeProject} className="size-3.5" />
                <WorkspaceBreadcrumbText>
                  {scratchProjectDefaultLabel(activeProject, m) ?? activeProject.title}
                </WorkspaceBreadcrumbText>
              </span>
            </WorkspaceBreadcrumbItem>
            <WorkspaceBreadcrumbSeparator className="max-md:hidden" />
          </>
        ) : null}
        <WorkspaceBreadcrumbItem className="shrink max-md:hidden">
          <button
            type="button"
            onClick={leave}
            className="min-w-0 cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <WorkspaceBreadcrumbText>{activeThreadTitle}</WorkspaceBreadcrumbText>
          </button>
        </WorkspaceBreadcrumbItem>
        <WorkspaceBreadcrumbSeparator className="max-md:hidden" />
        <WorkspaceBreadcrumbItem current>
          <WorkspaceBreadcrumbText>
            <ForkAgentName peer={peer} environmentId={activeThreadEnvironmentId} />
          </WorkspaceBreadcrumbText>
        </WorkspaceBreadcrumbItem>
      </WorkspaceBreadcrumb>
      {ref ? (
        <Button
          size="sm"
          variant="ghost-muted"
          aria-label={gt`Open thread`}
          onClick={() => onOpenThread(ref.threadId, ref.environmentId)}
        >
          <ArrowUpRightIcon />
          <span className="max-md:sr-only">{gt`Open thread`}</span>
        </Button>
      ) : null}
    </div>
  );
}
