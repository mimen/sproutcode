import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { RunId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { CHATGPT_USAGE_LIMIT_CODE } from "@t3tools/shared/usageLimits";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vite-plus/test";

import { useUsageLimitRecoveryBannerItem } from "./UsageLimitRecoveryBanner";

const thread = {
  projectId: null,
  modelSelection: { instanceId: ProviderInstanceId.make("claudeAgent"), model: "claude-opus-5-6" },
} as unknown as EnvironmentThreadShell;
const source = {
  settings: DEFAULT_SERVER_SETTINGS,
  providers: [
    {
      instanceId: "codex",
      driver: "codex",
      enabled: true,
      installed: true,
      auth: { status: "authenticated" },
      models: [
        { slug: "gpt-6.3-astra", name: "GPT-6.3 Astra" },
        { slug: "gpt-6.1-sol", name: "GPT-6.1 Sol" },
      ],
    } as unknown as ServerProvider,
  ],
};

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
    forkSwitch: { thread, source },
  });
  return (
    <>
      {item?.title}
      {item?.actions}
    </>
  );
}

it.each([null, CHATGPT_USAGE_LIMIT_CODE])(
  "offers the other model in the notice, even without a reset time (%s)",
  (errorCode) => {
    const markup = renderToStaticMarkup(<Notice errorCode={errorCode} />);
    expect(markup).toContain("Continue on 6.3 Astra");
    expect(markup).toContain("Choose another model");
    expect(markup).toContain("Reset time unavailable");
    if (errorCode) expect(markup).toContain("Manage usage");
  },
);
