import { z } from "zod";
export const PING_DURATION = 5000;
/** Map signal polling: quick while pings are active, slower when the map is quiet (F6). */
export const PING_POLL_ACTIVE_MS = 1000;
export const PING_POLL_IDLE_MS = 3000;
export const PING_ACTIVE_WINDOW_MS = 10_000;
export function mapSignalPollDelay(lastActivity: number, now: number) {
  return lastActivity > 0 && now - lastActivity < PING_ACTIVE_WINDOW_MS
    ? PING_POLL_ACTIVE_MS
    : PING_POLL_IDLE_MS;
}
export const pingColors = ["red", "amber", "green", "blue", "violet"] as const;
export const mapPingInput = z
  .object({
    id: z.string().uuid(),
    mapId: z.string().min(1).max(160),
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
    color: z.enum(pingColors),
  })
  .strict();
export const mapPingSchema = mapPingInput.extend({
  seatId: z.string().min(1),
  createdAt: z.number().finite(),
  expiresAt: z.number().finite(),
});
export type MapPingInput = z.infer<typeof mapPingInput>;
export type MapPing = z.infer<typeof mapPingSchema>;
export type MapRecord = {
  id: string;
  label: string;
  kind: string;
  point?: { x: number; y: number };
  href?: string;
  reference?: import("./connected-maps-schema.ts").MapRecordReference;
  targetMapId?: string;
  entry?: { x: number; y: number; zoom: number };
  description?: string;
  /** Pin style of an exact placement (Place hub); absent is the round icon. */
  style?: "icon" | "portrait";
  /** Opened from the Here sheet without a pin on the viewed map. */
  detached?: boolean;
  /**
   * Drawn at its place's anchor rather than placed (people, shops, property). Shown only once the
   * map is zoomed in to `APPROXIMATE_PIN_ZOOM` (owner, 2026-12-09), or while its card is open.
   */
  approximate?: boolean;
};
/** Zoom (1 = the whole map fits) at which approximate pins appear. */
export const APPROXIMATE_PIN_ZOOM = 2;
export const mapRecordKinds = [
  "Map",
  "Listing",
  "Exchange",
  "Dock",
  "Journal",
  "Handout",
  "Location",
  "Marker",
  "NPC",
  "Character",
  "Shop",
  "Black market",
  "Property",
  "Post office",
  "Party",
  "Combatant",
  "Ship",
] as const;
/** Group by exact image position and type; each visible type keeps its own icon/count. */
export function groupMapRecords(records: MapRecord[], visible: readonly string[]) {
  const groups = new Map<
    string,
    { point: { x: number; y: number }; kinds: { kind: string; records: MapRecord[] }[] }
  >();
  for (const record of records) {
    if (!record.point || !visible.includes(record.kind)) continue;
    const key = `${record.point.x}:${record.point.y}`;
    let group = groups.get(key);
    if (!group) {
      group = { point: record.point, kinds: [] };
      groups.set(key, group);
    }
    let type = group.kinds.find((type) => type.kind === record.kind);
    if (!type) {
      type = { kind: record.kind, records: [] };
      group.kinds.push(type);
    }
    type.records.push(record);
  }
  return [...groups.entries()].map(([id, group]) => ({ id, ...group }));
}
