import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import type { MouseEvent } from "react";

import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { titleRegenerationToast } from "../threadTitleRegenerationToast";
import { InlineButton } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";

/** fork: title-drift. Says the title no longer fits the work, and writes a new one when pressed. */
export function ForkTitleDrift(props: {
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
