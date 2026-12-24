/**
 * Table camera settings, kept on this device per map (docs/FOOTPRINT.md: device first; the
 * camera is owner-only and its line-up belongs to the camera on this table, not the campaign).
 * Photos are never stored.
 */
import type { Mesh } from "./mesh.ts";
import type { SheetArea } from "./propose.ts";

export type CameraSettings = {
  /** The physical mat in squares (the owner's sheet: about 5 × 2 ft of 1-inch squares). */
  mat: { columns: number; rows: number };
  /** The part of the map the camera watches, in map squares. */
  area: SheetArea;
  /** The grid line-up, as fractions of the picture; `columns × rows` match the area. */
  mesh?: Mesh;
  sensitivity: number;
};

export const DEFAULT_MAT = { columns: 60, rows: 24 } as const;
const KEY = "lootsplit.table-camera.v1.";

/** The camera area for a map: the mat's size at the top-left, never larger than the map. */
export function defaultArea(grid: { columns: number; rows: number }, mat: { columns: number; rows: number } = DEFAULT_MAT): SheetArea {
  return { column: 0, row: 0, columns: Math.min(grid.columns, mat.columns), rows: Math.min(grid.rows, mat.rows) };
}

/** Keeps an area inside the map and at least one square. */
export function clampArea(area: SheetArea, grid: { columns: number; rows: number }): SheetArea {
  const columns = Math.max(1, Math.min(grid.columns, Math.round(area.columns))),
    rows = Math.max(1, Math.min(grid.rows, Math.round(area.rows)));
  return {
    columns,
    rows,
    column: Math.max(0, Math.min(grid.columns - columns, Math.round(area.column))),
    row: Math.max(0, Math.min(grid.rows - rows, Math.round(area.row))),
  };
}

/** How the map compares with the mat: "fits", or which way it is bigger or smaller. */
export function matFit(grid: { columns: number; rows: number }, mat: { columns: number; rows: number }) {
  const wider = grid.columns > mat.columns || grid.rows > mat.rows,
    smaller = grid.columns < mat.columns || grid.rows < mat.rows;
  return wider && smaller ? "mixed" : wider ? "map-bigger" : smaller ? "map-smaller" : "fits";
}

export function readCameraSettings(mapId: string, grid: { columns: number; rows: number }): CameraSettings {
  let stored: Partial<CameraSettings> = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY + mapId) ?? "{}") ?? {};
  } catch {
    stored = {};
  }
  const mat =
    stored.mat && stored.mat.columns >= 1 && stored.mat.rows >= 1
      ? { columns: Math.min(200, Math.round(stored.mat.columns)), rows: Math.min(200, Math.round(stored.mat.rows)) }
      : { ...DEFAULT_MAT };
  const area = stored.area ? clampArea(stored.area, grid) : defaultArea(grid, mat),
    mesh =
      stored.mesh &&
      stored.mesh.columns === area.columns &&
      stored.mesh.rows === area.rows &&
      Array.isArray(stored.mesh.points) &&
      stored.mesh.points.length === (area.columns + 1) * (area.rows + 1)
        ? stored.mesh
        : undefined;
  return { mat, area, mesh, sensitivity: typeof stored.sensitivity === "number" ? stored.sensitivity : 0.5 };
}

export function saveCameraSettings(mapId: string, settings: CameraSettings) {
  try {
    localStorage.setItem(KEY + mapId, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent("lootsplit:table-camera", { detail: mapId }));
  } catch {
    // Storage full or blocked: the line-up lasts for this visit only.
  }
}
