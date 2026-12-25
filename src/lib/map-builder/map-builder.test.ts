// Map builder (owner, 2026-12-24): the build document, its commands (DM only, size limits, a
// removed map takes its build), players never receive builds, older journal writes keep them,
// and the map gets the build's grid, walls and lights.
import "../quire/commands.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { emptyCloudTable, type CloudSeat, type CloudTable } from "../quire/cloud.ts";
import { applyCommand, type Command } from "../quire/commands.ts";
import { preserveJournalMetadata, readJournal } from "../quire/journal.ts";
import { projectRecord } from "../quire/session-records.ts";
import { tabletopResponse } from "../quire/tabletop-protocol.ts";
import { hitItem, itemBounds, mapBuildSchema, moveItem, newBuild, roomItems, simplify, snapCorner, type MapBuild } from "./document.ts";
import { mapBuildFor } from "./builds.ts";
import { buildGrid, buildLights, buildWalls, mergeBuilt } from "./export.ts";
import { STAMPS, stampInfo } from "./stamp-catalog.ts";

const dm: CloudSeat = { id: "d", token: "d", name: "DM", role: "dm", purseIds: [] };
const player: CloudSeat = { id: "a", token: "a", name: "Aria", role: "player", purseIds: ["aria"] };
const coins = () => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
function campaign(): CloudTable {
  const t = { ...emptyCloudTable(), purses: [{ id: "aria", name: "Aria", kind: "character" as const, coins: coins() }] };
  return applyCommand(t, dm, {
    id: "m0",
    kind: "map-save",
    mapId: "crypt",
    before: null,
    map: { id: "crypt", name: "Crypt", image: "data:image/png;base64,AAAA", locationId: null, visible: true, anchors: [], markers: [] },
  } as Command);
}
function sample(): MapBuild {
  const b = newBuild({ kind: "battle", columns: 10, rows: 8, cell: 50, seed: 7 });
  b.items.push(...roomItems(b, { x: 52, y: 48 }, { x: 251, y: 198 }, "flagstones"));
  b.items.push({ id: "door1", t: "wall", kind: "door", pts: [150, 200, 200, 200] });
  b.items.push({ id: "secret", t: "wall", kind: "secret-door", pts: [250, 50, 250, 100] });
  b.items.push({ id: "torch1", t: "stamp", s: "torch", x: 75, y: 75 });
  b.items.push({ id: "chest1", t: "stamp", s: "chest", x: 125, y: 125, k: 150 });
  b.items.push({ id: "label", t: "text", x: 150, y: 30, text: "The Crypt", size: 24, style: "title" });
  return b;
}

test("a room snaps to squares: one floor and four walls", () => {
  const b = newBuild({ kind: "battle", columns: 10, rows: 8, cell: 50, seed: 1 }),
    room = roomItems(b, { x: 52, y: 48 }, { x: 251, y: 198 }, "flagstones");
  assert.equal(b.width, 500);
  assert.deepEqual(snapCorner(b, 74, 76), { x: 50, y: 100 });
  assert.equal(room.length, 5);
  assert.deepEqual(room[0], { ...room[0], t: "area", pts: [50, 50, 250, 50, 250, 200, 50, 200] });
  assert.equal(new Set(room.map((r) => r.id)).size, 5);
  assert.ok(mapBuildSchema.safeParse({ ...b, items: room }).success);
});

test("picking, moving and simplifying", () => {
  const b = sample();
  assert.equal(hitItem(b, 150, 30, 4)?.id, "label");
  assert.equal(hitItem(b, 126, 126, 4, 50)?.id, "chest1");
  assert.equal(hitItem(b, 175, 201, 4)?.id, "door1");
  assert.equal(hitItem(b, 100, 170, 4, 50)?.t, "area");
  assert.equal(hitItem(b, 400, 350, 4), undefined);
  assert.deepEqual(moveItem(b.items.find((i) => i.id === "door1")!, 10, -5), { id: "door1", t: "wall", kind: "door", pts: [160, 195, 210, 195] });
  assert.deepEqual(itemBounds({ id: "s", t: "stamp", s: "tree", x: 100, y: 100, k: 200 }, 50), { x0: 50, y0: 50, x1: 150, y1: 150 });
  // A wobbly straight stroke keeps its ends and loses the wobble.
  const line = Array.from({ length: 50 }, (_, i) => [i * 10, 100 + (i % 2)]).flat();
  assert.deepEqual(simplify(line, 2), [0, 100, 490, 101]);
});

test("the map gets the build's grid, walls, doors and lights; its own walls stay", () => {
  const b = sample();
  assert.deepEqual(buildGrid(b), { columns: 10, rows: 8, feetPerTile: 5, diagonal: "alternating", x: 0, y: 0, width: 1, height: 1 });
  const walls = buildWalls(b);
  assert.equal(walls.length, 6);
  assert.deepEqual(walls.find((w) => w.kind === "door"), { id: "build-door1", a: { x: 0.3, y: 0.5 }, b: { x: 0.4, y: 0.5 }, kind: "door", open: false, blocksSight: true, blocksMovement: true });
  assert.ok(walls.some((w) => w.kind === "secret-door"));
  assert.deepEqual(buildLights(b), [{ id: "build-torch1", at: { x: 0.15, y: 0.1875 }, radiusFeet: 20, color: "#ffb347", visible: true }]);
  assert.deepEqual(mergeBuilt([{ id: "mine" }, { id: "build-old" }], [{ id: "build-new" }]).map((w) => w.id), ["mine", "build-new"]);
  // A door opened on the map stays open after the builder saves; a light switched off stays off.
  const door: { id: string; a: { x: number; y: number }; b: { x: number; y: number }; kind: "door" | "wall"; open: boolean; blocksSight: boolean; blocksMovement: boolean } = { id: "build-d", a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, kind: "door", open: false, blocksSight: true, blocksMovement: true };
  assert.equal(mergeBuilt([{ ...door, open: true }], [door])[0].open, true);
  assert.equal(mergeBuilt([{ ...door, kind: "wall", open: true }], [door])[0].open, false, "a wall that became a door starts shut");
  const torch = { id: "build-t", at: { x: 0, y: 0 }, radiusFeet: 20, color: "x", visible: true };
  assert.equal(mergeBuilt([{ ...torch, visible: false }], [torch])[0].visible, false);
  assert.equal(buildGrid(newBuild({ kind: "world", width: 800, height: 600, seed: 1 })), undefined);
});

test("the stamp library: unique ids, game-icons credited", () => {
  assert.equal(new Set(STAMPS.map((s) => s.id)).size, STAMPS.length);
  assert.ok(STAMPS.length > 100);
  assert.equal(stampInfo("gi:castle")?.credit, "game-icons");
  assert.equal(stampInfo("campfire")?.light, 20);
});

test("builds: DM only, map first, kept from older journal writes, removed with the map, never sent to players", () => {
  const t = campaign(),
    save = (id: string, build: MapBuild, mapId = "crypt") => ({ id, kind: "map-build-save", mapId, build }) as Command;
  assert.throws(() => applyCommand(t, player, save("b0", sample())), /Only the DM/);
  assert.throws(() => applyCommand(t, dm, save("b0", sample(), "nowhere")), /Save the map/);
  const big = newBuild({ kind: "world", width: 4000, height: 3000, seed: 1 });
  big.items = Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, t: "paint" as const, tex: "grassland" as const, w: 20, pts: Array.from({ length: 2000 }, (_, j) => 1000 + j) }));
  assert.throws(() => applyCommand(t, dm, save("b1", big)), /too large/);
  const saved = applyCommand(t, dm, save("b2", sample()));
  assert.equal(mapBuildFor(saved.journal, "crypt")?.items.length, 10);
  // Players get the picture, never the build (secret doors, notes).
  assert.equal((projectRecord(saved, player).journal as { mapBuilds?: unknown }).mapBuilds, undefined);
  assert.ok((projectRecord(saved, dm).journal as { mapBuilds?: unknown }).mapBuilds);
  // An older client's whole-journal write doesn't know the key; the stored builds stay.
  const old = { ...saved.journal } as Record<string, unknown>;
  delete old.mapBuilds;
  assert.ok(mapBuildFor(preserveJournalMetadata(old, readJournal(saved.journal)), "crypt"));
  // A staged build command is refused for released apps.
  const staged = tabletopResponse({ table: saved, draft: JSON.stringify([save("b3", sample())]) }, 39);
  assert.notEqual(staged.draft, JSON.stringify([save("b3", sample())]));
  // Removing the map removes its build; delete forgets it but keeps the map.
  const map = saved.journal!.world!.maps[0];
  const removed = applyCommand(saved, dm, { id: "m1", kind: "map-save", mapId: "crypt", before: map, map: null } as Command);
  assert.equal(mapBuildFor(removed.journal, "crypt"), undefined);
  const forgotten = applyCommand(saved, dm, { id: "b4", kind: "map-build-delete", mapId: "crypt" } as Command);
  assert.equal(mapBuildFor(forgotten.journal, "crypt"), undefined);
  assert.equal(forgotten.journal!.world!.maps.length, 1);
});
