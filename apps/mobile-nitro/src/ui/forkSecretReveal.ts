// fork: access-card. apps/mobile's forkSecretReveal: what the eye of a masked field shows.
import { useEffect, useState } from "react";

import { onAppStateChange } from "../platform/deviceSignals.ts";

/** Wide enough for a finger, and no closer to the text than before. */
export const SECRET_EYE_LAYOUT = {
  width: 44,
  marginRight: -6,
  height: 44,
  justifyContent: "center",
  alignItems: "center",
} as const;

/**
 * Hides the value again as soon as the app stops being active. The system then takes a picture of
 * the screen for the app switcher and keeps it on disk.
 */
export function useSecretRevealed() {
  const [revealed, setRevealed] = useState(false);
  useEffect(
    () =>
      revealed
        ? onAppStateChange((state) => {
            if (state !== "active") setRevealed(false);
          })
        : undefined,
    [revealed],
  );
  return [revealed, setRevealed] as const;
}
