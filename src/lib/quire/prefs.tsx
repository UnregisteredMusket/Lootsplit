import { configureSound, unlockSound, playSound } from "./sound.ts";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useEconomy } from "./economy-context.tsx";
import { formatDollars } from "./money.ts";
import { useSeat } from "./seat.tsx";
import { dollarsChoiceFrom, dollarsShown, markDollarsChoice, modernDollarText } from "./dollar-prefs.ts";
import { syncStatusBar } from "../mobile/status-bar.ts";
import { applyTheme, DEFAULT_ACCENT, DEFAULT_GROUND, type Appearance } from "./theme.ts";
import type { Wealth } from "./types.ts";
import { compassPrefsFrom, DEFAULT_COMPASS_PREFS, type CompassPrefs } from "./compass-prefs.ts";
import { deskFramePrefsFrom, DEFAULT_DESK_FRAME_PREFS, type DeskFramePrefs } from "./desk-frame.ts";

export type AppPrefs = CompassPrefs & DeskFramePrefs & {
  fantasyBackgrounds: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  musicEnabled: boolean;
  musicVolume: number;
  ambienceEnabled: boolean;
  ambienceVolume: number;
  rollMode: "manual" | "virtual";
  /** Throw 3D dice on screen for in-app rolls (owner request 2026-11-06). Device setting. */
  diceAnimation: boolean;
  /** The 3D dice colour, one of DICE_COLORS' ids (components/dice-roll-3d.tsx). */
  diceColor: string;
  showDollars: boolean;
  /**
   * True once this device chose "Show dollars" itself. Until then the seat decides (design
   * decision 2, 2026-10-25): DM seats show modern prices, player seats do not.
   */
  dollarsChosen: boolean;
  confirmRemoves: boolean;
  repriceOnRealm: boolean;
  nightReading: boolean;
  ledgerRows: number;
  readScale: number;
  inventCount: number;
  defaultWealth: Wealth;
  defaultSell: number;
  defaultBuy: number;
  defaultScale: number;
  defaultDepth: number;
  carryCommon: boolean;
  carryUncommon: boolean;
  carryRare: boolean;
  carryMagic: boolean;
  appearance: Appearance;
  accent: string;
  ground: string;
};

export const DEFAULT_PREFS: AppPrefs = {
  fantasyBackgrounds: true,
  soundEnabled: false,
  soundVolume: 0.35,
  musicEnabled: false,
  musicVolume: 0.2,
  ambienceEnabled: false,
  ambienceVolume: 0.15,
  rollMode: "virtual",
  diceAnimation: true,
  diceColor: "ivory",
  showDollars: true,
  dollarsChosen: false,
  confirmRemoves: false,
  repriceOnRealm: false,
  nightReading: false,
  ledgerRows: 8,
  readScale: 1,
  inventCount: 4,
  defaultWealth: "modest",
  defaultSell: 1,
  defaultBuy: 0.5,
  defaultScale: 1,
  defaultDepth: 1,
  carryCommon: true,
  carryUncommon: true,
  carryRare: false,
  carryMagic: false,
  appearance: "dark",
  accent: DEFAULT_ACCENT,
  ground: DEFAULT_GROUND,
  ...DEFAULT_COMPASS_PREFS,
  ...DEFAULT_DESK_FRAME_PREFS,
};

const KEY = "quire.prefs.v1";
const WEALTHS: Wealth[] = ["poor", "modest", "rich", "princely"];

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function num(value: unknown, min: number, max: number, fallback: number): number {
  const next = Number(value);
  if (!Number.isFinite(next)) return fallback;
  return Math.min(max, Math.max(min, next));
}

function hexColor(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : fallback;
}

export function normalizePrefs(input: Partial<AppPrefs> | null | undefined): AppPrefs {
  const wealth = WEALTHS.includes(input?.defaultWealth as Wealth) ? (input?.defaultWealth as Wealth) : DEFAULT_PREFS.defaultWealth;
  return {
    fantasyBackgrounds: flag(input?.fantasyBackgrounds, true),
    soundEnabled: flag(input?.soundEnabled, false),
    soundVolume: num(input?.soundVolume, 0, 1, 0.35),
    musicEnabled: flag(input?.musicEnabled, false),
    musicVolume: num(input?.musicVolume, 0, 1, 0.2),
    ambienceEnabled: flag(input?.ambienceEnabled, false),
    ambienceVolume: num(input?.ambienceVolume, 0, 1, 0.15),
    rollMode: input?.rollMode === "manual" ? "manual" : "virtual",
    diceAnimation: flag(input?.diceAnimation, DEFAULT_PREFS.diceAnimation),
    diceColor:
      typeof input?.diceColor === "string" && /^[a-z]{1,20}$/.test(input.diceColor)
        ? input.diceColor
        : DEFAULT_PREFS.diceColor,
    showDollars: flag(input?.showDollars, DEFAULT_PREFS.showDollars),
    dollarsChosen: dollarsChoiceFrom(input),
    confirmRemoves: flag(input?.confirmRemoves, DEFAULT_PREFS.confirmRemoves),
    repriceOnRealm: flag(input?.repriceOnRealm, DEFAULT_PREFS.repriceOnRealm),
    nightReading: flag(input?.nightReading, DEFAULT_PREFS.nightReading),
    ledgerRows: Math.round(num(input?.ledgerRows, 4, 24, DEFAULT_PREFS.ledgerRows)),
    readScale: Math.round(num(input?.readScale, 0, 3, DEFAULT_PREFS.readScale)),
    inventCount: Math.round(num(input?.inventCount, 1, 12, DEFAULT_PREFS.inventCount)),
    defaultWealth: wealth,
    defaultSell: num(input?.defaultSell, 0.5, 2, DEFAULT_PREFS.defaultSell),
    defaultBuy: num(input?.defaultBuy, 0.1, 1, DEFAULT_PREFS.defaultBuy),
    defaultScale: num(input?.defaultScale, 0.5, 2.5, DEFAULT_PREFS.defaultScale),
    defaultDepth: num(input?.defaultDepth, 0.4, 1.6, DEFAULT_PREFS.defaultDepth),
    carryCommon: flag(input?.carryCommon, DEFAULT_PREFS.carryCommon),
    carryUncommon: flag(input?.carryUncommon, DEFAULT_PREFS.carryUncommon),
    carryRare: flag(input?.carryRare, DEFAULT_PREFS.carryRare),
    carryMagic: flag(input?.carryMagic, DEFAULT_PREFS.carryMagic),
    appearance: input?.appearance === "light" ? "light" : "dark",
    accent: hexColor(input?.accent, DEFAULT_PREFS.accent),
    ground: hexColor(input?.ground, DEFAULT_PREFS.ground),
    ...compassPrefsFrom(input),
    ...deskFramePrefsFrom(input),
  };
}

export function loadPrefs(): AppPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    return normalizePrefs(JSON.parse(raw) as Partial<AppPrefs>);
  } catch {
    return DEFAULT_PREFS;
  }
}

function storePrefs(prefs: AppPrefs) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* Blocked storage keeps the choice for this page only. */
  }
}

function applyPrefsPatch(current: AppPrefs, patch: Partial<AppPrefs>): AppPrefs {
  return normalizePrefs({ ...current, ...markDollarsChoice(patch) });
}

type PrefsApi = {
  ready: boolean;
  prefs: AppPrefs;
  setPrefs: (patch: Partial<AppPrefs>) => void;
  resetPrefs: () => void;
};

const PrefsContext = createContext<PrefsApi | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefsState] = useState<AppPrefs>(DEFAULT_PREFS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPrefsState(loadPrefs());
    setReady(true);
  }, []);

  useEffect(() => {
    applyTheme(prefs.appearance, prefs.accent, prefs.ground);
    syncStatusBar(prefs.appearance); // Android: dark icons on light themes (design M3).
  }, [prefs.appearance, prefs.accent, prefs.ground]);

  useEffect(() => {
    configureSound(prefs.soundEnabled, prefs.soundVolume);
    if (!ready || !prefs.soundEnabled) return;
    const gesture = () => unlockSound();
    const navigation = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      const target = new URL(link.href);
      if (target.origin === location.origin && !target.pathname.startsWith("/api/") && !target.pathname.startsWith("/assets/") && target.pathname !== location.pathname)
        void playSound("page");
    };
    window.addEventListener("pointerdown", gesture);
    window.addEventListener("keydown", gesture);
    document.addEventListener("click", navigation, true);
    return () => {
      configureSound(false, prefs.soundVolume);
      window.removeEventListener("pointerdown", gesture);
      window.removeEventListener("keydown", gesture);
      document.removeEventListener("click", navigation, true);
    };
  }, [ready, prefs.soundEnabled, prefs.soundVolume]);

  const api = useMemo<PrefsApi>(
    () => ({
      ready,
      prefs,
      setPrefs: (patch) => {
        setPrefsState((current) => {
          const next = applyPrefsPatch(current, patch);
          storePrefs(next);
          return next;
        });
      },
      resetPrefs: () => {
        storePrefs(DEFAULT_PREFS);
        setPrefsState(DEFAULT_PREFS);
      },
    }),
    [prefs, ready],
  );

  return <PrefsContext.Provider value={api}>{children}</PrefsContext.Provider>;
}

export function usePrefs() {
  const value = useContext(PrefsContext);
  if (!value) throw new Error("Preferences are unavailable.");
  return value;
}

/** "Show dollars" as it applies to the current seat (see `dollarsShown`). */
export function useShowDollars(): boolean {
  const { prefs } = usePrefs();
  return dollarsShown(prefs, useSeat().role);
}

/** "≈ $12,500 modern" for a copper amount, or null when modern prices are off for this seat. */
export function useDollarText() {
  const shown = useShowDollars();
  const { realm } = useEconomy();
  return (copper: number) =>
    shown ? modernDollarText(formatDollars(copper, realm.gpDollars)) : null;
}
