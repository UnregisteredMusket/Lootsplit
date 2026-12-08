// Dungeon and cave generator (owner, 2026-12-08: built in, no AI).
import assert from "node:assert/strict";
import test from "node:test";
import { areaPoint, generateDungeon, reachable } from "./dungeon-generator.ts";
import { rngFrom } from "./names.ts";
import { campaignMapSchema } from "./world-schema.ts";

const floorCount = (f: Uint8Array) => f.reduce((sum, v) => sum + v, 0);

test("rooms: the same seed gives the same dungeon, every floor tile is reachable, rooms don't overlap", () => {
  for (let seed = 0; seed < 25; seed += 1) {
    const a = generateDungeon({ style: "rooms", columns: 40, rows: 30, rooms: 10 }, rngFrom(seed));
    const b = generateDungeon({ style: "rooms", columns: 40, rows: 30, rooms: 10 }, rngFrom(seed));
    assert.deepEqual(a, b);
    assert.ok(a.areas.length >= 4, `seed ${seed}: ${a.areas.length} rooms`);
    assert.equal(reachable(a), floorCount(a.floor), `seed ${seed}: unreachable floor`);
    assert.match(a.areas[0]!.label, /^1\. Entrance$/);
    for (const r of a.areas) for (const s of a.areas) if (r !== s) assert.ok(r.x + r.w < s.x || s.x + s.w < r.x || r.y + r.h < s.y || s.y + s.h < r.y);
    // The border is always rock.
    for (let x = 0; x < a.columns; x += 1) assert.equal(a.floor[x], 0);
  }
});

test("caves: one connected cave with spread-out key entries", () => {
  for (let seed = 0; seed < 25; seed += 1) {
    const d = generateDungeon({ style: "caves", columns: 48, rows: 36, rooms: 6 }, rngFrom(seed));
    assert.equal(reachable(d), floorCount(d.floor));
    assert.ok(floorCount(d.floor) > 100, `seed ${seed}`);
    for (const a of d.areas) assert.equal(d.floor[a.y * d.columns + a.x], 1);
  }
});

test("settings are clamped, and key entries make valid DM-only markers on a valid map", () => {
  const d = generateDungeon({ style: "rooms", columns: 999, rows: 2, rooms: 500 }, rngFrom(1));
  assert.equal(d.columns, 80);
  assert.equal(d.rows, 16);
  assert.ok(d.areas.length <= 30);
  const map = campaignMapSchema.parse({
    id: "m",
    name: "Generated dungeon",
    image: "data:image/png;base64,aA==",
    locationId: null,
    visible: false,
    anchors: [],
    type: "dungeon",
    grid: { columns: d.columns, rows: d.rows, feetPerTile: 5, diagonal: "alternating", x: 0, y: 0, width: 1, height: 1 },
    markers: d.areas.map((a) => ({ id: `room-${a.id}`, label: a.label, description: a.description, visibility: "dm", ...areaPoint(d, a) })),
  });
  assert.ok(map.markers.every((m) => m.visibility === "dm" && m.x > 0 && m.x < 1 && m.y > 0 && m.y < 1));
});
