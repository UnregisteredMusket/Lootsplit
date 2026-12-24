/**
 * Table camera: the grid as seen by the camera, one photo point per grid crossing (owner,
 * 2026-12-24: "taking an image of the map is always going to warp with the actual lines,
 * especially from a distance. Add a feature to scan the picture for grid lines and auto match
 * with the image"). A four-corner perspective can't follow a lens that bends lines or a sheet
 * that isn't flat, so the grid is kept as a mesh of crossings that can each move a little.
 * Points are stored as fractions of the picture's width and height, so a line-up made on the
 * live camera fits every photo taken from it whatever its resolution. Pure; no DOM.
 */
import { homography, project, type Pixels, type Point } from "./homography.ts";

export type Mesh = {
  columns: number;
  rows: number;
  /** (columns + 1) × (rows + 1) crossings, row by row, as fractions of the picture (0–1). */
  points: Point[];
};

export const meshIndex = (mesh: { columns: number }, column: number, row: number) => row * (mesh.columns + 1) + column;

/** The mesh of a flat grid seen in perspective: its four outer corners, clockwise from top-left. */
export function meshFromQuad(quad: readonly Point[], columns: number, rows: number): Mesh {
  const h = homography(
      [
        { x: 0, y: 0 },
        { x: columns, y: 0 },
        { x: columns, y: rows },
        { x: 0, y: rows },
      ],
      quad,
    ),
    points: Point[] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) points.push(project(h, { x: c, y: r }));
  return { columns, rows, points };
}

/** The four outer corners, clockwise from top-left. */
export function meshCorners(mesh: Mesh): Point[] {
  const { columns: c, rows: r, points } = mesh;
  return [points[meshIndex(mesh, 0, 0)], points[meshIndex(mesh, c, 0)], points[meshIndex(mesh, c, r)], points[meshIndex(mesh, 0, r)]];
}

/** A mesh in picture pixels (`scale` 1 / width) or back to fractions. */
export const scaleMesh = (mesh: Mesh, sx: number, sy: number): Mesh => ({
  ...mesh,
  points: mesh.points.map((p) => ({ x: p.x * sx, y: p.y * sy })),
});

/** Moves, turns and resizes the whole mesh about `centre` (the two-finger gesture). */
export function similarity(mesh: Mesh, centre: Point, move: Point, scale: number, angle: number): Mesh {
  const cos = Math.cos(angle) * scale,
    sin = Math.sin(angle) * scale;
  return {
    ...mesh,
    points: mesh.points.map((p) => {
      const x = p.x - centre.x,
        y = p.y - centre.y;
      return { x: centre.x + move.x + x * cos - y * sin, y: centre.y + move.y + x * sin + y * cos };
    }),
  };
}

/** Centre of the mesh's outer corners. */
export function meshCentre(mesh: Mesh): Point {
  const c = meshCorners(mesh);
  return { x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4 };
}

/** Where a point inside square (column, row) at (u, v) ∈ [0, 1]² lies in the picture. */
export function meshPoint(mesh: Mesh, column: number, row: number, u: number, v: number): Point {
  const p = mesh.points,
    a = p[meshIndex(mesh, column, row)],
    b = p[meshIndex(mesh, column + 1, row)],
    c = p[meshIndex(mesh, column + 1, row + 1)],
    d = p[meshIndex(mesh, column, row + 1)];
  return {
    x: (1 - v) * ((1 - u) * a.x + u * b.x) + v * ((1 - u) * d.x + u * c.x),
    y: (1 - v) * ((1 - u) * a.y + u * b.y) + v * ((1 - u) * d.y + u * c.y),
  };
}

function sample(photo: Pixels, x: number, y: number, out: Uint8ClampedArray, o: number) {
  const { data, width: pw, height: ph } = photo,
    sx = Math.min(Math.max(x - 0.5, 0), pw - 1),
    sy = Math.min(Math.max(y - 0.5, 0), ph - 1),
    x0 = Math.floor(sx),
    y0 = Math.floor(sy),
    x1 = Math.min(x0 + 1, pw - 1),
    y1 = Math.min(y0 + 1, ph - 1),
    fx = sx - x0,
    fy = sy - y0;
  for (let c = 0; c < 4; c++) {
    const top = data[(y0 * pw + x0) * 4 + c] * (1 - fx) + data[(y0 * pw + x1) * 4 + c] * fx,
      bottom = data[(y1 * pw + x0) * 4 + c] * (1 - fx) + data[(y1 * pw + x1) * 4 + c] * fx;
    out[o + c] = top * (1 - fy) + bottom * fy;
  }
}

/**
 * The straightened, top-down picture: `columns × rows` squares of `cell` pixels, each square
 * filled from its own four crossings in the photo (`mesh` in photo pixels).
 */
export function straightenMesh(photo: Pixels, mesh: Mesh, cell: number): Pixels {
  const width = mesh.columns * cell,
    height = mesh.rows * cell,
    out = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < mesh.rows; row++)
    for (let column = 0; column < mesh.columns; column++)
      for (let y = 0; y < cell; y++)
        for (let x = 0; x < cell; x++) {
          const p = meshPoint(mesh, column, row, (x + 0.5) / cell, (y + 0.5) / cell);
          sample(photo, p.x, p.y, out, ((row * cell + y) * width + column * cell + x) * 4);
        }
  return { width, height, data: out };
}

/** Typical square size in photo pixels (the mean edge length). */
export function cellSize(mesh: Mesh) {
  let total = 0,
    n = 0;
  for (let r = 0; r <= mesh.rows; r++)
    for (let c = 0; c <= mesh.columns; c++) {
      const p = mesh.points[meshIndex(mesh, c, r)];
      if (c < mesh.columns) {
        const q = mesh.points[meshIndex(mesh, c + 1, r)];
        total += Math.hypot(q.x - p.x, q.y - p.y);
        n++;
      }
      if (r < mesh.rows) {
        const q = mesh.points[meshIndex(mesh, c, r + 1)];
        total += Math.hypot(q.x - p.x, q.y - p.y);
        n++;
      }
    }
  return n ? total / n : 0;
}

/**
 * How strongly each pixel sits on a thin dark line (0 = not on one): darker than the picture
 * on both sides of it, across or along. A plain edge, such as the table beside the paper or
 * the side of a die, is darker on one side only and scores nothing, so the grid isn't pulled
 * onto the sheet's border. `size` is the square size in pixels.
 */
export function lineSignal(photo: Pixels, size: number): Float32Array {
  const { width: w, height: h, data } = photo,
    lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += lum[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const box = (x: number, y: number, r: number) => {
    const x0 = Math.min(w - 1, Math.max(0, x - r)),
      y0 = Math.min(h - 1, Math.max(0, y - r)),
      x1 = Math.max(x0 + 1, Math.min(w, x + r + 1)),
      y1 = Math.max(y0 + 1, Math.min(h, y + r + 1));
    return (
      (integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0]) /
      ((x1 - x0) * (y1 - y0))
    );
  };
  const out = new Float32Array(w * h),
    soft = Math.max(1, Math.round(size * 0.03)),
    side = Math.max(1, Math.round(size * 0.04)),
    gap = Math.max(3, Math.round(size * 0.12));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const here = box(x, y, soft),
        across = Math.min(box(x, y - gap, side), box(x, y + gap, side)),
        along = Math.min(box(x - gap, y, side), box(x + gap, y, side)),
        bright = Math.max(across, along);
      out[y * w + x] = bright > 1 ? Math.max(0, (bright - here) / bright) : 0;
    }
  return out;
}

const at = (signal: Float32Array, w: number, h: number, x: number, y: number) => {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return 0;
  const x0 = Math.floor(x),
    y0 = Math.floor(y),
    x1 = Math.min(x0 + 1, w - 1),
    y1 = Math.min(y0 + 1, h - 1),
    fx = x - x0,
    fy = y - y0;
  return (
    (signal[y0 * w + x0] * (1 - fx) + signal[y0 * w + x1] * fx) * (1 - fy) +
    (signal[y1 * w + x0] * (1 - fx) + signal[y1 * w + x1] * fx) * fy
  );
};

/** Mean line signal along every grid line of the mesh (`steps` samples per square side). */
function meshScore(signal: Float32Array, w: number, h: number, mesh: Mesh, steps = 6) {
  let total = 0,
    n = 0;
  const p = mesh.points;
  for (let r = 0; r <= mesh.rows; r++)
    for (let c = 0; c <= mesh.columns; c++) {
      const a = p[meshIndex(mesh, c, r)];
      for (const b of [c < mesh.columns ? p[meshIndex(mesh, c + 1, r)] : null, r < mesh.rows ? p[meshIndex(mesh, c, r + 1)] : null]) {
        if (!b) continue;
        for (let i = 0; i < steps; i++) {
          const t = (i + 0.5) / steps;
          total += at(signal, w, h, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
          n++;
        }
      }
    }
  return n ? total / n : 0;
}

/** Signal along the four half-arms of a crossing at `q`, arms pointing at its neighbours. */
function crossScore(signal: Float32Array, w: number, h: number, q: Point, arms: Point[], steps = 6) {
  let total = 0,
    n = 0;
  for (const arm of arms)
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * 0.45;
      total += at(signal, w, h, q.x + arm.x * t, q.y + arm.y * t);
      n++;
    }
  return n ? total / n : 0;
}

export type GridMatch = {
  /** The matched mesh, in photo pixels. */
  mesh: Mesh;
  /** Line signal along the grid before and after (higher is better lined up). */
  before: number;
  after: number;
  /** Crossings that sit on drawn lines, of all crossings. */
  matched: number;
  crossings: number;
};

/**
 * Finds the drawn grid near a rough line-up (`mesh` in photo pixels): first the best
 * perspective (four corners, also trying whole-square shifts), then each crossing on its own
 * within a third of a square, with crossings that disagree with their neighbours put back
 * in line. Squares must be within about a third of a square of the drawn lines to start with.
 */
export function matchGrid(photo: Pixels, mesh: Mesh): GridMatch {
  const { width: w, height: h } = photo,
    size = cellSize(mesh),
    signal = lineSignal(photo, size),
    score = (m: Mesh) => meshScore(signal, w, h, m),
    before = score(mesh);
  // 1. Perspective: coordinate search over the eight corner coordinates.
  let corners = meshCorners(mesh),
    best = before,
    current = mesh;
  const tryCorners = (next: Point[]) => {
    try {
      const m = meshFromQuad(next, mesh.columns, mesh.rows),
        s = score(m);
      if (s > best + 1e-6) {
        best = s;
        corners = next;
        current = m;
        return true;
      }
    } catch {
      // A collapsed shape: not a candidate.
    }
    return false;
  };
  // Whole-square shifts first, so a line-up that is one square out still finds the sheet.
  {
    const along = { x: (corners[1].x - corners[0].x) / mesh.columns, y: (corners[1].y - corners[0].y) / mesh.columns },
      down = { x: (corners[3].x - corners[0].x) / mesh.rows, y: (corners[3].y - corners[0].y) / mesh.rows },
      start = corners;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const half of [0, 0.5])
          if (i || j || half)
            tryCorners(start.map((p) => ({ x: p.x + (i + half) * along.x + (j + half) * down.x, y: p.y + (i + half) * along.y + (j + half) * down.y })));
  }
  if (meshScore(signal, w, h, current) < before) current = mesh;
  for (let step = size * 0.3; step >= 0.4; step /= 2)
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      // The whole grid, then each corner on its own.
      for (const [dx, dy] of [
        [step, 0],
        [-step, 0],
        [0, step],
        [0, -step],
      ])
        moved = tryCorners(corners.map((p) => ({ x: p.x + dx, y: p.y + dy }))) || moved;
      for (let k = 0; k < 4; k++)
        for (const [dx, dy] of [
          [step, 0],
          [-step, 0],
          [0, step],
          [0, -step],
        ])
          moved = tryCorners(corners.map((p, i) => (i === k ? { x: p.x + dx, y: p.y + dy } : p))) || moved;
      if (!moved) break;
    }
  // 2. Each crossing on its own, three times with a shorter reach each time (each pass points
  // the arms along the lines the last one found, which matters at the sheet's corners).
  let refined = current;
  for (const reach of [0.3, 0.15, 0.08]) refined = refineCrossings(signal, w, h, refined, size, size * reach);
  const after = score(refined),
    final = after >= best ? refined : current,
    background = median(Array.from({ length: 400 }, (_, i) => signal[Math.floor(((i + 0.5) / 400) * signal.length)])),
    threshold = Math.max(background * 2, 0.02);
  return {
    mesh: final,
    before,
    after: Math.max(after, best),
    matched: final.points.filter((p, i) => crossScore(signal, w, h, p, arms(final, i % (final.columns + 1), Math.floor(i / (final.columns + 1)))) > threshold)
      .length,
    crossings: final.points.length,
  };
}

/** The directions from a crossing to each of its neighbours. */
function arms(mesh: Mesh, c: number, r: number) {
  const p = mesh.points,
    here = p[meshIndex(mesh, c, r)],
    list: Point[] = [];
  for (const [dc, dr] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const cc = c + dc,
      rr = r + dr;
    if (cc < 0 || rr < 0 || cc > mesh.columns || rr > mesh.rows) continue;
    const q = p[meshIndex(mesh, cc, rr)];
    list.push({ x: q.x - here.x, y: q.y - here.y });
  }
  return list;
}

/** One pass of moving each crossing to the best spot for its cross of lines within `reach`. */
function refineCrossings(signal: Float32Array, w: number, h: number, mesh: Mesh, size: number, reach: number): Mesh {
  const stride = Math.max(0.5, reach / 12),
    offsets: Point[] = [],
    strengths: number[] = [];
  for (let r = 0; r <= mesh.rows; r++)
    for (let c = 0; c <= mesh.columns; c++) {
      const here = mesh.points[meshIndex(mesh, c, r)],
        a = arms(mesh, c, r);
      let bestScore = crossScore(signal, w, h, here, a),
        bestOffset = { x: 0, y: 0 };
      for (let dy = -reach; dy <= reach; dy += stride)
        for (let dx = -reach; dx <= reach; dx += stride) {
          const s = crossScore(signal, w, h, { x: here.x + dx, y: here.y + dy }, a);
          if (s > bestScore * 1.005) {
            bestScore = s;
            bestOffset = { x: dx, y: dy };
          }
        }
      offsets.push(bestOffset);
      strengths.push(bestScore);
    }
  // Keep crossings in line with their neighbours: one that jumped (a die beside it, a smudge)
  // takes its neighbours' median offset instead.
  const limit = size * 0.12,
    typical = median(strengths);
  return {
    ...mesh,
    points: mesh.points.map((p, i) => {
      const c = i % (mesh.columns + 1),
        r = Math.floor(i / (mesh.columns + 1)),
        around: Point[] = [];
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue;
          const cc = c + dc,
            rr = r + dr;
          if (cc < 0 || rr < 0 || cc > mesh.columns || rr > mesh.rows) continue;
          around.push(offsets[meshIndex(mesh, cc, rr)]);
        }
      const o = offsets[i],
        m = { x: median(around.map((q) => q.x)), y: median(around.map((q) => q.y)) },
        off = Math.hypot(o.x - m.x, o.y - m.y),
        // A crossing firmly on its lines keeps its own spot unless it jumped a long way; a weak
        // one (half under a die, faint pencil) goes with its neighbours.
        use = off > size * 0.25 || (off > limit && strengths[i] < typical * 0.8) ? m : o;
      return { x: p.x + use.x, y: p.y + use.y };
    }),
  };
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b),
    mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
