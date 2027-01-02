import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { limitSwitchChoices } from "./forkLimitSwitch.ts";

const NOW = Date.parse("2027-01-02T12:00:00Z");
const LATER = "2027-01-02T15:00:00Z";
const pick = (instanceId: string, model: string) => ({
  instanceId: ProviderInstanceId.make(instanceId),
  model,
});
const opus = pick("claudeAgent", "claude-opus-5-6");
const fable = pick("claudeAgent", "claude-fable-5-2");
const astra = pick("codex", "gpt-6.3-astra");
const neon = pick("antigravity", "gemini-4-neon");

const provider = (
  instanceId: string,
  slug: string,
  windows: ReadonlyArray<object> = [],
  extra: object = {},
) =>
  ({
    instanceId,
    driver: instanceId,
    enabled: true,
    installed: true,
    auth: { status: "authenticated" },
    models: [{ slug, name: slug }],
    usageLimits: { windows },
    ...extra,
  }) as unknown as ServerProvider;
const spent = (id: string, more: object = {}) => ({
  id,
  usedPercent: 100,
  resetsAt: LATER,
  ...more,
});
const claude = (...windows: object[]) => provider("claudeAgent", opus.model, windows);
const codex = (...windows: object[]) => provider("codex", astra.model, windows);
const offered = (current: typeof opus, providers: ServerProvider[], now: number) =>
  limitSwitchChoices(current, { providers, settings: DEFAULT_SERVER_SETTINGS }, now, null)
    .recommended?.selection ?? null;

describe("limitSwitchChoices", () => {
  it("offers Astra when Claude is out, and Opus when ChatGPT is", () => {
    expect(offered(opus, [claude(spent("five_hour")), codex()], NOW)).toEqual(astra);
    expect(offered(astra, [claude(), codex(spent("primary"))], NOW)).toEqual(opus);
  });

  it("never offers the limited model back while its usage still reads as free", () => {
    expect(offered(opus, [claude(), codex()], NOW)).toEqual(astra);
    expect(offered(fable, [claude(), codex()], NOW)).toEqual(astra);
  });

  it("offers Opus on the same account when only Fable's allowance is spent", () => {
    const fableOnly = spent("seven_day_fable", { modelIds: [fable.model] });
    expect(offered(fable, [claude(fableOnly), codex()], NOW)).toEqual(opus);
  });

  it("offers nothing when every other subscription is out, off or signed out", () => {
    const limited = claude(spent("five_hour"));
    expect(offered(opus, [limited, codex(spent("primary"))], NOW)).toBeNull();
    for (const extra of [
      { enabled: false },
      { installed: false },
      { availability: "unavailable" },
      { auth: { status: "unknown" } },
      { auth: { status: "unauthenticated" } },
    ]) {
      expect(offered(opus, [limited, provider("codex", astra.model, [], extra)], NOW)).toBeNull();
    }
  });

  it("never offers Neon, and counts a reset that has passed as free again", () => {
    const gemini = provider("antigravity", neon.model);
    const limited = [claude(spent("five_hour")), codex(spent("primary")), gemini];
    expect(offered(opus, limited, NOW)).toBeNull();
    expect(offered(neon, limited, Date.parse(LATER) + 1)).toEqual(opus);
  });
});

it("uses picker order without recommending a hidden, exhausted, legacy or bot-only model", () => {
  const models = ["hidden", "spent", "offline", "legacy", neon.model, astra.model, "mini"].map(
    (slug) => ({
      slug,
      name: slug,
      isLegacy: slug === "legacy",
      subProvider: slug === "offline" ? "offline" : undefined,
    }),
  );
  const available = provider("codex", astra.model, [spent("secondary", { modelIds: ["spent"] })], {
    models,
    subProviders: [{ name: "offline", unavailableReason: "Signed out" }],
  });
  const settings = {
    ...DEFAULT_SERVER_SETTINGS,
    providerModelPreferences: {
      [astra.instanceId]: { hiddenModels: ["hidden"], modelOrder: ["mini"] },
    },
  };
  const { choices, recommended } = limitSwitchChoices(
    opus,
    { settings, providers: [available] },
    NOW,
    null,
  );
  expect(choices.map((c) => c.selection.model)).toEqual(["mini", astra.model]);
  expect(recommended?.selection).toEqual(astra);
  settings.providerModelPreferences[astra.instanceId]!.hiddenModels.push(astra.model);
  expect(
    limitSwitchChoices(opus, { settings, providers: [available] }, NOW, null).recommended?.selection
      .model,
  ).toBe("mini");
});
