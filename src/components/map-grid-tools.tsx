import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { CampaignMap } from "@/lib/quire/world-schema";
import { clampArea, matFit } from "@/lib/table-camera/settings";
import type { SheetArea } from "@/lib/table-camera/propose";

/**
 * Grid tools drawn over the map (owner, 2026-12-24): a marker square the DM sizes to one square
 * of the battle map, from which the grid for the whole map is worked out, and the camera area,
 * the part of the map the table camera watches. Points are fractions of the map image (0–1).
 */
type P = { x: number; y: number };
type MapGrid = NonNullable<CampaignMap["grid"]>;
type Convert = { toScreen: (p: P) => P; toMap: (clientX: number, clientY: number) => P };

/** The grid a square at (x, y) of `size` (fraction of the width) implies for the whole image. */
export function gridFromSquare(square: { x: number; y: number; size: number }, aspect: number, feetPerTile: number, diagonal: MapGrid["diagonal"] = "equal") {
  const sw = square.size,
    sh = square.size * aspect,
    ox = ((square.x % sw) + sw) % sw,
    oy = ((square.y % sh) + sh) % sh,
    columns = Math.floor((1 - ox) / sw + 1e-6),
    rows = Math.floor((1 - oy) / sh + 1e-6);
  return { columns, rows, feetPerTile, diagonal, x: ox, y: oy, width: Math.min(1 - ox, columns * sw), height: Math.min(1 - oy, rows * sh) };
}

/** Pointer drags (one finger) and pinches (two) on an element, reported as map-point changes. */
function useDrag(convert: Convert, on: { move?: (d: P, start: P) => void; pinch?: (scale: number) => void; end?: () => void }) {
  const pointers = useRef(new Map<number, P>()),
    start = useRef<{ points: P[]; gap?: number } | null>(null);
  const gap = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : undefined;
  };
  return {
    onPointerDown(e: ReactPointerEvent) {
      e.stopPropagation();
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      start.current = { points: [...pointers.current.values()], gap: gap() };
    },
    onPointerMove(e: ReactPointerEvent) {
      if (!pointers.current.has(e.pointerId) || !start.current) return;
      e.stopPropagation();
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = gap();
      if (g && start.current.gap) on.pinch?.(g / start.current.gap);
      else if (pointers.current.size === 1) {
        const from = convert.toMap(start.current.points[0].x, start.current.points[0].y),
          to = convert.toMap(e.clientX, e.clientY);
        on.move?.({ x: to.x - from.x, y: to.y - from.y }, from);
      }
    },
    onPointerUp(e: ReactPointerEvent) {
      e.stopPropagation();
      pointers.current.delete(e.pointerId);
      if (!pointers.current.size) {
        start.current = null;
        on.end?.();
      } else start.current = { points: [...pointers.current.values()], gap: gap() };
    },
    onPointerCancel(e: ReactPointerEvent) {
      pointers.current.delete(e.pointerId);
      if (!pointers.current.size) {
        start.current = null;
        on.end?.();
      }
    },
  };
}

/** Lines of a grid over the map, in screen pixels. */
function GridLines({ grid, convert, className }: { grid: Omit<MapGrid, "feetPerTile" | "diagonal">; convert: Convert; className: string }) {
  const lines: Array<[P, P]> = [];
  for (let i = 0; i <= grid.columns; i++) {
    const x = grid.x + (i * grid.width) / grid.columns;
    lines.push([convert.toScreen({ x, y: grid.y }), convert.toScreen({ x, y: grid.y + grid.height })]);
  }
  for (let i = 0; i <= grid.rows; i++) {
    const y = grid.y + (i * grid.height) / grid.rows;
    lines.push([convert.toScreen({ x: grid.x, y }), convert.toScreen({ x: grid.x + grid.width, y })]);
  }
  return (
    <svg className={className} aria-hidden="true">
      {lines.map(([a, b], i) => (
        <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      ))}
    </svg>
  );
}

/**
 * Size from a square: drag the square onto one square of the battle map and resize it by its
 * corner or with two fingers; the grid for the whole map follows as you go.
 */
export function GridSquareTool({
  map,
  aspect,
  imageWidth,
  start,
  convert,
  onApply,
  onCancel,
}: {
  map: CampaignMap;
  /** The image's width ÷ height. */
  aspect: number;
  /** The image's width in pixels, for one-pixel steps and the readout. */
  imageWidth: number;
  start: P;
  convert: Convert;
  onApply: (grid: MapGrid) => void;
  onCancel: () => void;
}) {
  const initial = map.grid ? map.grid.width / map.grid.columns : 1 / 20,
    [square, setSquare] = useState(() => ({ x: start.x - initial / 2, y: start.y - (initial * aspect) / 2, size: initial })),
    [feet, setFeet] = useState(String(map.grid?.feetPerTile ?? 5)),
    base = useRef(square);
  const clampSize = (s: number) => Math.min(0.5, Math.max(4 / imageWidth, s));
  const body = useDrag(convert, {
    move: (d) => setSquare({ ...base.current, x: base.current.x + d.x, y: base.current.y + d.y }),
    pinch: (k) => {
      const size = clampSize(base.current.size * k),
        cx = base.current.x + base.current.size / 2,
        cy = base.current.y + (base.current.size * aspect) / 2;
      setSquare({ size, x: cx - size / 2, y: cy - (size * aspect) / 2 });
    },
    end: () => setSquare((s) => ((base.current = s), s)),
  });
  const corner = useDrag(convert, {
    move: (d) => setSquare({ ...base.current, size: clampSize(base.current.size + Math.max(d.x, d.y / aspect)) }),
    end: () => setSquare((s) => ((base.current = s), s)),
  });
  const set = (next: typeof square) => {
    base.current = next;
    setSquare(next);
  };
  const preview = gridFromSquare(square, aspect, Number(feet) || 5, map.grid?.diagonal),
    tooMany = preview.columns > 200 || preview.rows > 200,
    a = convert.toScreen({ x: square.x, y: square.y }),
    b = convert.toScreen({ x: square.x + square.size, y: square.y + square.size * aspect }),
    px = Math.round(square.size * imageWidth),
    step = 1 / imageWidth;
  return (
    <>
      {!tooMany && <GridLines grid={preview} convert={convert} className="map-grid-tool-lines" />}
      <div
        className="map-grid-square"
        role="slider"
        aria-label="Marker square: drag onto one square of the map; drag its corner or pinch to resize"
        aria-valuenow={px}
        aria-valuetext={`${px} pixels, ${preview.columns} by ${preview.rows} squares`}
        tabIndex={0}
        style={{ left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y }}
        onKeyDown={(e) => {
          const moves: Record<string, () => typeof square> = {
            ArrowLeft: () => ({ ...square, x: square.x - step }),
            ArrowRight: () => ({ ...square, x: square.x + step }),
            ArrowUp: () => ({ ...square, y: square.y - step * aspect }),
            ArrowDown: () => ({ ...square, y: square.y + step * aspect }),
            "+": () => ({ ...square, size: clampSize(square.size + step) }),
            "=": () => ({ ...square, size: clampSize(square.size + step) }),
            "-": () => ({ ...square, size: clampSize(square.size - step) }),
          };
          if (!moves[e.key]) return;
          e.preventDefault();
          e.stopPropagation();
          set(moves[e.key]());
        }}
        {...body}
      >
        <span className="map-grid-square-corner" aria-hidden="true" {...corner} />
      </div>
      <div className="map-grid-tool-bar map-glass" role="group" aria-label="Size from a square">
        <p>
          <b>Size from a square.</b> Fit the square over one square of the map.{" "}
          {tooMany ? "That square is too small: the map would need more than 200 squares across." : `${px} px squares: ${preview.columns} × ${preview.rows} squares over the whole map.`}
        </p>
        <div className="map-grid-tool-row">
          <button type="button" aria-label="Smaller by one pixel" onClick={() => set({ ...square, size: clampSize(square.size - step) })}>
            −
          </button>
          <button type="button" aria-label="Larger by one pixel" onClick={() => set({ ...square, size: clampSize(square.size + step) })}>
            +
          </button>
          <label>
            Feet per square{" "}
            <input inputMode="decimal" value={feet} onChange={(e) => setFeet(e.target.value)} aria-label="Feet per square" />
          </label>
          <button type="button" className="primary" disabled={tooMany || preview.columns < 1 || preview.rows < 1} onClick={() => onApply(preview)}>
            Apply grid
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * Camera area: the part of the map the table camera watches, in whole squares. Drag it, or drag
 * its corner to resize it; it starts at the mat's size.
 */
export function CameraAreaTool({
  grid,
  area: initial,
  mat: initialMat,
  convert,
  onSave,
  onCancel,
}: {
  grid: MapGrid;
  area: SheetArea;
  mat: { columns: number; rows: number };
  convert: Convert;
  onSave: (area: SheetArea, mat: { columns: number; rows: number }) => void;
  onCancel: () => void;
}) {
  const [area, setArea] = useState(initial),
    [mat, setMat] = useState({ columns: String(initialMat.columns), rows: String(initialMat.rows) }),
    base = useRef(area);
  const sq = { w: grid.width / grid.columns, h: grid.height / grid.rows },
    set = (next: SheetArea) => {
      const c = clampArea(next, grid);
      base.current = c;
      setArea(c);
    };
  const body = useDrag(convert, {
    move: (d) => setArea(clampArea({ ...base.current, column: base.current.column + Math.round(d.x / sq.w), row: base.current.row + Math.round(d.y / sq.h) }, grid)),
    end: () => setArea((a) => ((base.current = a), a)),
  });
  const corner = useDrag(convert, {
    move: (d) => setArea(clampArea({ ...base.current, columns: base.current.columns + Math.round(d.x / sq.w), rows: base.current.rows + Math.round(d.y / sq.h) }, grid)),
    end: () => setArea((a) => ((base.current = a), a)),
  });
  const matSize = { columns: Math.max(1, Math.min(200, Math.round(Number(mat.columns) || 1))), rows: Math.max(1, Math.min(200, Math.round(Number(mat.rows) || 1))) },
    fit = matFit(grid, matSize),
    a = convert.toScreen({ x: grid.x + area.column * sq.w, y: grid.y + area.row * sq.h }),
    b = convert.toScreen({ x: grid.x + (area.column + area.columns) * sq.w, y: grid.y + (area.row + area.rows) * sq.h });
  return (
    <>
      <div
        className="map-camera-area"
        role="group"
        aria-label={`Camera area: ${area.columns} by ${area.rows} squares from column ${area.column + 1}, row ${area.row + 1}. Drag to move, drag the corner to resize.`}
        style={{ left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y }}
        {...body}
      >
        <span className="map-camera-area-label">
          Camera · {area.columns} × {area.rows}
        </span>
        <span className="map-grid-square-corner" aria-hidden="true" {...corner} />
      </div>
      <div className="map-grid-tool-bar map-glass" role="group" aria-label="Camera area">
        <p>
          <b>Camera area.</b> The map is {grid.columns} × {grid.rows} squares; your mat is {matSize.columns} × {matSize.rows}.{" "}
          {fit === "fits"
            ? "They match."
            : fit === "map-smaller"
              ? `The map is smaller than the mat: the camera watches only the ${Math.min(grid.columns, matSize.columns)} × ${Math.min(grid.rows, matSize.rows)} squares of the mat the map covers. Line its grid up with that part.`
              : "Drag the box onto the part of the map that is on your table."}
        </p>
        <div className="map-grid-tool-row">
          <label>
            Mat{" "}
            <input inputMode="numeric" aria-label="Mat columns" value={mat.columns} onChange={(e) => setMat((m) => ({ ...m, columns: e.target.value }))} />
          </label>
          <label>
            ×{" "}
            <input inputMode="numeric" aria-label="Mat rows" value={mat.rows} onChange={(e) => setMat((m) => ({ ...m, rows: e.target.value }))} />
          </label>
          <button type="button" onClick={() => set({ ...area, columns: Math.min(grid.columns, matSize.columns), rows: Math.min(grid.rows, matSize.rows) })}>
            Fit to mat
          </button>
          <button type="button" className="primary" onClick={() => onSave(area, matSize)}>
            Save area
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </>
  );
}
