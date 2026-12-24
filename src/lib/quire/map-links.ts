import { connectedMapSchema, mapRecordTypes, type ConnectedMap, type MapRecordReference, type SceneLink } from "./connected-maps-schema.ts";
import { mapReferenceName } from "./connected-maps.ts";
import type { CloudTable } from "./cloud.ts";
import type { CampaignMap } from "./world-schema.ts";

/**
 * One-step map linking and pinning from the map wheel (map review round 1, owner 2026-12-24:
 * "linking one map to another map is done through multiple settings menus and can be cumbersome/
 * confusing. I would suggest using the radial wheel UI or a toolbar"). Pure: each function returns
 * the next maps, which the caller saves with ordinary `map-save` commands. The server validates
 * links, placements and containment as before.
 */

const connectedOf = (map: CampaignMap): ConnectedMap => map.connected ?? connectedMapSchema.parse({});
const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;

/** True when `inner` may be marked as inside `outer` without a containment loop. */
export function canNest(maps: CampaignMap[], outer: CampaignMap, inner: CampaignMap) {
  if (outer.id === inner.id || inner.connected?.parentMapId) return false;
  let at: CampaignMap | undefined = outer;
  const seen = new Set<string>();
  while (at && !seen.has(at.id)) {
    if (at.id === inner.id) return false;
    seen.add(at.id);
    at = maps.find((m) => m.id === at!.connected?.parentMapId);
  }
  return true;
}

export type LinkOptions = {
  /** Door name; defaults to the destination's name. */
  label?: string;
  /** Also put a door back on the destination (the default). */
  twoWay: boolean;
  /** "dm" keeps the door(s) off the players' map. */
  visibility: "party" | "dm";
  /** Mark the destination as inside this map (its parent), when that is allowed. */
  inside?: boolean;
};

/** Where the way back goes when the destination has no door to this map yet: its arrival view, else the middle. */
const returnPoint = (link: SceneLink | undefined) => (link?.entry ? { x: round(link.entry.x), y: round(link.entry.y) } : { x: 0.5, y: 0.5 });

/**
 * Link `from` (at `point`) to `to`. Returns the next copies of the maps that change: `from`
 * always; `to` when a return door is added or it is marked as inside `from`. A destination that
 * already has a door back to `from` keeps it.
 */
export function linkMaps(
  maps: CampaignMap[],
  from: CampaignMap,
  to: CampaignMap,
  point: { x: number; y: number },
  options: LinkOptions,
  newId: () => string = () => crypto.randomUUID(),
): { from: CampaignMap; to?: CampaignMap; returnAdded: boolean } {
  if (from.id === to.id) throw Error("Choose another map to link to.");
  const label = (options.label?.trim() || to.name).slice(0, 160);
  const link: SceneLink = { id: newId(), targetMapId: to.id, label, x: round(point.x), y: round(point.y), visibility: options.visibility };
  const fromConnected = connectedOf(from);
  if (fromConnected.links.length >= 200) throw Error("This map already has 200 doors. Remove one first.");
  const nextFrom: CampaignMap = { ...from, connected: { ...fromConnected, links: [...fromConnected.links, link] } };
  const toConnected = connectedOf(to);
  const hasReturn = toConnected.links.some((l) => l.targetMapId === from.id);
  const addReturn = options.twoWay && !hasReturn && toConnected.links.length < 200;
  const nest = !!options.inside && canNest(maps, from, to);
  if (!addReturn && !nest) return { from: nextFrom, returnAdded: false };
  const back: SceneLink | undefined = addReturn
    ? { id: newId(), targetMapId: from.id, label: from.name.slice(0, 160), ...returnPoint(link), visibility: options.visibility }
    : undefined;
  const nextTo: CampaignMap = {
    ...to,
    connected: {
      ...toConnected,
      ...(nest ? { parentMapId: from.id } : {}),
      links: back ? [...toConnected.links, back] : toConnected.links,
    },
  };
  return { from: nextFrom, to: nextTo, returnAdded: !!back };
}

/** Change one door on a map (destination, name, who sees it, arrival view). */
export function updateLink(map: CampaignMap, linkId: string, patch: Partial<Pick<SceneLink, "targetMapId" | "label" | "visibility" | "x" | "y">> & { entry?: SceneLink["entry"] | null }): CampaignMap {
  const connected = connectedOf(map);
  const current = connected.links.find((l) => l.id === linkId);
  if (!current) throw Error("That door is no longer on this map.");
  const { entry, ...rest } = patch;
  const next: SceneLink = { ...current, ...rest };
  if (entry === null) delete next.entry;
  else if (entry) next.entry = entry;
  if (next.targetMapId === map.id) throw Error("A door can't lead to the map it is on.");
  return { ...map, connected: { ...connected, links: connected.links.map((l) => (l.id === linkId ? next : l)) } };
}

export function removeLink(map: CampaignMap, linkId: string): CampaignMap {
  const connected = connectedOf(map);
  return { ...map, connected: { ...connected, links: connected.links.filter((l) => l.id !== linkId) } };
}

/** Pin a record at a point; a record already on this map moves there (one pin per record). */
export function pinRecord(
  map: CampaignMap,
  record: MapRecordReference,
  point: { x: number; y: number },
  visibility: "party" | "dm",
  newId: () => string = () => crypto.randomUUID(),
): { map: CampaignMap; moved: boolean } {
  const connected = connectedOf(map);
  const same = (r: MapRecordReference) => r.kind === record.kind && r.id === record.id;
  const current = connected.placements.find((p) => same(p.record));
  if (!current && connected.placements.length >= 500) throw Error("This map already has 500 pins. Remove one first.");
  const placement = { ...(current ?? {}), id: current?.id ?? newId(), record, x: round(point.x), y: round(point.y), visibility };
  return {
    map: { ...map, connected: { ...connected, placements: [...connected.placements.filter((p) => !same(p.record)), placement] } },
    moved: !!current,
  };
}

/** Plain group names for the one search (no internal kind names). */
export const RECORD_GROUPS: Record<MapRecordReference["kind"], string> = {
  location: "Places",
  shop: "Shops",
  npc: "NPCs",
  character: "Characters",
  property: "Property",
  listing: "Market listings",
  exchange: "Exchanges",
  facility: "Docks",
  entry: "Journal",
  handout: "Handouts",
};

export type RecordChoice = { kind: MapRecordReference["kind"]; id: string; name: string; group: string; onMap: boolean };

/** Every record a DM can pin, grouped, with the ones already on this map marked. */
export function recordChoices(t: CloudTable, map?: CampaignMap): RecordChoice[] {
  const placed = new Set((map?.connected?.placements ?? []).map((p) => `${p.record.kind}:${p.record.id}`));
  const npcIds = new Set((t.journal?.world?.npcs ?? []).map((n) => n.id));
  const ids: Record<MapRecordReference["kind"], { id: string }[] | undefined> = {
    location: t.journal?.market?.locations,
    shop: t.shops,
    npc: t.journal?.world?.npcs,
    // NPCs' purses are listed once, as NPCs (unless already pinned as a character).
    character: t.purses.filter(
      (p) => p.kind === "character" && ((p.control !== "npc" && !npcIds.has(p.id)) || placed.has(`character:${p.id}`)),
    ),
    property: t.holdings.filter((h) => h.kind === "property" && h.quantity > 0),
    listing: t.listings,
    exchange: t.journal?.tradeEconomy?.exchanges,
    facility: t.journal?.fleet?.facilities,
    entry: t.journal?.entries,
    handout: t.handouts,
  };
  return mapRecordTypes.flatMap((kind) =>
    (ids[kind] ?? []).flatMap((r) => {
      const name = mapReferenceName(t, { kind, id: r.id });
      return name ? [{ kind, id: r.id, name, group: RECORD_GROUPS[kind], onMap: placed.has(`${kind}:${r.id}`) }] : [];
    }),
  );
}

/** Search by name: exact, then starts with, then a word starts with, then contains. */
export function searchRecordChoices(choices: RecordChoice[], query: string, limit = 40) {
  const q = query.trim().toLowerCase();
  if (!q) return choices.slice(0, limit);
  const rank = (name: string) => {
    const n = name.toLowerCase();
    return n === q ? 0 : n.startsWith(q) ? 1 : n.split(/[\s'’-]+/).some((w) => w.startsWith(q)) ? 2 : n.includes(q) ? 3 : 9;
  };
  return choices
    .map((c) => ({ c, r: rank(c.name) }))
    .filter(({ r }) => r < 9)
    .sort((a, b) => a.r - b.r || a.c.name.localeCompare(b.c.name))
    .slice(0, limit)
    .map(({ c }) => c);
}
