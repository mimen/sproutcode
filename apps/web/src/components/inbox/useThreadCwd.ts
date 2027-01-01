import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { useProject, useThreadWorkspace } from "../../state/entities";

export function useThreadCwd(threadRef: ScopedThreadRef | null) {
  const workspace = useThreadWorkspace(threadRef);
  const project = useProject(
    threadRef && workspace?.projectId
      ? scopeProjectRef(threadRef.environmentId, workspace.projectId)
      : null,
  );
  return workspace?.worktreePath ?? project?.workspaceRoot;
}
