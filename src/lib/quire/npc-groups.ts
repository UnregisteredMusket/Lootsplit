import type { Npc } from "./world-schema.ts";
import { locationLabel, type MarketLocations } from "./shop-locations.ts";

/** How the NPC list is sorted (owner, 2026-12-08). Tags are DM only. */
export type NpcGrouping = "none" | "tag" | "place" | "status";

/**
 * The NPC list's groups, in reading order; `title: null` is the ungrouped list. An NPC with
 * several tags is listed under each. "status": the living first, then each graveyard, then the
 * dead with no graveyard (a graveyard needn't be on a map; this list is where it always shows).
 */
export function groupNpcs(
  npcs: Npc[],
  grouping: NpcGrouping,
  market: MarketLocations,
): { title: string | null; npcs: Npc[] }[] {
  if (grouping === "none") return [{ title: null, npcs }];
  // rank: 0 first, 1 by name, 2 last.
  const groups = new Map<string, { rank: number; title: string; npcs: Npc[] }>();
  const add = (rank: number, title: string, n: Npc) => {
    const g = groups.get(title) ?? { rank, title, npcs: [] };
    g.npcs.push(n);
    groups.set(title, g);
  };
  for (const n of npcs) {
    if (grouping === "tag") {
      if (!n.tags?.length) add(2, "Untagged", n);
      else for (const tag of n.tags) add(1, tag, n);
    } else if (grouping === "place") add(1, locationLabel(market, n.locationId) || "No place", n);
    else if (!n.deceased) add(0, "Living", n);
    else if (n.deceased.graveyardId) add(1, `Graveyard: ${locationLabel(market, n.deceased.graveyardId)}`, n);
    else add(2, "Deceased, no graveyard", n);
  }
  return [...groups.values()]
    .sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title))
    .map(({ title, npcs }) => ({ title, npcs }));
}
