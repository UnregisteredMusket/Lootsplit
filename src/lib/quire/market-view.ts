import type { Shop, StockLine } from "./types.ts";
import { shopAsking } from "./vendors.ts";

/**
 * Read-only helpers for the Market page. Everything here is computed from records the campaign
 * already keeps (docs/FOOTPRINT.md: computed first); nothing is stored.
 */

export type PricePoint = { at: number; percent: number };
type PriceEvent = {
  at: number;
  kind?: string;
  change?: { entity?: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null };
};

/**
 * The inflation level over time, as a percent of list price, from the recorded "Economy rules
 * changed" events. Recorded changes only: before the first one the level is what that change
 * recorded as its "before". Ends at `now` with today's level.
 */
export function priceIndexSeries(events: readonly PriceEvent[], inflationNow: number, now: number): PricePoint[] {
  const percent = (rate: unknown) => (typeof rate === "number" && Number.isFinite(rate) ? Math.round(rate * 100) : null);
  const changes = events
    .filter((e) => e.kind === "prices" && e.change?.entity === "realm")
    .map((e) => ({ at: e.at, before: percent(e.change?.before?.inflation), after: percent(e.change?.after?.inflation) }))
    .filter((c): c is { at: number; before: number | null; after: number } => c.after !== null && c.before !== c.after)
    .sort((a, b) => a.at - b.at);
  const points: PricePoint[] = [];
  for (const change of changes) {
    if (!points.length && change.before !== null) points.push({ at: change.at, percent: change.before });
    points.push({ at: change.at, percent: change.after });
  }
  const today = Math.round(inflationNow * 100);
  points.push({ at: Math.max(now, points[points.length - 1]?.at ?? now), percent: today });
  return points;
}

/** The series from `since` on, starting at the level in force at that moment. */
export function priceIndexWindow(points: readonly PricePoint[], since: number): PricePoint[] {
  const inside = points.filter((p) => p.at >= since);
  const before = [...points].reverse().find((p) => p.at < since);
  return before ? [{ at: since, percent: before.percent }, ...inside] : inside;
}

export type ShopSummary = {
  lines: number;
  soldOut: number;
  units: number;
  /** A merchant purse at zero, or at a fifth or less of its refill amount. */
  purseLow: boolean;
};

export function shopSummary(shop: Shop, stock: readonly StockLine[]): ShopSummary {
  const lines = stock.filter((line) => line.shopId === shop.id);
  const purse = shop.merchantPurse;
  return {
    lines: lines.length,
    soldOut: lines.filter((line) => line.quantity === 0).length,
    units: lines.reduce((n, line) => n + (line.quantity ?? 0), 0),
    purseLow:
      typeof purse === "number" &&
      (purse === 0 || (typeof shop.merchantPurseRefill === "number" && purse * 5 <= shop.merchantPurseRefill)),
  };
}

export type ItemHit = { shop: Shop; line: StockLine; asking: number };

/**
 * Stock lines whose name matches the search, across the given shops, cheapest first. The price is
 * the shop's asking price before a buyer's Charisma, market events and faction standing, which
 * the shop itself applies.
 */
export function itemHits(shops: readonly Shop[], stock: readonly StockLine[], query: string, limit = 12): ItemHit[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const byId = new Map(shops.map((shop) => [shop.id, shop]));
  return stock
    .flatMap((line) => {
      const shop = byId.get(line.shopId);
      return shop && line.name.toLowerCase().includes(needle) ? [{ shop, line, asking: shopAsking(shop, line.copper) }] : [];
    })
    .sort(
      (a, b) =>
        Number(a.line.quantity === 0) - Number(b.line.quantity === 0) ||
        a.asking - b.asking ||
        a.shop.name.localeCompare(b.shop.name),
    )
    .slice(0, limit);
}

export type ShopSort = "name" | "cheapest" | "stock";

/** Shops in the chosen order; pinned shops first. "cheapest" is by the shop's sell rate. */
export function sortShops<T extends Shop>(
  shops: readonly T[],
  stock: readonly StockLine[],
  sort: ShopSort,
  pinned: readonly string[] = [],
): T[] {
  const units = new Map<string, number>();
  if (sort === "stock") for (const shop of shops) units.set(shop.id, shopSummary(shop, stock).lines);
  return [...shops].sort(
    (a, b) =>
      Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)) ||
      (sort === "cheapest"
        ? a.sellRate - b.sellRate
        : sort === "stock"
          ? (units.get(b.id) ?? 0) - (units.get(a.id) ?? 0)
          : 0) ||
      a.name.localeCompare(b.name),
  );
}
