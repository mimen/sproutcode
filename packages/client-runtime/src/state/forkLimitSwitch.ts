import type { MessageId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";

import {
  findProviderModel,
  isProviderRunnable,
  type ModelListSource,
} from "@t3tools/shared/listedModels";
import { sortModelsForProviderInstance, providerModelKey } from "../modelOrdering.ts";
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
  readonly modelName: string;
  readonly key: string;
  readonly provider: ServerProvider;
}

/** Keep the picker order independent of the default on the button. */
export function limitSwitchChoices(
  current: ModelSelection,
  source: ModelListSource,
  now: number,
  projectId: ProjectId | null,
) {
  const choices: LimitSwitch[] = [];
  for (const provider of source.providers) {
    const { instanceId } = provider;
    if (
      !provider.enabled ||
      provider.auth.status !== "authenticated" ||
      !isProviderRunnable(source, projectId, provider)
    )
      continue;
    // The same account only helps when it reports a model-specific limit, as Fable's does.
    const limited = findProviderModel(provider, current.model)?.slug ?? current.model;
    if (instanceId === current.instanceId && !exhaustedUsageWindow(provider, now, limited))
      continue;
    const preferences = source.settings.providerModelPreferences?.[instanceId];
    const hidden = new Set(preferences?.hiddenModels);
    for (const model of sortModelsForProviderInstance(provider.models, preferences)) {
      const { slug } = model;
      if (
        model.isLegacy ||
        hidden.has(slug) ||
        provider.subProviders?.some(
          (sub) => sub.name === model.subProvider && sub.unavailableReason,
        ) ||
        slug === "gemini-4-neon" ||
        (instanceId === current.instanceId && slug === limited) ||
        exhaustedUsageWindow(provider, now, slug)
      )
        continue;
      choices.push({
        selection: { instanceId, model: slug },
        name: resolveModelShortName(model, provider.driver) ?? model.name,
        modelName: model.name,
        key: providerModelKey(instanceId, slug),
        provider,
      });
    }
  }
  for (const { instanceId, model } of LIMIT_SWITCH_MODELS) {
    const recommended = choices.find(
      (item) => item.selection.instanceId === instanceId && item.selection.model === model,
    );
    if (recommended) return { choices, recommended };
  }
  return { choices, recommended: choices[0] ?? null };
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
