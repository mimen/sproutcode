import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { forkShowsTitleDrift } from "@t3tools/client-runtime/state/fork-title-drift";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";

import { cn } from "../../lib/utils";
import { useThreadShell } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { titleRegenerationToast } from "../threadTitleRegenerationToast";
import { InlineButton } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";

/** The title's own color, a little toward the mark's. */
const TITLE_TINT = "color-mix(in oklab, var(--foreground) 60%, var(--warning-foreground))";

/** fork: title-drift. Says the title no longer fits the work, and writes a new one when pressed. */
function ForkTitleDrift(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const m = useMessages();
  const canOperate = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const regenerateTitle = useOrchestrationCommand(threadEnvironment.regenerateTitle, {
    reportFailure: false,
  });
  if (!canOperate) return null;
  const { environmentId, threadId } = props;
  const regenerate = async (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const toast = titleRegenerationToast(
      [await regenerateTitle({ environmentId, input: { threadId } })],
      m,
    );
    if (toast) toastManager.add(toast);
  };
  return (
    <SharedTooltipTrigger
      render={
        <InlineButton
          tone="muted"
          aria-label={gt`Title is out of date. Regenerate title`}
          onClick={regenerate}
        />
      }
      label={<T>Out of date. Regenerate title</T>}
    >
      <RefreshCwIcon aria-hidden className="size-3 text-warning-foreground" />
    </SharedTooltipTrigger>
  );
}

/** A title out of date: tinted, at its own width, with the mark right after it. */
export function ForkDriftedTitle(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <span
      style={{ "--title-tint": TITLE_TINT } as CSSProperties}
      className={cn(
        "flex items-center gap-1.5 *:first:max-w-max *:first:text-(--title-tint)",
        props.className,
      )}
    >
      {props.children}
      <ForkTitleDrift environmentId={props.environmentId} threadId={props.threadId} />
    </span>
  );
}

type ThreadRef = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

function useDrifted({ environmentId, threadId }: ThreadRef) {
  const shell = useThreadShell(scopeThreadRef(environmentId, threadId));
  return shell !== null && forkShowsTitleDrift(shell);
}

/** The color of an open thread's title in its header, or nothing while it fits. */
export const useForkTitleTint = (threadRef: ThreadRef) =>
  useDrifted(threadRef) ? { color: TITLE_TINT } : undefined;

/** The mark beside an open thread's title in its header. */
export function ForkHeaderTitleDrift(props: { readonly threadRef: ThreadRef }) {
  return useDrifted(props.threadRef) ? (
    <span className="inline-flex shrink-0">
      <ForkTitleDrift {...props.threadRef} />
    </span>
  ) : null;
}
