/**
 * The desktop frame: the classic layout, or "Steward's Desk" (Concept A of the owner's desktop
 * design review, 2027-01-02: "build "concept A""; project doc
 * claude/CLAIM-compass-chat-desktop-concept-a.md).
 *
 * Steward's Desk is a frame for a computer only: a rail with the seven main screens one to a row
 * and the other screens in four groups, and a top bar with Search in words. It is a per-device
 * switch that starts off: the classic layout stays what everyone gets until the owner says to
 * change the default. A screen narrower than the desktop line never gets it, whatever the switch
 * says, and the compass rule (compass-prefs.ts, `compassLayout`) is untouched by it.
 *
 * Every choice of frame goes through `deskFrame`; reading `stewardDesk` anywhere else is refused
 * by desk-frame-guard.test.ts. Nothing here decides what a seat may open: every row is an existing
 * route that does its own permission checks.
 */
import { ENCOUNTER_HREF, PLACES_HREF, SERVICES_HREF, SHIPS_HREF } from "./compass.ts";
import { featureTitle, type Feature } from "./feature-navigation.ts";

export type DeskFramePrefs = {
  /** Steward's Desk layout on a computer. Per person, on this device. Off is the classic layout. */
  stewardDesk: boolean;
};
export const DEFAULT_DESK_FRAME_PREFS: DeskFramePrefs = { stewardDesk: false };
/** A saved value that is missing or not understood is off. */
export function deskFramePrefsFrom(input: Partial<Record<keyof DeskFramePrefs, unknown>> | null | undefined): DeskFramePrefs {
  return { stewardDesk: input?.stewardDesk === true };
}

export type DeskFrame = "classic" | "steward";
/**
 * The frame this screen uses. `wide` is the app's desktop breakpoint (1024 px and wider, where
 * the sidebar replaces the bottom tab bar): narrower screens keep their own layout always.
 */
export function deskFrame(prefs: Pick<DeskFramePrefs, "stewardDesk">, wide: boolean): DeskFrame {
  return wide && prefs.stewardDesk ? "steward" : "classic";
}

/** The concept's starting sizes, in CSS pixels (styles: src/components/steward/steward.css). */
export const STEWARD_RAIL_WIDTH = 230;
export const STEWARD_BAR_HEIGHT = 72;

export type StewardLink = { id: string; label: string; href: string };
export type StewardGroupId = "world" | "trade" | "records" | "table";
export type StewardGroup = { id: StewardGroupId; label: string; icon: string; links: StewardLink[] };

const feature = (id: Feature, dm: boolean): StewardLink => ({ id, label: featureTitle(id, dm), href: `/features/${id}` });
const link = (id: string, label: string, href: string): StewardLink => ({ id, label, href });

/**
 * The four groups under the seven main screens, for a seat. Every link of the classic sidebar
 * that is not one of the seven has exactly one row here (desk-frame.test.ts compares the two), so
 * switching the frame hides nothing. Labels are the screens' current names.
 */
export function stewardGroups(dm: boolean): StewardGroup[] {
  return dm
    ? [
        {
          id: "world",
          label: "World",
          icon: "Bestiary",
          links: [feature("npcs", true), feature("factions", true), feature("properties", true), link("ships", "Ships", SHIPS_HREF), link("places", "Places", PLACES_HREF)],
        },
        {
          id: "trade",
          label: "Trade",
          icon: "Treasury",
          links: [feature("economy", true), feature("trading", true), feature("bank", true), feature("financial", true), feature("shops", true)],
        },
        { id: "records", label: "Records", icon: "scroll", links: [feature("review", true), feature("reports", true), feature("journal", true)] },
        {
          id: "table",
          label: "Table",
          icon: "Dice",
          links: [
            feature("time", true),
            feature("downtime", true),
            feature("music", true),
            feature("visibility", true),
            link("campaign", "Campaign", "/share"),
            link("display", "Player display", "/player-display"),
          ],
        },
      ]
    : [
        {
          id: "world",
          label: "World",
          icon: "Bestiary",
          links: [feature("npcs", false), feature("factions", false), feature("properties", false), link("ships", "Ships", SHIPS_HREF), link("services", "Services", SERVICES_HREF)],
        },
        { id: "trade", label: "Trade", icon: "Treasury", links: [feature("economy", false), feature("trading", false), feature("bank", false), feature("finances", false)] },
        { id: "records", label: "Records", icon: "scroll", links: [feature("journal", false), link("favorites", "Favorites", "/favorites")] },
        { id: "table", label: "Table", icon: "Dice", links: [link("encounter", "Encounter", ENCOUNTER_HREF), feature("downtime", false)] },
      ];
}

/** Where the app is: the parts of a location a row can be matched against. */
export type StewardLocation = { pathname: string; search: Record<string, unknown>; hash: string };

const BASE = "https://lootsplit.invalid";
/** How closely a row's address matches the location: 0 for no match, higher for a closer one. */
function closeness(href: string, at: StewardLocation): number {
  const url = new URL(href, BASE);
  if (url.pathname !== at.pathname) return 0;
  let score = 1;
  for (const [key, value] of url.searchParams) {
    if (String(at.search[key] ?? "") !== value) return 0;
    score++;
  }
  if (url.hash) {
    if (url.hash.slice(1) !== at.hash.replace(/^#/, "")) return 0;
    score++;
  }
  return score;
}

/**
 * The one group row that is the current screen, if any: the closest match, so Ships (Property
 * Management with #ships) is current on its own address and Property Management everywhere else
 * on that screen. The shell highlights this row instead of a main screen, never both.
 */
export function stewardCurrent(groups: StewardGroup[], at: StewardLocation): { group: StewardGroupId; link: StewardLink } | undefined {
  let best: { group: StewardGroupId; link: StewardLink; score: number } | undefined;
  for (const group of groups)
    for (const row of group.links) {
      const score = closeness(row.href, at);
      if (score > (best?.score ?? 0)) best = { group: group.id, link: row, score };
    }
  return best && { group: best.group, link: best.link };
}

/** The groups a person left open, kept on this device; unknown ids are dropped. */
export const STEWARD_GROUPS_KEY = "lootsplit.steward.groups.v1";
const GROUP_IDS: StewardGroupId[] = ["world", "trade", "records", "table"];
export function openGroupsFrom(raw: string | null | undefined): StewardGroupId[] {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? GROUP_IDS.filter((id) => parsed.includes(id)) : [];
  } catch {
    return [];
  }
}
