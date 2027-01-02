import type { Shop } from "./types.ts";
import { locationLabel, type MarketLocations } from "./shop-locations.ts";

/**
 * Market settings › Every shop. Restock, Open all and Close all reach every shop the party can
 * use: shops at its place, at the places round it, campaign-wide shops and, while the party is
 * split into groups, the shops each group can reach. The heading named one town and the
 * confirmation gave a count only (desktop review A03), so a shop in another town could be closed
 * unseen. These lines name each shop with its place, and the schedules a manual change turns off.
 */
export type EveryShopLine = { id: string; name: string; place: string; scheduled: boolean; closed: boolean };

export function everyShopLines(shops: Pick<Shop, "id" | "name" | "locationId" | "schedule" | "closed">[], market: MarketLocations): EveryShopLine[] {
  return shops
    .map((shop) => ({ id: shop.id, name: shop.name, place: locationLabel(market, shop.locationId), scheduled: !!shop.schedule, closed: !!shop.closed }))
    .sort((a, b) => a.place.localeCompare(b.place) || a.name.localeCompare(b.name));
}

/** "Dock Ward 2 · Gullhaven 1 · Campaignwide 1": how many of the shops sit in each place, by place. */
export function everyShopPlaces(lines: EveryShopLine[]): string {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line.place, (counts.get(line.place) ?? 0) + 1);
  return [...counts].map(([place, n]) => `${place} ${n}`).join(" · ");
}

/** The shops whose schedule a manual Open all or Close all would turn off: scheduled and about to change. */
export const schedulesTurnedOff = (lines: EveryShopLine[], closed: boolean) => lines.filter((l) => l.scheduled && l.closed !== closed);
