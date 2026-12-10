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
