import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";

import { resolveModelShortName } from "../providerClients.ts";
import type { StartThreadTurnInput } from "../operations/commands.ts";
import type { EnvironmentThreadShell } from "./shell.ts";

/** First choice first. Neon is left out: from 2027-01-09 only bots run on it. */
const LIMIT_SWITCH_MODELS: ReadonlyArray<ModelSelection> = [
  { instanceId: ProviderInstanceId.make("claudeAgent"), model: "claude-opus-5-6" },
  { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6.3-astra" },
];

export interface LimitSwitch {
  readonly selection: ModelSelection;
  readonly name: string;
}

/** The model to offer a thread whose own one ran out, or null when none can take it. */
export function limitSwitchFor(
  current: ModelSelection,
  providers: ReadonlyArray<ServerProvider>,
  now: number,
): LimitSwitch | null {
  for (const selection of LIMIT_SWITCH_MODELS) {
    const provider = providers.find((entry) => entry.instanceId === selection.instanceId);
    const model = provider?.models.find((entry) => entry.slug === selection.model);
    if (
      !provider?.enabled ||
      !provider.installed ||
      provider.auth.status === "unauthenticated" ||
      !isProviderAvailable(provider) ||
      !model ||
      exhaustedUsageWindow(provider, now, selection.model)
    )
      continue;
    // The same account only helps when it says the limit was the other model's own, as Fable's is.
    if (
      selection.instanceId === current.instanceId &&
      (selection.model === current.model || !exhaustedUsageWindow(provider, now, current.model))
    )
      continue;
    return { selection, name: resolveModelShortName(model, provider.driver) ?? model.name };
  }
  return null;
}

/**
 * An ordinary message rather than a native resume: the new provider has no session to resume, and
 * a message brings it the conversation.
 */
export const limitSwitchTurn = (
  thread: Pick<EnvironmentThreadShell, "id" | "runtimeMode" | "interactionMode">,
  selection: ModelSelection,
  messageId: MessageId,
): StartThreadTurnInput => ({
  threadId: thread.id,
  modelSelection: selection,
  // oxlint-disable-next-line t3code/no-untranslated-copy -- sent to the agent, as the server's own resume does
  message: { messageId, role: "user", text: "Continue where you left off.", attachments: [] },
  runtimeMode: thread.runtimeMode,
  interactionMode: thread.interactionMode,
});
