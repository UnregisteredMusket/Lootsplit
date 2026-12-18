import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";

/** Screens' own late-loaded parts, fetched with the routes so opening them never waits either. */
const PARTS: (() => Promise<unknown>)[] = [
  () => import("./campaign-map"),
  () => import("./map-combat-workspace"),
  () => import("./map-service-panel"),
  () => import("./map-visibility-publisher"),
  () => import("./encounters/workspace"),
  () => import("./trade-economy"),
  () => import("./shop-content"),
  () => import("./location-npcs"),
  () => import("./downtime-activities"),
  () => import("./property-details"),
  () => import("./property-marketplace"),
  () => import("./property-operations"),
  () => import("./ship-management"),
  // The bundled SRD reference (owner, 2026-12-17), so searches, the creature list and the
  // generators answer at once and without a connection. Last: screens come first.
  () => import("@/lib/quire/srd-reference").then((m) => m.preloadSrdReference()),
];
let started = false;

/**
 * Loads every screen's code as soon as the app opens (owner, 2026-12-10: "load everything at
 * once first thing so the user experience isn't abruptly stopped"). It starts behind the title
 * screen and runs one file at a time in the background, so by the time a screen is chosen it
 * opens at once instead of stopping on the loading mark. It also means a screen already in
 * memory cannot fail to load after the site is updated while the app is open. Skipped when the
 * browser asks to save data. Big optional libraries (3D dice, PDF reading) still load on first use.
 */
export function AppPreload() {
  const router = useRouter();
  useEffect(() => {
    // Not in development: the dev server serves hundreds of unbundled files, and fetching them
    // all would slow every local run and browser audit. Built sites have a few dozen chunks.
    if (import.meta.env.DEV && !("lootsplitPreloadInDev" in window)) return;
    if (started) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    started = true;
    let stopped = false;
    const timer = window.setTimeout(async () => {
      const jobs: (() => Promise<unknown> | undefined)[] = [
        ...Object.values(router.routesById).map((route) => () => router.loadRouteChunk(route)),
        ...PARTS,
      ];
      for (const job of jobs) {
        if (stopped) return;
        try {
          await job();
        } catch {
          // Offline or a file that is gone: that screen loads the usual way when it is opened.
        }
      }
    }, 600);
    return () => {
      stopped = true;
      started = false; // a remount (development's double mount) starts it again
      window.clearTimeout(timer);
    };
  }, [router]);
  return null;
}
