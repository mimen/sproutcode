// fork: access-card. What the eye of a masked field shows.
import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

import { isAppActive, subscribeAppState } from "../../lib/appState";

/**
 * Hides the value again as soon as the app stops being active. The system then takes a picture of
 * the screen for the app switcher and keeps it on disk.
 */
export function useSecretRevealed() {
  const [revealed, setRevealed] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the system tells when the app leaves the screen
  useEffect(() => {
    if (!revealed) return;
    const hide = () => setRevealed(false);
    const stops = [subscribeAppState(() => isAppActive() || hide())];
    // Android pauses the app only after its window has lost focus, which is closer to the picture.
    if (Platform.OS === "android") {
      const blur = AppState.addEventListener("blur", hide);
      stops.push(() => blur.remove());
    }
    return () => {
      for (const stop of stops) stop();
    };
  }, [revealed]);
  return [revealed, setRevealed] as const;
}
