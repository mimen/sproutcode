import { Platform } from "react-native";

export const forkTaskMapUrl = (place: string) =>
  Platform.OS === "ios"
    ? `https://maps.apple.com/?q=${encodeURIComponent(place)}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
