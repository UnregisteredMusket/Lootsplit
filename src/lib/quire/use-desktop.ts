import { useSyncExternalStore } from "react";
import { DESKTOP_QUERY, browserSaysDesktop } from "./compass-prefs.ts";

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

/**
 * The desktop layout (Classic UI, compassLayout): 1024 px and wider, or a browser that says it is a
 * computer (owner, 2026-12-12). The Android app goes by width only.
 */
export function useDesktopLayout() {
  const wide = useDesktop();
  // Read through the store so hydration matches the server's answer (no) and then updates.
  const says = useSyncExternalStore(
    noChange,
    () => import.meta.env.VITE_MOBILE !== "true" && browserSaysDesktop(navigator.userAgent),
    serverSnapshot,
  );
  return wide || says;
}
const noChange = () => () => {};
