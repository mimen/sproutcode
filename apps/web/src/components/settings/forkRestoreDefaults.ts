import type { UnifiedSettings } from "@t3tools/contracts/settings";
import * as Equal from "effect/Equal";

import {
  isDefaultSidebarRowLayout,
  resolveSidebarRowLayout,
} from "../sidebar/sidebarRowLayout";
import type { ScopedSettingsPatch } from "./scopedSettings";
import type { SettingsScopeSearch } from "./settingsScope";
import { sameSnoozePresets } from "./SnoozePresetsSettings";

/** Drop project and checkout axes when restoring device defaults while preserving a chosen machine. */
export function forkRestoreDefaultsSearch(search: SettingsScopeSearch): SettingsScopeSearch {
  return search.machine ? { machine: search.machine } : {};
}

/** Send only keys that actually differ on the shown target, avoiding unrelated cross-machine resets. */
export function forkApplyRestorePatch(
  settings: UnifiedSettings,
  updateSettings: (patch: ScopedSettingsPatch) => void,
  patch: ScopedSettingsPatch,
): void {
  const sidebarLayoutChanged =
    patch.sidebarRowLayout !== undefined &&
    !isDefaultSidebarRowLayout(resolveSidebarRowLayout(settings.sidebarRowLayout));
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "snoozePresets") {
      if (
        patch.snoozePresets !== undefined &&
        !sameSnoozePresets(settings.snoozePresets, patch.snoozePresets)
      ) {
        filtered[key] = value;
      }
      continue;
    }
    if (key === "sidebarRowLayout" || key === "sidebarRowLayoutSetAt") {
      if (sidebarLayoutChanged) filtered[key] = value;
      continue;
    }
    const current = settings[key as keyof UnifiedSettings];
    if (!Equal.equals(current, value)) {
      filtered[key] = value;
    }
  }
  if (Object.keys(filtered).length > 0) {
    updateSettings(filtered as ScopedSettingsPatch);
  }
}
