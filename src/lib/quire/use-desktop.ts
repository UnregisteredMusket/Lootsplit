import { useSyncExternalStore } from "react";
import { DESKTOP_QUERY } from "./compass-prefs.ts";

/** The desktop breakpoint (`--bp-wide`); also where the compass gives way to Classic UI. */
const query = DESKTOP_QUERY;
const snapshot = () => window.matchMedia(query).matches;
const serverSnapshot = () => false;
function subscribe(change: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
/** Match the existing desktop navigation breakpoint; mobile rendering stays unchanged. */
export function useDesktop() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
