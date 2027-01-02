import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { useEnvironmentScope } from "../../state/session";
import { ForkAccessCard } from "./ForkAccessCard";
import { forkCredentialKey } from "./forkInboxCredentials";

export function ForkCredentialCard({
  item,
  environmentId,
  held,
}: {
  /** Words wait in the reply box of its page. */
  readonly held: boolean;
  readonly item: SecretRequestItem;
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  if (!canOperate)
    return <p role="status" className="text-sm text-muted-foreground">{gt`Limited permissions`}</p>;
  return (
    <ForkAccessCard
      page
      held={held}
      key={forkCredentialKey({ environmentId, threadId: item.threadId, turnItemId: item.id })}
      item={item}
      visibility="local"
      environmentId={environmentId}
    />
  );
}
