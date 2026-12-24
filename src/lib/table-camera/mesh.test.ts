import { test } from "node:test";
import assert from "node:assert/strict";
import { homography, project, type Pixels, type Point } from "./homography.ts";
import { matchGrid, meshCorners, meshFromQuad, meshIndex, scaleMesh, similarity, straightenMesh, type Mesh } from "./mesh.ts";
import { proposeMoves } from "./propose.ts";

const W = 480,
  H = 320,
  COLUMNS = 12,
  ROWS = 8;
const quad = [
  { x: 52, y: 40 },
  { x: 430, y: 58 },
  { x: 448, y: 290 },
  { x: 30, y: 270 },
];
const centre = { x: W / 2, y: H / 2 };
/** Barrel distortion like a phone lens from a distance: points bow outwards from the middle. */
const K = 4e-7;
const distort = (p: Point) => {
  const dx = p.x - centre.x,
    dy = p.y - centre.y,
    f = 1 + K * (dx * dx + dy * dy);
  return { x: centre.x + dx * f, y: centre.y + dy * f };
};
const undistort = (p: Point) => {
  let q = p;
  for (let i = 0; i < 8; i++) {
    const d = distort(q);
    q = { x: q.x - (d.x - p.x), y: q.y - (d.y - p.y) };
  }
  return q;
};
const toPhoto = homography(
  [
    { x: 0, y: 0 },
    { x: COLUMNS, y: 0 },
    { x: COLUMNS, y: ROWS },
    { x: 0, y: ROWS },
  ],
  quad,
);
const toGrid = homography(quad, [
  { x: 0, y: 0 },
  { x: COLUMNS, y: 0 },
  { x: COLUMNS, y: ROWS },
  { x: 0, y: ROWS },
]);
/** Where each crossing really is in the bent photo. */
const truth: Point[] = [];
for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) truth.push(distort(project(toPhoto, { x: c, y: r })));

/** A wooden table, a white sheet with hand-drawn lines, and dark dice on some squares. */
function photo(dice: Array<[number, number]> = []): Pixels {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const g = project(toGrid, undistort({ x, y })),
        i = (y * W + x) * 4;
      data[i + 3] = 255;
      if (g.x < -0.3 || g.y < -0.3 || g.x > COLUMNS + 0.3 || g.y > ROWS + 0.3) {
        data[i] = 120;
        data[i + 1] = 80;
        data[i + 2] = 50;
        continue;
      }
      let v = 240;
      const fx = ((g.x % 1) + 1) % 1,
        fy = ((g.y % 1) + 1) % 1,
        onLine = (g.x >= -0.05 && g.x <= COLUMNS + 0.05 && (fy < 0.05 || fy > 0.95)) || (g.y >= -0.05 && g.y <= ROWS + 0.05 && (fx < 0.05 || fx > 0.95));
      if (onLine && g.x >= -0.05 && g.y >= -0.05 && g.x <= COLUMNS + 0.05 && g.y <= ROWS + 0.05) v = 70;
      data[i] = data[i + 1] = data[i + 2] = v;
      if (dice.some(([c, r]) => Math.floor(g.x) === c && Math.floor(g.y) === r && Math.abs(fx - 0.5) < 0.3 && Math.abs(fy - 0.5) < 0.3)) {
        data[i] = 30;
        data[i + 1] = 30;
        data[i + 2] = 160;
      }
    }
  return { width: W, height: H, data };
}
const error = (m: Mesh) => m.points.reduce((t, p, i) => t + Math.hypot(p.x - truth[i].x, p.y - truth[i].y), 0) / m.points.length;
const worst = (m: Mesh) => Math.max(...m.points.map((p, i) => Math.hypot(p.x - truth[i].x, p.y - truth[i].y)));

test("a rough line-up is matched to bent, hand-drawn lines, crossing by crossing", () => {
  const rough = meshFromQuad(
      quad.map((p, i) => ({ x: p.x + [9, -8, 7, -6][i], y: p.y + [-7, 8, 6, -9][i] })),
      COLUMNS,
      ROWS,
    ),
    started = error(rough),
    result = matchGrid(photo([[2, 3], [7, 1], [10, 6]]), rough);
  assert.ok(started > 5, `rough start ${started.toFixed(1)} px`);
  assert.ok(error(result.mesh) < 1.6, `mean error after ${error(result.mesh).toFixed(2)} px`);
  assert.ok(worst(result.mesh) < 4, `worst crossing ${worst(result.mesh).toFixed(2)} px`);
  assert.ok(result.after > result.before);
  assert.ok(result.matched >= result.crossings * 0.8, `${result.matched} of ${result.crossings} matched`);
});

test("a line-up a whole square out still finds the sheet", () => {
  const step = { x: (quad[1].x - quad[0].x) / COLUMNS, y: (quad[1].y - quad[0].y) / COLUMNS },
    shifted = meshFromQuad(quad.map((p) => ({ x: p.x + step.x, y: p.y + step.y })), COLUMNS, ROWS);
  assert.ok(error(matchGrid(photo(), shifted).mesh) < 2);
});

test("straightening by the mesh puts every square back on its own square", () => {
  const cell = 16,
    flat = straightenMesh(photo([[4, 4]]), { columns: COLUMNS, rows: ROWS, points: truth }, cell),
    blue = (c: number, r: number) => {
      const i = (((r + 0.5) * cell) * flat.width + (c + 0.5) * cell) * 4;
      return flat.data[i + 2] - flat.data[i];
    };
  assert.equal(flat.width, COLUMNS * cell);
  assert.ok(blue(4, 4) > 80);
  assert.ok(blue(5, 4) < 10 && blue(4, 5) < 10);
});

test("a two-finger move, turn and pinch keeps the grid's shape", () => {
  const m = meshFromQuad(quad, COLUMNS, ROWS),
    moved = similarity(m, { x: 0, y: 0 }, { x: 10, y: 5 }, 2, Math.PI / 2),
    p = m.points[meshIndex(m, 1, 0)],
    q = moved.points[meshIndex(m, 1, 0)];
  assert.ok(Math.abs(q.x - (10 - 2 * p.y)) < 1e-9 && Math.abs(q.y - (5 + 2 * p.x)) < 1e-9);
  const back = scaleMesh(scaleMesh(m, 1 / W, 1 / H), W, H);
  assert.ok(Math.abs(meshCorners(back)[2].x - quad[2].x) < 1e-9);
});

test("the DM's own assignment wins, and ignored squares are not minis", () => {
  const area = { column: 0, row: 0, columns: 10, rows: 10 },
    tokens = [
      { id: "a", label: "Mira", column: 1, row: 1, size: 1 },
      { id: "b", label: "Goblin", column: 5, row: 5, size: 1 },
    ];
  // Mira's die moved to 6,5 and the goblin's to 2,1: nearest-first would pair them wrongly.
  const auto = proposeMoves(tokens, [{ column: 2, row: 1 }, { column: 6, row: 5 }, { column: 8, row: 8 }], area);
  assert.deepEqual(auto.moves.map((m) => [m.tokenId, m.to.column]), [["a", 2], ["b", 6]]);
  const told = proposeMoves(tokens, [{ column: 2, row: 1 }, { column: 6, row: 5 }, { column: 8, row: 8 }], area, [], {
    fixed: [{ tokenId: "a", cell: { column: 6, row: 5 } }],
    ignore: [{ column: 8, row: 8 }],
  });
  assert.deepEqual(told.moves.map((m) => [m.tokenId, m.to.column]), [["a", 6], ["b", 2]]);
  assert.deepEqual(told.unassigned, []);
  // A tapped square the camera missed still counts.
  const missed = proposeMoves(tokens, [], area, [], { fixed: [{ tokenId: "b", cell: { column: 9, row: 9 } }] });
  assert.deepEqual(missed.moves.map((m) => m.to), [{ column: 9, row: 9 }]);
  assert.deepEqual(missed.missing, ["a"]);
});
