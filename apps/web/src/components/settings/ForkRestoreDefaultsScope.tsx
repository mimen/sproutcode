import type { ReactNode } from "react";

import { forkRestoreDefaultsSearch } from "./forkRestoreDefaults";
import { SettingsScopeProvider, useSettingsScope } from "./SettingsScopeContext";

/** Scope Restore device defaults to device-only and the selected machine (if any), never a project. */
export function ForkRestoreDefaultsScope({ children }: { readonly children: ReactNode }) {
  const { search, selectScope } = useSettingsScope();
  return (
    <SettingsScopeProvider
      search={forkRestoreDefaultsSearch(search)}
      deviceOnly
      onChange={selectScope}
    >
      {children}
    </SettingsScopeProvider>
  );
}
