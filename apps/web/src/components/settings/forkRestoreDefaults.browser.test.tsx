import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { confirmDialogsFor } from "../../confirmDialog";
import { persistClientSettingsPatch } from "../../hooks/useSettings";
import { useSettingsRestore } from "./SettingsPanels";
import { SettingsScopeProvider } from "./SettingsScopeContext";
import { useScopedSettings } from "./useScopedSettings";

const SENTINEL_TIMESTAMP = "2020-01-01T00:00:00.000Z";

function RestoreProbe() {
  const settings = useScopedSettings();
  const { restoreDefaults } = useSettingsRestore();
  return (
    <>
      <output>{`${String(settings.wordWrap)}|${settings.sidebarRowLayoutSetAt ?? "none"}`}</output>
      <button type="button" onClick={() => void restoreDefaults()}>
        Restore
      </button>
    </>
  );
}

describe("useSettingsRestore fork patch", () => {
  it("restores changed settings without stamping untouched sidebarRowLayoutSetAt", async () => {
    const dialogs = confirmDialogsFor(window);
    const stopConfirm = dialogs.subscribe(() => {
      const state = dialogs.read();
      if (state.status === "confirming") dialogs.respond(state, true);
    });
    try {
      await persistClientSettingsPatch({
        wordWrap: !DEFAULT_UNIFIED_SETTINGS.wordWrap,
        sidebarRowLayoutSetAt: SENTINEL_TIMESTAMP,
      });

      await using screen = await render(
        <SettingsScopeProvider search={{}} onChange={() => {}}>
          <RestoreProbe />
        </SettingsScopeProvider>,
      );
      await screen.getByRole("button", { name: "Restore" }).click();

      const status = screen.getByRole("status");
      await expect
        .poll(() =>
          status.element().textContent?.startsWith(`${String(DEFAULT_UNIFIED_SETTINGS.wordWrap)}|`),
        )
        .toBe(true);
      expect(status.element().textContent).toBe(
        `${String(DEFAULT_UNIFIED_SETTINGS.wordWrap)}|${SENTINEL_TIMESTAMP}`,
      );
    } finally {
      stopConfirm();
    }
  });
});
