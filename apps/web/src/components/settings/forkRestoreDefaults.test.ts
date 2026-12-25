import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";
import { forkApplyRestorePatch, forkRestoreDefaultsSearch } from "./forkRestoreDefaults";
import type { ScopedSettingsPatch } from "./scopedSettings";

describe("forkRestoreDefaults", () => {
  it("keeps only the machine axis so a kept project scope cannot write project overrides", () => {
    expect(
      forkRestoreDefaultsSearch({
        project: "repo-a",
        checkout: "/tmp/repo-a",
        machine: "laptop",
      }),
    ).toEqual({ machine: "laptop" });
    expect(forkRestoreDefaultsSearch({ project: "repo-a" })).toEqual({});
  });

  it("omits unchanged keys, reordered snooze presets, and unmodified sidebarRowLayoutSetAt", () => {
    const reversedPresets = [...DEFAULT_UNIFIED_SETTINGS.snoozePresets].toReversed();
    const settings: UnifiedSettings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      snoozePresets: reversedPresets,
      wordWrap: !DEFAULT_UNIFIED_SETTINGS.wordWrap,
    };
    const sent: ScopedSettingsPatch[] = [];
    forkApplyRestorePatch(settings, (patch) => sent.push(patch), {
      wordWrap: DEFAULT_UNIFIED_SETTINGS.wordWrap,
      threadTitleInstructions: DEFAULT_UNIFIED_SETTINGS.threadTitleInstructions,
      snoozePresets: DEFAULT_UNIFIED_SETTINGS.snoozePresets,
      sidebarRowLayout: DEFAULT_UNIFIED_SETTINGS.sidebarRowLayout,
      sidebarRowLayoutSetAt: "2026-12-25T00:00:00.000Z",
      enableAgentBrowserAccess: DEFAULT_UNIFIED_SETTINGS.enableAgentBrowserAccess,
    });
    expect(sent).toEqual([{ wordWrap: DEFAULT_UNIFIED_SETTINGS.wordWrap }]);
  });

  it("skips updateSettings altogether when nothing in the patch differs", () => {
    const sent: ScopedSettingsPatch[] = [];
    forkApplyRestorePatch(DEFAULT_UNIFIED_SETTINGS, (patch) => sent.push(patch), {
      threadTitleInstructions: DEFAULT_UNIFIED_SETTINGS.threadTitleInstructions,
      snoozePresets: DEFAULT_UNIFIED_SETTINGS.snoozePresets,
      sidebarRowLayout: DEFAULT_UNIFIED_SETTINGS.sidebarRowLayout,
      sidebarRowLayoutSetAt: "2026-12-25T00:00:00.000Z",
    });
    expect(sent).toEqual([]);
  });
});
