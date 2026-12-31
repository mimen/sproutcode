// fork: live-turn-guard -- frees an account whose usage T3 cannot read once another model answers.
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as DateTime from "effect/DateTime";

interface Hold {
  readonly model?: unknown;
  readonly confirmed?: boolean;
  readonly source?: { readonly instanceId: ProviderInstanceId; readonly model: string } | undefined;
  readonly auth: ServerProvider["auth"] | undefined;
  readonly at: number;
  readonly reset: number;
}

interface Account<THold extends Hold> {
  quota?: THold;
  readonly modelResets: Map<string, THold>;
}

interface Success {
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
  readonly startedAt: DateTime.Utc;
  readonly isUsageLoginCurrent: (auth?: ServerProvider["auth"]) => boolean;
}

/** An API key has no allowance to read, so no later usage check can lift its hold. */
function usageUnreadable({ auth, usageLimits }: ServerProvider): boolean {
  return (
    auth.type === "customEndpoint" ||
    !!auth.endpoint ||
    !usageLimits?.windows.length ||
    usageLimits.unavailable?.reason === "unsupported"
  );
}

/**
 * Upstream lifts an account's hold when the refused model itself answers, and holds only the
 * refused model behind a gateway. For the other accounts it cannot read, this does the same:
 * another model's answer narrows the hold to the refused model, and that model's own answer
 * lifts what is left. Returns whether the account opened.
 */
export function forkReopenUnreadableHold<THold extends Hold>(
  account: Account<THold>,
  success: Success,
  providers: ReadonlyArray<ServerProvider>,
  now: number,
): boolean {
  const provider = providers.find(({ instanceId }) => instanceId === success.instanceId);
  if (!provider || !usageUnreadable(provider)) return false;
  const disproves = (hold: THold | undefined): hold is THold =>
    hold !== undefined &&
    !hold.confirmed &&
    DateTime.toEpochMillis(success.startedAt) > hold.at &&
    success.isUsageLoginCurrent() &&
    success.isUsageLoginCurrent(hold.auth);
  const narrowed = account.modelResets.get(success.model);
  const reopened = typeof narrowed?.model === "string" && disproves(narrowed);
  if (reopened) account.modelResets.delete(success.model);
  const hold = account.quota;
  const refused = hold?.source?.model;
  if (!disproves(hold) || !hold.reset || !refused || refused === success.model) return reopened;
  if (hold.reset > Math.max(now, account.modelResets.get(refused)?.reset ?? 0))
    account.modelResets.set(refused, { ...hold, model: refused });
  delete account.quota;
  return true;
}
