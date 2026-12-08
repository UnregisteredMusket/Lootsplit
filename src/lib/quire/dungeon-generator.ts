/**
 * Dungeon and cave map generator (owner, 2026-12-08: no AI, built into Lootsplitter). Seeded and
 * pure: the same settings and seed give the same layout on every device.
 * - "rooms": rectangular rooms placed without overlap, joined in a chain (plus a few loops) by
 *   L-shaped corridors;
 * - "caves": cellular automata (random fill, then smoothing), keeping the largest open region.
 * Each room or cavern gets a short key entry from the original tables below; the screen saves those
 * as DM-only markers on an ordinary map (`map-save`), with a grid of 5-ft squares.
 */
import { pick } from "./names.ts";

export type DungeonStyle = "rooms" | "caves";
export type DungeonInput = { style: DungeonStyle; columns: number; rows: number; rooms: number };
export type DungeonArea = { id: number; x: number; y: number; w: number; h: number; label: string; description: string };
export type Dungeon = {
  columns: number;
  rows: number;
  /** Row-major: 0 rock, 1 floor. */
  floor: Uint8Array;
  areas: DungeonArea[];
  entrance: { x: number; y: number };
};

const PURPOSES = [
  "Guard post",
  "Storeroom",
  "Shrine",
  "Barracks",
  "Collapsed hall",
  "Kitchen",
  "Prison cells",
  "Library",
  "Workshop",
  "Treasury",
  "Flooded chamber",
  "Crypt",
  "Throne room",
  "Well room",
  "Armory",
  "Lair",
];
const DETAILS = [
  "a dice game left mid-throw",
  "claw marks on the walls",
  "a cold fire pit and scattered bones",
  "rotting crates, one with a false bottom",
  "a faded mural of a forgotten king",
  "dripping water and a slick floor",
  "a locked iron chest",
  "fresh footprints in the dust",
  "a smashed statue whose head is missing",
  "a pile of rusted armor",
  "a hidden lever behind a tapestry",
  "a nest of rags and stolen trinkets",
  "an altar stained dark",
  "a chained door that rattles at night",
  "glowing fungus along the ceiling",
  "a narrow crack leading deeper",
];
const CAVERN = ["Echoing cavern", "Fungus grotto", "Underground pool", "Bat roost", "Crystal hollow", "Rockfall", "Narrow gallery", "Bone-strewn den"];

export const DUNGEON_LIMITS = { minSide: 16, maxSide: 80, maxRooms: 30 } as const;

function clampInput(input: DungeonInput): DungeonInput {
  const side = (n: number) => Math.max(DUNGEON_LIMITS.minSide, Math.min(DUNGEON_LIMITS.maxSide, Math.floor(n) || DUNGEON_LIMITS.minSide));
  return {
    style: input.style === "caves" ? "caves" : "rooms",
    columns: side(input.columns),
    rows: side(input.rows),
    rooms: Math.max(2, Math.min(DUNGEON_LIMITS.maxRooms, Math.floor(input.rooms) || 2)),
  };
}

function describe(id: number, label: string, rng: () => number) {
  return { label: `${id}. ${label}`.slice(0, 160), description: `${label}: ${pick(DETAILS, rng)}.` };
}

function rooms(input: DungeonInput, rng: () => number): Dungeon {
  const { columns, rows } = input;
  const floor = new Uint8Array(columns * rows);
  const set = (x: number, y: number) => {
    if (x > 0 && y > 0 && x < columns - 1 && y < rows - 1) floor[y * columns + x] = 1;
  };
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  for (let attempt = 0; attempt < input.rooms * 40 && placed.length < input.rooms; attempt += 1) {
    const w = 3 + Math.floor(rng() * Math.min(8, columns / 4)),
      h = 3 + Math.floor(rng() * Math.min(6, rows / 4));
    const x = 1 + Math.floor(rng() * (columns - w - 2)),
      y = 1 + Math.floor(rng() * (rows - h - 2));
    if (placed.some((r) => x <= r.x + r.w + 1 && r.x <= x + w + 1 && y <= r.y + r.h + 1 && r.y <= y + h + 1)) continue;
    placed.push({ x, y, w, h });
  }
  placed.sort((a, b) => a.x + a.y / 2 - (b.x + b.y / 2));
  for (const r of placed) for (let y = r.y; y < r.y + r.h; y += 1) for (let x = r.x; x < r.x + r.w; x += 1) set(x, y);
  const center = (r: (typeof placed)[number]) => ({ x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) });
  const corridor = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const horizontalFirst = rng() < 0.5;
    const [cx, cy] = horizontalFirst ? [b.x, a.y] : [a.x, b.y];
    for (let x = Math.min(a.x, cx); x <= Math.max(a.x, cx); x += 1) set(x, horizontalFirst ? a.y : cy);
    for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y += 1) set(horizontalFirst ? cx : a.x, y);
    for (let x = Math.min(cx, b.x); x <= Math.max(cx, b.x); x += 1) set(x, b.y);
  };
  for (let i = 1; i < placed.length; i += 1) corridor(center(placed[i - 1]!), center(placed[i]!));
  // A few loops so the dungeon isn't one long line.
  for (let i = 0; i + 2 < placed.length; i += 3) if (rng() < 0.5) corridor(center(placed[i]!), center(placed[i + 2]!));
  const areas = placed.map((r, i) => ({ id: i + 1, ...r, ...describe(i + 1, i === 0 ? "Entrance" : pick(PURPOSES, rng), rng) }));
  return { columns, rows, floor, areas, entrance: center(placed[0] ?? { x: 1, y: 1, w: 1, h: 1 }) };
}

function caves(input: DungeonInput, rng: () => number): Dungeon {
  const { columns, rows } = input;
  let grid = new Uint8Array(columns * rows);
  const inside = (x: number, y: number) => x > 0 && y > 0 && x < columns - 1 && y < rows - 1;
  for (let y = 0; y < rows; y += 1) for (let x = 0; x < columns; x += 1) grid[y * columns + x] = inside(x, y) && rng() < 0.55 ? 1 : 0;
  for (let step = 0; step < 5; step += 1) {
    const next = new Uint8Array(grid.length);
    for (let y = 1; y < rows - 1; y += 1)
      for (let x = 1; x < columns - 1; x += 1) {
        let open = 0;
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (dx || dy) open += grid[(y + dy) * columns + x + dx]!;
        next[y * columns + x] = open >= 5 || (open === 4 && grid[y * columns + x]) ? 1 : 0;
      }
    grid = next;
  }
  // Keep the largest connected region; the rest becomes rock.
  const region = new Int32Array(grid.length).fill(-1);
  const sizes: number[] = [];
  for (let i = 0; i < grid.length; i += 1) {
    if (!grid[i] || region[i] !== -1) continue;
    const id = sizes.length;
    let size = 0;
    const stack = [i];
    region[i] = id;
    while (stack.length) {
      const c = stack.pop()!;
      size += 1;
      const x = c % columns,
        y = Math.floor(c / columns);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
        const n = ny * columns + nx;
        if (inside(nx, ny) && grid[n] && region[n] === -1) {
          region[n] = id;
          stack.push(n);
        }
      }
    }
    sizes.push(size);
  }
  const keep = sizes.indexOf(Math.max(0, ...sizes));
  const floor = new Uint8Array(grid.length);
  for (let i = 0; i < grid.length; i += 1) floor[i] = region[i] === keep && keep >= 0 ? 1 : 0;
  // Caverns: spread-out open points, farthest-first, as key entries.
  const open: number[] = [];
  for (let i = 0; i < floor.length; i += 1) if (floor[i]) open.push(i);
  const chosen: number[] = [];
  if (open.length) chosen.push(open[Math.floor(rng() * open.length)]!);
  const dist = (a: number, b: number) => Math.hypot((a % columns) - (b % columns), Math.floor(a / columns) - Math.floor(b / columns));
  while (chosen.length < Math.min(input.rooms, open.length)) {
    let best = open[0]!,
      bestD = -1;
    for (const c of open) {
      const d = Math.min(...chosen.map((s) => dist(c, s)));
      if (d > bestD) [best, bestD] = [c, d];
    }
    if (bestD < 3) break;
    chosen.push(best);
  }
  const areas = chosen.map((c, i) => ({
    id: i + 1,
    x: c % columns,
    y: Math.floor(c / columns),
    w: 1,
    h: 1,
    ...describe(i + 1, i === 0 ? "Cave mouth" : pick(CAVERN, rng), rng),
  }));
  return { columns, rows, floor, areas, entrance: areas[0] ? { x: areas[0].x, y: areas[0].y } : { x: 1, y: 1 } };
}

export function generateDungeon(input: DungeonInput, rng: () => number): Dungeon {
  const settings = clampInput(input);
  return settings.style === "caves" ? caves(settings, rng) : rooms(settings, rng);
}

/** A key entry's map position, as a fraction of the image (the center of its area). */
export function areaPoint(d: Dungeon, a: DungeonArea): { x: number; y: number } {
  const round = (n: number) => Math.round(n * 10000) / 10000;
  return { x: round((a.x + a.w / 2) / d.columns), y: round((a.y + a.h / 2) / d.rows) };
}

/** Every floor tile reachable from the entrance (a layout check for tests). */
export function reachable(d: Dungeon): number {
  const seen = new Uint8Array(d.floor.length);
  const start = d.entrance.y * d.columns + d.entrance.x;
  if (!d.floor[start]) return 0;
  const stack = [start];
  seen[start] = 1;
  let count = 0;
  while (stack.length) {
    const c = stack.pop()!;
    count += 1;
    const x = c % d.columns,
      y = Math.floor(c / d.columns);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      const n = ny * d.columns + nx;
      if (nx >= 0 && ny >= 0 && nx < d.columns && ny < d.rows && d.floor[n] && !seen[n]) {
        seen[n] = 1;
        stack.push(n);
      }
    }
  }
  return count;
}
