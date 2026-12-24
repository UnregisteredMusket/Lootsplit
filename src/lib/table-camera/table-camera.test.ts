import { test } from "node:test";
import assert from "node:assert/strict";
import { convexQuad, homography, project, straighten, type Pixels, type Point } from "./homography.ts";
import { occupancy } from "./occupancy.ts";
import { proposeMoves } from "./propose.ts";

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;

test("homography maps each corner onto its tapped point", () => {
  const from = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 50 },
    ],
    to = [
      { x: 12, y: 20 },
      { x: 180, y: 8 },
      { x: 200, y: 140 },
      { x: 5, y: 120 },
    ],
    h = homography(from, to);
  from.forEach((p, i) => assert.ok(near(project(h, p), to[i])));
});

test("a twisted or collapsed set of corners is refused", () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  assert.equal(convexQuad(square), true);
  assert.equal(convexQuad([square[0], square[2], square[1], square[3]]), false);
  assert.throws(() => homography(square, [square[0], square[0], square[0], square[0]]));
});

/** A white photo of a 4 × 3 grid seen at an angle, with grey grid lines and dark minis. */
function photo(minis: Array<[number, number]>, corners: Point[], columns = 4, rows = 3): Pixels {
  const width = 320,
    height = 240,
    data = new Uint8ClampedArray(width * height * 4).fill(245),
    toGrid = homography(corners, [
      { x: 0, y: 0 },
      { x: columns, y: 0 },
      { x: columns, y: rows },
      { x: 0, y: rows },
    ]);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const g = project(toGrid, { x, y }),
        i = (y * width + x) * 4;
      data[i + 3] = 255;
      if (g.x < 0 || g.y < 0 || g.x > columns || g.y > rows) continue;
      const fx = g.x % 1,
        fy = g.y % 1;
      if (fx < 0.04 || fx > 0.96 || fy < 0.04 || fy > 0.96) data.fill(90, i, i + 3);
      if (minis.some(([c, r]) => Math.floor(g.x) === c && Math.floor(g.y) === r && Math.hypot(fx - 0.5, fy - 0.5) < 0.32)) {
        data[i] = 150;
        data[i + 1] = 40;
        data[i + 2] = 40;
      }
    }
  return { width, height, data };
}

test("occupied squares are found through the camera angle, with and without an empty-sheet picture", () => {
  const corners = [
      { x: 40, y: 30 },
      { x: 290, y: 45 },
      { x: 300, y: 215 },
      { x: 25, y: 200 },
    ],
    cell = 20,
    empty = straighten(photo([], corners), corners, 4, 3, cell),
    current = straighten(photo([[1, 0], [3, 2]], corners), corners, 4, 3, cell);
  for (const options of [{ empty }, {}]) {
    const found = occupancy(current, { columns: 4, rows: 3, cell, ...options })
      .filter((s) => s.occupied)
      .map((s) => `${s.column},${s.row}`);
    assert.deepEqual(found, ["1,0", "3,2"]);
  }
  // The empty sheet against itself finds nothing, grid lines included.
  assert.equal(occupancy(empty, { columns: 4, rows: 3, cell, empty }).filter((s) => s.occupied).length, 0);
});

test("moves pair emptied tokens with new squares, preferring the active creature", () => {
  const area = { column: 0, row: 0, columns: 10, rows: 10 },
    tokens = [
      { id: "a", label: "Mira", column: 1, row: 1, size: 1 },
      { id: "b", label: "Goblin 1", column: 5, row: 5, size: 1 },
      { id: "c", label: "Goblin 2", column: 8, row: 8, size: 1 },
      { id: "ogre", label: "Ogre", column: 3, row: 7, size: 2 },
      { id: "far", label: "Elsewhere", column: 30, row: 30, size: 1 },
    ];
  const p = proposeMoves(
    tokens,
    [
      { column: 1, row: 1 },
      { column: 6, row: 5 },
      { column: 9, row: 2 },
      { column: 3, row: 7 },
      { column: 4, row: 8 },
    ],
    area,
  );
  assert.deepEqual(p.unchanged, ["a"]);
  assert.deepEqual(
    p.moves.map((m) => [m.tokenId, m.to]),
    [
      ["b", { column: 6, row: 5 }],
      ["c", { column: 9, row: 2 }],
    ],
  );
  assert.deepEqual(p.skipped, ["ogre"]);
  assert.deepEqual(p.unassigned, []);
  // Only one new square: the active creature gets it even though another token is nearer.
  const q = proposeMoves(tokens.slice(0, 3), [{ column: 1, row: 1 }, { column: 6, row: 6 }], area, ["c"]);
  assert.deepEqual(q.moves.map((m) => m.tokenId), ["c"]);
  assert.deepEqual(q.missing, ["b"]);
  // A mini nobody accounts for is offered for assignment.
  const r = proposeMoves(tokens.slice(0, 1), [{ column: 1, row: 1 }, { column: 4, row: 4 }], area);
  assert.deepEqual(r.unassigned, [{ column: 4, row: 4 }]);
});
