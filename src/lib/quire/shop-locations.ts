import { z } from "zod";
import { artworkSchema } from "./artwork.ts";
import type { Shop } from "./types.ts";

const id = z.string().min(1).max(150);
export const marketLocationSchema = z.object({
  id,
  /**
   * `room` (owner, 2026-12-09: "support rooms"): a room, chamber or site inside any place, including
   * another room (a tavern's attic, a cave's hall, a wreck on a reef). Tabletop protocol 39; older
   * apps read rooms as areas or towns (tabletop-protocol.ts `roomFreeMarket`).
   */
  kind: z.enum(["region", "city", "town", "area", "room"]),
  parentId: id.nullable(),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(4000),
  image: artworkSchema.optional(),
  /**
   * A graveyard (owner, 2026-12-08): deceased NPCs rest here. A place like any other, on a map or
   * only in the list. Older apps drop the field when they read it; their saves keep it.
   */
  graveyard: z.literal(true).optional(),
});
export type MarketLocation = z.infer<typeof marketLocationSchema>;
export const marketLocationsSchema = z
  .object({
    locations: z.array(marketLocationSchema),
    currentLocationId: id.nullable(),
  })
  .superRefine((market, ctx) => {
    const locations = new Map(market.locations.map((location) => [location.id, location]));
    if (locations.size !== market.locations.length)
      ctx.addIssue({ code: "custom", message: "Location IDs must be unique." });
    for (const location of market.locations) {
      const parent = location.parentId ? locations.get(location.parentId) : undefined;
      const valid =
        location.kind === "region"
          ? location.parentId === null
          : location.kind === "room"
            ? !!parent && roomReachesPlace(locations, location)
            : location.kind === "area"
              ? parent?.kind === "city" || parent?.kind === "town"
              : parent?.kind === "region";
      if (!valid)
        ctx.addIssue({
          code: "custom",
          message:
            location.kind === "room"
              ? "Put a room inside a place (or another room), never inside itself."
              : "Choose a region for a city or town, and a city or town for an area.",
        });
    }
    if (market.currentLocationId && !locations.has(market.currentLocationId))
      ctx.addIssue({ code: "custom", message: "The party location no longer exists." });
  });
export type MarketLocations = z.infer<typeof marketLocationsSchema>;
/** Whether a room's chain of parents reaches a region, city, town or area (no room loops). */
function roomReachesPlace(locations: ReadonlyMap<string, { id: string; kind: string; parentId: string | null }>, room: { id: string; parentId: string | null }) {
  const seen = new Set([room.id]);
  for (let at = room.parentId ? locations.get(room.parentId) : undefined; at; at = at.parentId ? locations.get(at.parentId) : undefined) {
    if (seen.has(at.id)) return false;
    if (at.kind !== "room") return true;
    seen.add(at.id);
  }
  return false;
}
export function readMarketLocations(value?: unknown): MarketLocations {
  return value === undefined
    ? { locations: [], currentLocationId: null }
    : marketLocationsSchema.parse(value);
}
export function locationPath(
  market: MarketLocations,
  locationId: string | null | undefined,
): MarketLocation[] {
  const byId = new Map(market.locations.map((location) => [location.id, location]));
  const path: MarketLocation[] = [],
    seen = new Set<string>();
  let location = locationId ? byId.get(locationId) : undefined;
  while (location && !seen.has(location.id)) {
    path.unshift(location);
    seen.add(location.id);
    location = location.parentId ? byId.get(location.parentId) : undefined;
  }
  return path;
}
export function locationLabel(market: MarketLocations, locationId: string | null | undefined) {
  return (
    locationPath(market, locationId)
      .map((location) => location.name)
      .join(" / ") || "Campaignwide"
  );
}
/** A city district shares its city's market; towns, wilderness and unknown places do not. */
export function globalMarketCity(market: MarketLocations): MarketLocation | undefined {
  return locationPath(market, market.currentLocationId).find(
    (location) => location.kind === "city",
  );
}
export function shopAvailableHere(
  shop: Pick<Shop, "locationId">,
  market: MarketLocations,
  travelling = false,
): boolean {
  if (travelling && shop.locationId) return false;
  if (!market.currentLocationId || !shop.locationId) return true;
  return locationPath(market, market.currentLocationId).some(
    (location) => location.id === shop.locationId,
  );
}
export function validateShopLocations(
  shops: Pick<Shop, "locationId">[],
  marketValue?: unknown,
): void {
  const market = readMarketLocations(marketValue);
  const ids = new Set(market.locations.map((location) => location.id));
  if (shops.some((shop) => shop.locationId && !ids.has(shop.locationId)))
    throw Error("A shop refers to a missing location. The current campaign was not changed.");
}
/** Public places follow the party's path; unrelated places stay with the DM. */
export function publicMarketLocations(
  market: MarketLocations,
  ownedLocationIds: string[] = [],
  travelling = false,
): MarketLocations {
  const visible = new Set(
    [market.currentLocationId, ...ownedLocationIds].flatMap((id) =>
      locationPath(market, id).map((location) => location.id),
    ),
  );
  return {
    currentLocationId: market.currentLocationId,
    locations:
      market.currentLocationId || travelling
        ? market.locations.filter((location) => visible.has(location.id))
        : market.locations,
  };
}
