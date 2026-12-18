/**
 * The compass (owner-approved design, 2026-12-09; project doc claude/compass-home-design.md).
 *
 * An inner ring of areas, an outer ring that fans out the screens of the area being pointed at,
 * and, when no area is pointed at, an outer dial of six shortcut slots. Everything here is pure,
 * so the drawing, the gestures and the tests agree on what is where. Angles are degrees with
 * 0 = right and clockwise positive (screen coordinates), and area 0 is centred at the top.
 *
 * Nothing in this file decides what a seat may open: every screen is an existing route that
 * does its own permission checks. The registry only lists where each one lives.
 */
import { featureScreens, featureTitle, type Feature } from "./feature-navigation.ts";

export type CompassScreen = {
  /** Stable ID (also the shortcut-slot value). */
  id: string;
  title: string;
  /** The short name drawn on the rings. */
  short: string;
  /** An existing route. Sheet sections stay on Home and carry `sheet` instead. */
  href: string;
  /** A character-sheet section that opens in place on Home. */
  sheet?: "actions" | "spells" | "skills" | "features";
};
export type CompassArea = { id: string; title: string; screens: CompassScreen[] };

const feature = (id: Feature, dm: boolean, short?: string): CompassScreen => {
  const title = featureTitle(id, dm);
  return { id, title, short: short ?? title, href: `/features/${id}` };
};
const screen = (id: string, title: string, href: string, short = title): CompassScreen => ({ id, title, short, href });
const sheet = (id: NonNullable<CompassScreen["sheet"]>, title: string): CompassScreen => ({
  id: `sheet-${id}`,
  title,
  short: title,
  href: "/?view=home",
  sheet: id,
});
/** Shared by both roles: the Campaign screen's tabs. */
/**
 * Ways in added by the access audit (owner, 2026-12-17: a new way in is a compass selection with
 * its classic sidebar counterpart, never a new control on a page). Each opens a screen that
 * already existed: the Ships part of Property, the place editor in Market settings, and the Here
 * sheet's services on Maps.
 */
export const SHIPS_HREF = "/features/properties#ships";
export const PLACES_HREF = "/market?view=settings#market-locations";
export const SERVICES_HREF = "/maps?here=services";
/** The same ways in for the classic sidebar, by role (Favorites: owner, 2026-12-17). */
/** A player's Encounter screen (player-encounter.tsx). */
export const ENCOUNTER_HREF = "/encounter";
export function extraSidebarLinks(dm: boolean): { id: string; label: string; href: string }[] {
  return dm
    ? [
        { id: "ships", label: "Ships", href: SHIPS_HREF },
        { id: "places", label: "Places", href: PLACES_HREF },
      ]
    : [
        { id: "encounter", label: "Encounter", href: ENCOUNTER_HREF },
        { id: "ships", label: "Ships", href: SHIPS_HREF },
        { id: "services", label: "Services", href: SERVICES_HREF },
        { id: "favorites", label: "Favorites", href: "/favorites" },
      ];
}
const campaign = (dm: boolean): CompassScreen[] => [
  screen("chat", "Messages", "/share?chat=1"),
  screen("rolls", "Shared rolls", "/share?tab=rolls", "Rolls"),
  screen("multiplayer", dm ? "Multiplayer" : "Connection", "/share"),
  screen("notifications", "Notifications", "/share?tab=notifications", "Alerts"),
];

/**
 * The areas and their screens for a seat. Every DM-only feature screen is left out for players
 * (featureScreens[id].dm), and the player list never names a DM-only route.
 */
export function compassAreas(dm: boolean): CompassArea[] {
  if (dm)
    return [
      {
        id: "session",
        title: "Session",
        screens: [
          feature("time", true, "Time"),
          feature("review", true, "Inbox"),
          feature("downtime", true, "Downtime"),
          feature("music", true, "Music"),
          screen("display", "Player display", "/player-display", "Display"),
        ],
      },
      { id: "encounters", title: "Encounters", screens: [screen("encounters", "Encounters", "/encounters")] },
      {
        id: "party",
        title: "Party",
        screens: [
          screen("party", "Party", "/party"),
          screen("characters", "Character sheets", "/characters", "Sheets"),
          feature("visibility", true, "Visibility"),
        ],
      },
      {
        id: "people",
        title: "People",
        screens: [feature("npcs", true, "NPCs"), feature("factions", true), feature("trading", true, "Barter")],
      },
      {
        id: "market",
        title: "Market",
        screens: [
          screen("market", "Shops", "/market"),
          feature("shops", true, "Schedules"),
          feature("economy", true, "Exchanges"),
          screen("catalog", "Catalog", "/catalog"),
          // The place editor lives in Market settings; this names it on the ring.
          screen("places", "Places", PLACES_HREF),
        ],
      },
      {
        id: "treasury",
        title: "Treasury",
        screens: [
          screen("funds", "Funds & inventory", "/party?section=funds", "Funds"),
          feature("bank", true),
          feature("properties", true, "Property"),
          screen("ships", "Ships", SHIPS_HREF),
          feature("financial", true, "Financial"),
          feature("reports", true, "Reports"),
        ],
      },
      { id: "story", title: "Story", screens: [feature("quests", true), feature("journal", true)] },
      {
        id: "world",
        title: "World",
        screens: [
          screen("library", "Library", "/library"),
          screen("maps", "Maps", "/maps"),
          screen("packs", "Resource packs", "/library#resource-packs", "Packs"),
          screen("books", "Books", "/books"),
          screen("favorites", "Favorites", "/favorites"),
        ],
      },
      { id: "campaign", title: "Campaign", screens: campaign(true) },
    ];
  return [
    {
      id: "character",
      title: "Character",
      screens: [sheet("actions", "Actions"), sheet("skills", "Skills"), sheet("spells", "Spells"), sheet("features", "Features")],
    },
    {
      id: "gear",
      title: "Gear",
      screens: [
        screen("inventory", "Party & inventory", "/party", "Inventory"),
        screen("party", "Party", "/party?section=characters"),
        // The running encounter as players see it (owner, 2026-12-18); the DM's is /encounters.
        screen("encounter", "Encounter", ENCOUNTER_HREF),
      ],
    },
    {
      id: "money",
      title: "Money",
      screens: [
        feature("finances", false, "Finances"),
        feature("bank", false),
        feature("properties", false, "Property"),
        screen("ships", "Ships", SHIPS_HREF),
        feature("trading", false, "Barter"),
      ],
    },
    {
      id: "world",
      title: "World",
      screens: [
        screen("market", "Market", "/market"),
        feature("economy", false, "Exchanges"),
        screen("services", "Services", SERVICES_HREF),
        screen("maps", "Maps", "/maps"),
        screen("library", "Library", "/library"),
        screen("favorites", "Favorites", "/favorites"),
      ],
    },
    {
      id: "story",
      title: "Story",
      screens: [
        feature("quests", false, "Quests"),
        feature("journal", false),
        feature("factions", false),
        feature("npcs", false, "NPCs"),
        feature("downtime", false, "Downtime"),
      ],
    },
    { id: "campaign", title: "Campaign", screens: campaign(false) },
  ];
}

/** Every screen of a seat's compass, in ring order. */
export const compassScreens = (dm: boolean) => compassAreas(dm).flatMap((a) => a.screens);

/** Where a screen sits: its area index and its index in that area. */
export function findScreen(areas: CompassArea[], id: string) {
  for (let area = 0; area < areas.length; area++) {
    const index = areas[area].screens.findIndex((s) => s.id === id);
    if (index >= 0) return { area, index, screen: areas[area].screens[index] };
  }
  return undefined;
}

/** Feature keys a player's compass must never list (checked by the test against featureScreens). */
export const dmOnlyFeatures = (Object.keys(featureScreens) as Feature[]).filter((id) => featureScreens[id].dm);

/** The dial has six slots (the app's six account shortcuts). */
export const DIAL_SLOTS = 6;
/**
 * The dial's defaults are the old layout's tabs (owner, 2026-12-09 20:49 ET), without Home or
 * Desk, which the compass itself replaces.
 */
export function defaultDial(dm: boolean): string[] {
  return dm
    ? ["encounters", "party", "market", "quests", "library", "maps"]
    : ["inventory", "chat", "market", "quests", "library", "maps"];
}
/**
 * The compass screen a page is, for "Pin this screen to the dial". The most specific match wins
 * (`/party?section=funds` before `/party`); sheet sections are Home itself and never match.
 */
export function screenAt(href: string, dm: boolean): CompassScreen | undefined {
  const here = new URL(href, "https://lootsplit.invalid");
  let best: CompassScreen | undefined,
    bestScore = -1;
  for (const screen of compassScreens(dm)) {
    if (screen.sheet) continue;
    const there = new URL(screen.href, "https://lootsplit.invalid");
    if (there.pathname !== here.pathname) continue;
    if (there.hash && there.hash !== here.hash) continue;
    const wanted = [...there.searchParams];
    if (!wanted.every(([k, v]) => here.searchParams.get(k) === v)) continue;
    const score = wanted.length + (there.hash ? 1 : 0);
    if (score > bestScore) {
      best = screen;
      bestScore = score;
    }
  }
  return best;
}
/** Keep six known, distinct screens; unknown or repeated IDs fall back to the default for that slot. */
export function normalizeDial(raw: unknown, dm: boolean): string[] {
  const known = new Set(compassScreens(dm).map((s) => s.id));
  const defaults = defaultDial(dm);
  const out: string[] = [];
  for (let i = 0; i < DIAL_SLOTS; i++) {
    const id = Array.isArray(raw) && typeof raw[i] === "string" ? (raw[i] as string) : "";
    const candidate = known.has(id) && !out.includes(id) ? id : defaults.find((d) => !out.includes(d));
    out.push(candidate ?? defaults[i]);
  }
  return out;
}
/** Pin: the screen goes first and the last slot makes room; pinning one already there changes nothing. */
export function pinToDial(slots: string[], id: string, dm: boolean): string[] {
  if (slots.includes(id) || !compassScreens(dm).some((s) => s.id === id)) return slots;
  return normalizeDial([id, ...slots].slice(0, DIAL_SLOTS), dm);
}

// ---- geometry (a 400 × 400 drawing, centre 200,200) ----

/** Radii of the drawing: the die's well, the inner ring, the outer ring and the rim. */
export const COMPASS = { size: 400, well: 80, inner: 133, outerFrom: 138, outerTo: 187, rim: 192 } as const;
/** How far the die must leave the centre to point at an area, and to reach the outer ring. */
export const POINT_AT = 44,
  REACH_OUTER = 124;
/** The die cannot be dragged past this. */
export const DIE_REACH = 166;
/** Degrees each outer-ring screen spans, and how far past the fan's end still counts as its last screen. */
export const FAN_STEP = 30,
  FAN_MARGIN = 24;

const turn = (a: number) => ((a % 360) + 360) % 360;
/** The signed difference a − b, in (−180, 180]. */
export const angleBetween = (a: number, b: number) => {
  const d = turn(a - b);
  return d > 180 ? d - 360 : d;
};
/** The centre angle of area i when there are `count` areas (area 0 is at the top). */
export const areaAngle = (i: number, count: number) => -90 + (i * 360) / count;
/** The area under an angle. */
export function areaAt(angle: number, count: number): number {
  const step = 360 / count;
  return Math.floor(turn(angle + 90 + step / 2) / step) % count;
}
/** The centre angle of screen k of an area's fan. */
export const fanAngle = (areaIndex: number, areaCount: number, k: number, screens: number) =>
  areaAngle(areaIndex, areaCount) + (k - (screens - 1) / 2) * FAN_STEP;
/**
 * The fan screen under an angle. Drifting past either end stays on the nearest screen; swinging
 * well clear of the fan (more than FAN_MARGIN past it) leaves it, so the outer ring never jumps
 * between areas while a thumb wanders.
 */
export function fanAt(angle: number, areaIndex: number, areaCount: number, screens: number): number | "left" {
  const rel = angleBetween(angle, areaAngle(areaIndex, areaCount));
  if (Math.abs(rel) > (screens * FAN_STEP) / 2 + FAN_MARGIN) return "left";
  return Math.max(0, Math.min(screens - 1, Math.round(rel / FAN_STEP + (screens - 1) / 2)));
}

export type DragTarget = { area: number; screen: number } | undefined;
/**
 * Where a dragged die points. `held` is the area the drag was last pointing at: once the die is
 * in the outer ring it keeps that area and picks among its screens. An area with one screen has
 * no fan, so it reports screen 0 wherever the die is.
 */
export function dragTarget(dx: number, dy: number, areas: CompassArea[], held: number | undefined): DragTarget {
  const r = Math.hypot(dx, dy);
  if (r <= POINT_AT) return undefined;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const under = areaAt(angle, areas.length);
  if (r > REACH_OUTER && held !== undefined) {
    const screens = areas[held].screens.length;
    const at = fanAt(angle, held, areas.length, screens);
    if (at !== "left") return { area: held, screen: screens > 1 ? at : 0 };
  }
  // In the inner ring (or after leaving a fan) the die points at an area, not yet at a screen.
  return { area: under, screen: -1 };
}
/** The die's position for a drag, clamped to its reach. */
export function diePosition(dx: number, dy: number) {
  const r = Math.hypot(dx, dy);
  if (r <= DIE_REACH) return { x: dx, y: dy };
  return { x: (dx / r) * DIE_REACH, y: (dy / r) * DIE_REACH };
}

/** Dial: the rotation (degrees) that puts slot k under the pointer at the top. */
export const dialRotation = (slot: number) => (-slot * 360) / DIAL_SLOTS;
/** Dial: the slot under the pointer for a rotation. */
export const dialSlot = (rotation: number) => turn(Math.round((-rotation * DIAL_SLOTS) / 360)) % DIAL_SLOTS;
/** Dial: the slot whose name is at an angle, for a tap on the ring. */
export const dialSlotAt = (angle: number, rotation: number) =>
  turn(Math.round(((angle + 90 - rotation) * DIAL_SLOTS) / 360)) % DIAL_SLOTS;

/** An annular sector's SVG path between two angles. */
export function sectorPath(from: number, to: number, r0: number, r1: number, c = COMPASS.size / 2) {
  const pt = (a: number, r: number) => `${(c + r * Math.cos((a * Math.PI) / 180)).toFixed(2)} ${(c + r * Math.sin((a * Math.PI) / 180)).toFixed(2)}`;
  const large = to - from > 180 ? 1 : 0;
  return `M${pt(from, r1)} A${r1} ${r1} 0 ${large} 1 ${pt(to, r1)} L${pt(to, r0)} A${r0} ${r0} 0 ${large} 0 ${pt(from, r0)}Z`;
}
