import { limitSwitchFor } from "@t3tools/client-runtime/state/fork-limit-switch";
import { RunId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { CHATGPT_USAGE_LIMIT_CODE } from "@t3tools/shared/usageLimits";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vite-plus/test";

import { useUsageLimitRecoveryBannerItem } from "./UsageLimitRecoveryBanner";

const offer = limitSwitchFor(
  { instanceId: ProviderInstanceId.make("claudeAgent"), model: "claude-opus-5-6" },
  [
    {
      instanceId: "codex",
      driver: "codex",
      enabled: true,
      installed: true,
      auth: { status: "authenticated" },
      models: [{ slug: "gpt-6.3-astra", name: "GPT-6.3 Astra" }],
    } as unknown as ServerProvider,
  ],
  0,
);

function Notice(props: { errorCode: string | null }) {
  const item = useUsageLimitRecoveryBannerItem({
    runId: RunId.make("run-1"),
    errorCode: props.errorCode,
    resetAt: null,
    isRetry: false,
    stoppedAt: "2027-01-02T12:00:00Z",
    settled: false,
    requestPending: false,
    snoozedUntil: null,
    recovery: null,
    timestampFormat: "locale",
    onChange: async () => {},
    forkSwitch: <button type="button">{offer?.name}</button>,
  });
  return item?.actions;
}

it.each([null, CHATGPT_USAGE_LIMIT_CODE])(
  "offers the other model in the notice, even without a reset time (%s)",
  (errorCode) => {
    expect(renderToStaticMarkup(<Notice errorCode={errorCode} />)).toContain("6.3 Astra");
  },
);
