/**
 * Map builder documents (owner, 2026-12-24: "Build an in-house map builder/ editor for
 * Lootsplitter. Take inspiration from inkarnate and roll20"; both battle and world maps at once;
 * art drawn by Lootsplitter plus free open-licence packs; the layers saved with the map so it can
 * be reopened). A build is a small vector document: painted terrain, filled areas, paths, stamps,
 * walls and doors, and labels. The picture players see is drawn from it and saved as the map's
 * image; walls, doors, windows and light-giving stamps also become the map's own walls and lights.
 *
 * Coordinates are whole picture pixels at full size (`width × height`); a battle map's squares are
 * `cell` pixels. Pure; no DOM.
 */
import { z } from "zod";

export const MAP_BUILD_VERSION = 1;
/** One build's limit, and all builds together (docs/FOOTPRINT.md: within 10% of the live cap). */
export const MAX_BUILD_BYTES = 300_000;
export const MAX_BUILDS_BYTES = 1_200_000;

export const TEXTURES = [
  // Battle maps
  "stone-floor",
  "flagstones",
  "cobbles",
  "wood-planks",
  "dirt",
  "grass",
  "sand",
  "water",
  "deep-water",
  "lava",
  "snow",
  "cave-rock",
  "marble",
  "carpet",
  // World and region maps
  "ocean",
  "parchment",
  "grassland",
  "forest-floor",
  "desert",
  "tundra",
  "swamp",
  "highland",
] as const;
export type TextureId = (typeof TEXTURES)[number];
export const PATH_STYLES = ["river", "road", "trail", "cliff", "border"] as const;
export const WALL_KINDS = ["wall", "door", "window", "secret-door"] as const;
export const TEXT_STYLES = ["title", "label", "note"] as const;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,24}$/);
const coord = z.number().int().min(-20000).max(20000);
const points = (min: number, max: number) =>
  z
    .array(coord)
    .min(min)
    .max(max)
    .refine((p) => p.length % 2 === 0, "Points come in pairs.");
const tex = z.enum(TEXTURES);

export const buildItemSchema = z.discriminatedUnion("t", [
  /** A brush stroke of terrain (or, with `erase`, back to the base). */
  z.object({ id, t: z.literal("paint"), tex, w: z.number().int().min(1).max(2000), pts: points(2, 8000), erase: z.boolean().optional() }).strict(),
  /** A filled shape: a room's floor, a lake, a landmass. `rough` frays the edge (0 straight – 3 wild); `outline` draws a wall edge round it. */
  z
    .object({
      id,
      t: z.literal("area"),
      tex,
      pts: points(6, 8000),
      rough: z.number().int().min(0).max(3).optional(),
      outline: z.boolean().optional(),
    })
    .strict(),
  /** A river, road, trail, cliff or border line. */
  z.object({ id, t: z.literal("path"), style: z.enum(PATH_STYLES), w: z.number().int().min(1).max(400), pts: points(4, 4000) }).strict(),
  /** A stamp from the library (stamps.ts): position, turn in degrees, size in percent. */
  z
    .object({
      id,
      t: z.literal("stamp"),
      s: z.string().regex(/^[a-z0-9:-]{1,60}$/),
      x: coord,
      y: coord,
      r: z.number().int().min(-360).max(360).optional(),
      k: z.number().int().min(10).max(2000).optional(),
      flip: z.boolean().optional(),
    })
    .strict(),
  /** A wall, door, window or secret door (drawn as wall in the picture), from one end to the other. */
  z.object({ id, t: z.literal("wall"), kind: z.enum(WALL_KINDS), pts: points(4, 4) }).strict(),
  /** A label. */
  z
    .object({
      id,
      t: z.literal("text"),
      x: coord,
      y: coord,
      text: z.string().trim().min(1).max(120),
      size: z.number().int().min(6).max(400),
      style: z.enum(TEXT_STYLES),
      r: z.number().int().min(-360).max(360).optional(),
    })
    .strict(),
]);
export type BuildItem = z.infer<typeof buildItemSchema>;

export const mapBuildSchema = z
  .object({
    v: z.literal(MAP_BUILD_VERSION),
    kind: z.enum(["battle", "world"]),
    width: z.number().int().min(64).max(8000),
    height: z.number().int().min(64).max(8000),
    /** Battle maps: pixels per square; the map's grid follows it. */
    cell: z.number().int().min(16).max(400).optional(),
    feetPerTile: z.number().positive().max(10000).optional(),
    base: tex,
    /** Seeds the drawn textures, so a build always looks the same. */
    seed: z.number().int().min(0).max(2 ** 31 - 1),
    /** Draw the grid into the picture (battle maps). */
    gridInPicture: z.boolean().optional(),
    items: z.array(buildItemSchema).max(4000),
  })
  .strict();
export type MapBuild = z.infer<typeof mapBuildSchema>;

/** The layer an item draws on, bottom to top. */
export const LAYERS = ["ground", "paths", "objects", "walls", "labels"] as const;
export type Layer = (typeof LAYERS)[number];
export const layerOf = (item: BuildItem): Layer =>
  item.t === "paint" || item.t === "area" ? "ground" : item.t === "path" ? "paths" : item.t === "stamp" ? "objects" : item.t === "wall" ? "walls" : "labels";

export const buildBytes = (build: MapBuild) => new TextEncoder().encode(JSON.stringify(build)).length;

/** A new, empty build. Battle maps are `columns × rows` squares of `cell` pixels. */
export function newBuild(
  options:
    | { kind: "battle"; columns: number; rows: number; cell?: number; feetPerTile?: number; base?: TextureId; seed?: number }
    | { kind: "world"; width: number; height: number; base?: TextureId; seed?: number },
): MapBuild {
  const seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
  if (options.kind === "battle") {
    const cell = options.cell ?? 70;
    return {
      v: MAP_BUILD_VERSION,
      kind: "battle",
      width: options.columns * cell,
      height: options.rows * cell,
      cell,
      feetPerTile: options.feetPerTile ?? 5,
      base: options.base ?? "cave-rock",
      seed,
      items: [],
    };
  }
  return { v: MAP_BUILD_VERSION, kind: "world", width: options.width, height: options.height, base: options.base ?? "ocean", seed, items: [] };
}

/** Short ids for new items (unique within a build). */
export function itemId(build: Pick<MapBuild, "items">) {
  const taken = new Set(build.items.map((i) => i.id));
  for (;;) {
    const next = Math.random().toString(36).slice(2, 10);
    if (!taken.has(next)) return next;
  }
}

/** Fewer points for the same line (Ramer–Douglas–Peucker), so strokes stay small. */
export function simplify(flat: readonly number[], tolerance: number): number[] {
  const n = flat.length / 2;
  if (n <= 2) return flat.map(Math.round);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = flat[a * 2],
      ay = flat[a * 2 + 1],
      bx = flat[b * 2],
      by = flat[b * 2 + 1],
      len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1,
      at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - flat[i * 2 + 1]) - (ax - flat[i * 2]) * (by - ay)) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tolerance && at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(Math.round(flat[i * 2]), Math.round(flat[i * 2 + 1]));
  return out;
}

/** Snap to the nearest square corner (battle maps). */
export const snapCorner = (build: MapBuild, x: number, y: number) =>
  build.cell ? { x: Math.round(x / build.cell) * build.cell, y: Math.round(y / build.cell) * build.cell } : { x: Math.round(x), y: Math.round(y) };

/**
 * A room: floor for the squares between two corners, and a wall along each side. Walls are kept
 * separate from the floor so doors can replace pieces of them.
 */
export function roomItems(build: MapBuild, a: { x: number; y: number }, b: { x: number; y: number }, tex: TextureId): BuildItem[] {
  const p = snapCorner(build, Math.min(a.x, b.x), Math.min(a.y, b.y)),
    q = snapCorner(build, Math.max(a.x, b.x), Math.max(a.y, b.y));
  if (q.x - p.x < 1 || q.y - p.y < 1) return [];
  const used = { items: [...build.items] },
    next = () => {
      const i = itemId(used);
      used.items.push({ id: i } as BuildItem);
      return i;
    };
  const sides: Array<[number, number, number, number]> = [
    [p.x, p.y, q.x, p.y],
    [q.x, p.y, q.x, q.y],
    [q.x, q.y, p.x, q.y],
    [p.x, q.y, p.x, p.y],
  ];
  return [
    { id: next(), t: "area", tex, pts: [p.x, p.y, q.x, p.y, q.x, q.y, p.x, q.y] },
    ...sides.map((pts): BuildItem => ({ id: next(), t: "wall", kind: "wall", pts })),
  ];
}

/** Rough bounding box of an item, for picking and selection. */
export function itemBounds(item: BuildItem, stampSize = 70): { x0: number; y0: number; x1: number; y1: number } {
  if (item.t === "stamp") {
    const s = ((item.k ?? 100) / 100) * stampSize;
    return { x0: item.x - s / 2, y0: item.y - s / 2, x1: item.x + s / 2, y1: item.y + s / 2 };
  }
  if (item.t === "text") {
    const w = item.text.length * item.size * 0.55;
    return { x0: item.x - w / 2, y0: item.y - item.size * 0.6, x1: item.x + w / 2, y1: item.y + item.size * 0.6 };
  }
  const pts = item.pts,
    pad = item.t === "paint" || item.t === "path" ? item.w / 2 : item.t === "wall" ? 8 : 0;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]);
    x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]);
    y1 = Math.max(y1, pts[i + 1]);
  }
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}

function nearSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax,
    dy = by - ay,
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function insidePolygon(px: number, py: number, pts: readonly number[]) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i],
      yi = pts[i + 1],
      xj = pts[j],
      yj = pts[j + 1];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The topmost item under a point (labels first, ground last), within `slop` pixels. */
export function hitItem(build: MapBuild, x: number, y: number, slop: number, stampSize = 70, layers: readonly Layer[] = LAYERS): BuildItem | undefined {
  const order = [...LAYERS].reverse().filter((l) => layers.includes(l));
  for (const layer of order)
    for (let i = build.items.length - 1; i >= 0; i--) {
      const item = build.items[i];
      if (layerOf(item) !== layer) continue;
      if (item.t === "stamp" || item.t === "text") {
        const b = itemBounds(item, stampSize);
        if (x >= b.x0 - slop && x <= b.x1 + slop && y >= b.y0 - slop && y <= b.y1 + slop) return item;
      } else if (item.t === "area") {
        if (insidePolygon(x, y, item.pts)) return item;
      } else {
        const width = item.t === "wall" ? 6 : item.w / 2;
        for (let p = 0; p + 3 < item.pts.length; p += 2)
          if (nearSegment(x, y, item.pts[p], item.pts[p + 1], item.pts[p + 2], item.pts[p + 3]) <= width + slop) return item;
        if (item.pts.length === 2 && Math.hypot(x - item.pts[0], y - item.pts[1]) <= width + slop) return item;
      }
    }
  return undefined;
}

/** Moves an item by (dx, dy). */
export function moveItem(item: BuildItem, dx: number, dy: number): BuildItem {
  dx = Math.round(dx);
  dy = Math.round(dy);
  if (item.t === "stamp" || item.t === "text") return { ...item, x: item.x + dx, y: item.y + dy };
  return { ...item, pts: item.pts.map((v, i) => v + (i % 2 ? dy : dx)) } as BuildItem;
}
