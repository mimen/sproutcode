// fork: access-card. What a field with something secret in it shows.
import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

import { useAppActive } from "../../lib/appState";

/**
 * False from the moment the app stops being active. The system then takes a picture of the screen
 * for the app switcher and keeps it on disk.
 */
export function useOnScreen() {
  const active = useAppActive();
  const [focused, setFocused] = useState(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the system tells when the window loses focus
  useEffect(() => {
    // Android pauses the app only after its window has lost focus, which is closer to the picture.
    if (Platform.OS !== "android") return;
    const stops = [
      AppState.addEventListener("blur", () => setFocused(false)),
      AppState.addEventListener("focus", () => setFocused(true)),
    ];
    return () => {
      for (const stop of stops) stop.remove();
    };
  }, []);
  return active && focused;
}

/** The eye of a masked field. It closes for good when the app leaves the screen. */
export function useSecretRevealed() {
  const onScreen = useOnScreen();
  const [revealed, setRevealed] = useState(false);
  if (revealed && !onScreen) setRevealed(false);
  return [revealed && onScreen, setRevealed] as const;
}
