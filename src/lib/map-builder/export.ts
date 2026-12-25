/**
 * What a build gives the map besides its picture: the grid (battle maps), walls, doors and
 * windows as the map's own walls (fog, vision, movement), and light-giving stamps as lights.
 * Builder-made walls and lights have ids starting `build-`, so saving again replaces only those
 * and keeps anything the DM drew on the map itself. Pure; no DOM.
 */
import type { MapBuild } from "./document.ts";
import { stampInfo } from "./stamp-catalog.ts";

export const BUILD_PREFIX = "build-";
/** Warm firelight, written as the map light schema's six-digit colour. */
const FIRELIGHT = "#" + [255, 179, 71].map((v) => v.toString(16).padStart(2, "0")).join("");

type Point = { x: number; y: number };
export type BuildWall = { id: string; a: Point; b: Point; kind: "wall" | "door" | "window" | "secret-door"; open: boolean; blocksSight: boolean; blocksMovement: boolean };
export type BuildLight = { id: string; at: Point; radiusFeet: number; color: string; visible: boolean };

export function buildGrid(build: MapBuild) {
  if (build.kind !== "battle" || !build.cell) return undefined;
  const columns = Math.round(build.width / build.cell),
    rows = Math.round(build.height / build.cell);
  return { columns, rows, feetPerTile: build.feetPerTile ?? 5, diagonal: "alternating" as const, x: 0, y: 0, width: (columns * build.cell) / build.width, height: (rows * build.cell) / build.height };
}

const at = (build: MapBuild, x: number, y: number): Point => ({
  x: Math.min(1, Math.max(0, Math.round((x / build.width) * 1e6) / 1e6)),
  y: Math.min(1, Math.max(0, Math.round((y / build.height) * 1e6) / 1e6)),
});

export function buildWalls(build: MapBuild): BuildWall[] {
  return build.items.flatMap((item): BuildWall[] => {
    if (item.t !== "wall") return [];
    const [x1, y1, x2, y2] = item.pts;
    if (x1 === x2 && y1 === y2) return [];
    return [
      {
        id: BUILD_PREFIX + item.id,
        a: at(build, x1, y1),
        b: at(build, x2, y2),
        kind: item.kind,
        open: false,
        // Windows let sight through but not people; walls, doors and secret doors block both.
        blocksSight: item.kind !== "window",
        blocksMovement: true,
      },
    ];
  });
}

/** Lights from torch, campfire, brazier and candle stamps (bright radius in feet, warm firelight). */
export function buildLights(build: MapBuild): BuildLight[] {
  return build.items.flatMap((item): BuildLight[] => {
    if (item.t !== "stamp") return [];
    const light = stampInfo(item.s)?.light;
    if (!light) return [];
    return [{ id: BUILD_PREFIX + item.id, at: at(build, item.x, item.y), radiusFeet: light, color: FIRELIGHT, visible: true }];
  });
}

/** The map's walls and lights after a save: the DM's own kept, the builder's replaced. */
export function mergeBuilt<T extends { id: string }>(current: readonly T[] | undefined, built: readonly T[]): T[] {
  // A door opened, or a light turned off, on the map keeps that state when the builder saves
  // again (map review round 4): the builder owns where they are, the table owns open or lit.
  const before = new Map((current ?? []).filter((w) => w.id.startsWith(BUILD_PREFIX)).map((w) => [w.id, w]));
  const kept = built.map((next) => {
    const old = before.get(next.id) as (T & { kind?: string; open?: boolean; visible?: boolean }) | undefined;
    if (!old) return next;
    const n = next as T & { kind?: string; open?: boolean; visible?: boolean };
    if ("open" in n && old.kind === n.kind && typeof old.open === "boolean") return { ...next, open: old.open };
    if ("visible" in n && typeof old.visible === "boolean") return { ...next, visible: old.visible };
    return next;
  });
  return [...(current ?? []).filter((w) => !w.id.startsWith(BUILD_PREFIX)), ...kept];
}
