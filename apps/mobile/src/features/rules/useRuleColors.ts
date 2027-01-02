import { FORK_RULE_COLORS } from "@t3tools/client-runtime/state/fork-rules";

import { themeColorWithAlpha } from "../../lib/mobileTheme";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

/** Fork: the colors of a rule, for one that holds and for one that was stopped. */
export function useRuleColors() {
  const { themeAppearance } = useAppearancePreferences();
  const { ink, tint, fill, edge, stopped: over } = FORK_RULE_COLORS[themeAppearance];
  return (stopped: boolean) =>
    stopped
      ? { ink: over, fill: "transparent", edge: themeColorWithAlpha(over, 0.5) }
      : { ink, fill: themeColorWithAlpha(tint, fill), edge: themeColorWithAlpha(tint, edge) };
}
