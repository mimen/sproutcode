// fork: access-card. apps/mobile's forkSecretReveal: what the eye of a masked field shows.
import { useState, useSyncExternalStore } from "react";

import { currentAppState, onAppStateChange } from "../platform/deviceSignals.ts";

/** Wide enough for a finger, and no closer to the text than before. */
export const SECRET_EYE_LAYOUT = {
  width: 44,
  marginRight: -6,
  height: 44,
  justifyContent: "center",
  alignItems: "center",
} as const;

/**
 * False from the moment the app stops being active. The system then takes a picture of the screen
 * for the app switcher and keeps it on disk.
 */
export const useOnScreen = () =>
  useSyncExternalStore(onAppStateChange, () => currentAppState() === "active");

/** The eye of a masked field. It closes for good when the app leaves the screen. */
export function useSecretRevealed() {
  const onScreen = useOnScreen();
  const [revealed, setRevealed] = useState(false);
  if (revealed && !onScreen) setRevealed(false);
  return [revealed && onScreen, setRevealed] as const;
}
