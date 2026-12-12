import { isCompassDie, type CompassDie } from "./die-mesh.ts";

/** The compass's device settings (kept inside the app's prefs; see prefs.tsx). */
export type CompassPrefs = {
  /**
   * The compass Home and die button (design: claude/compass-home-design.md). The default for
   * everyone (owner, 2026-12-09). Per person, on this device. Off is "Classic UI mode": the Desk
   * or Home as before, with the bottom tab bar.
   */
  compassHome: boolean;
  /** The six-shortcut dial round the compass. */
  compassDial: boolean;
  /** Where the die button sits on pages. */
  compassSide: "left" | "center" | "right";
  /** The die shown in the compass and on the die button. */
  compassDie: CompassDie;
};
export const DEFAULT_COMPASS_PREFS: CompassPrefs = {
  compassHome: true,
  compassDial: true,
  compassSide: "center",
  compassDie: 20,
};
/** Saved values that are missing or not understood fall back to the defaults. */
export function compassPrefsFrom(input: Partial<Record<keyof CompassPrefs, unknown>> | null | undefined): CompassPrefs {
  const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  return {
    compassHome: flag(input?.compassHome, DEFAULT_COMPASS_PREFS.compassHome),
    compassDial: flag(input?.compassDial, DEFAULT_COMPASS_PREFS.compassDial),
    compassSide: input?.compassSide === "left" || input?.compassSide === "right" ? input.compassSide : "center",
    compassDie: isCompassDie(input?.compassDie) ? input.compassDie : DEFAULT_COMPASS_PREFS.compassDie,
  };
}

/**
 * Desktop and mobile layouts are kept apart (owner, 2026-12-11: "The desktop and mobile versions
 * need hard coding to ensure they remain separate from each other and are not overwritten or
 * changed with future updates. I didn't mind the previous Lootsplitter formatting/ UI for the
 * desktop version of the application.").
 *
 * At DESKTOP_MIN_WIDTH and wider (the app's desktop breakpoint, `--bp-wide` in styles.css, where
 * the sidebar replaces the bottom tab bar) the app ALWAYS uses Classic UI: sidebar, classic Desk
 * and Home, no compass, no die button, whatever this device's Classic UI mode setting says.
 * Narrower screens (phones, tablets) follow the setting, the compass by default.
 *
 * A browser that says it is a computer also gets Classic UI, whatever its width (owner, 2026-12-12:
 * "Go by what the browser says", after Chrome's Desktop site on a phone, about 980 px wide, still
 * showed the compass). The Android app goes by width only.
 *
 * Every layout choice goes through compassLayout; reading `compassHome` anywhere else is refused by
 * compass-layout-guard.test.ts. Do not change this rule without the owner's say-so.
 */
export const DESKTOP_MIN_WIDTH = 1024;
export const DESKTOP_QUERY = `(min-width: ${DESKTOP_MIN_WIDTH}px)`;
/**
 * Whether the browser says it is a computer: its user agent names no phone or tablet. Chrome's and
 * Safari's "Desktop site" make a phone or tablet say "X11; Linux" or "Macintosh" instead.
 */
export function browserSaysDesktop(userAgent: string | undefined): boolean {
  return !!userAgent && !/Mobi|Android|iPhone|iPad|iPod|Tablet|Silk|Kindle|CrOS.*Touch/i.test(userAgent);
}
/** Whether this screen shows the compass layout: never on desktop; otherwise the device setting. */
export function compassLayout(prefs: Pick<CompassPrefs, "compassHome">, desktop: boolean): boolean {
  if (desktop) return false;
  return prefs.compassHome;
}
