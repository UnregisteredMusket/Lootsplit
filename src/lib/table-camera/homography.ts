/**
 * Table camera (owner prototype): perspective maths for lining a photo of the table up with
 * its grid. Everything here is pure so it runs in tests and on the camera device alike.
 */
export type Point = { x: number; y: number };
/** A 3 × 3 matrix in row order; the last element is 1. */
export type Homography = readonly number[];

/** Solves A·x = b by Gaussian elimination with partial pivoting; throws when A is singular. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length,
    m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) throw Error("Those four corners don't make a usable shape. Tap them again.");
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/**
 * The homography that maps each `from` point onto its `to` point (four pairs, no three in a
 * line). Used grid → photo: for every square of the straightened picture, where to look.
 */
export function homography(from: readonly Point[], to: readonly Point[]): Homography {
  if (from.length !== 4 || to.length !== 4) throw Error("A line-up needs exactly four corners.");
  const a: number[][] = [],
    b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i],
      { x: u, y: v } = to[i];
    a.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
    b.push(v);
  }
  return [...solve(a, b), 1];
}

export function project(h: Homography, p: Point): Point {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/** Whether four tapped corners (top-left, top-right, bottom-right, bottom-left) form a convex shape. */
export function convexQuad(points: readonly Point[]) {
  if (points.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[i],
      b = points[(i + 1) % 4],
      c = points[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

export type Pixels = { width: number; height: number; data: Uint8ClampedArray };

/**
 * A straightened, top-down picture of the play area: `columns × rows` squares of `cell` pixels.
 * `corners` are the tapped photo points for the grid's top-left, top-right, bottom-right and
 * bottom-left corners. Sampling is bilinear.
 */
export function straighten(photo: Pixels, corners: readonly Point[], columns: number, rows: number, cell: number): Pixels {
  const width = columns * cell,
    height = rows * cell,
    h = homography(
      [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: width, y: height },
        { x: 0, y: height },
      ],
      corners,
    ),
    out = new Uint8ClampedArray(width * height * 4),
    { data, width: pw, height: ph } = photo;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const s = project(h, { x: x + 0.5, y: y + 0.5 }),
        sx = Math.min(Math.max(s.x - 0.5, 0), pw - 1),
        sy = Math.min(Math.max(s.y - 0.5, 0), ph - 1),
        x0 = Math.floor(sx),
        y0 = Math.floor(sy),
        x1 = Math.min(x0 + 1, pw - 1),
        y1 = Math.min(y0 + 1, ph - 1),
        fx = sx - x0,
        fy = sy - y0,
        o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = data[(y0 * pw + x0) * 4 + c] * (1 - fx) + data[(y0 * pw + x1) * 4 + c] * fx,
          bottom = data[(y1 * pw + x0) * 4 + c] * (1 - fx) + data[(y1 * pw + x1) * 4 + c] * fx;
        out[o + c] = top * (1 - fy) + bottom * fy;
      }
    }
  return { width, height, data: out };
}
