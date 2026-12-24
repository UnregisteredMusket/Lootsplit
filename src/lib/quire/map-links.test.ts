import { test } from "node:test";
import "./cloud.ts";
import assert from "node:assert/strict";
import { canNest, linkMaps, pinRecord, recordChoices, removeLink, searchRecordChoices, updateLink } from "./map-links.ts";
import { connectedMapSchema } from "./connected-maps-schema.ts";
import type { CampaignMap } from "./world-schema.ts";
import type { CloudTable } from "./cloud.ts";

const map = (id: string, name: string, extra: Partial<CampaignMap> = {}): CampaignMap =>
  ({ id, name, image: "", locationId: null, visible: true, anchors: [], markers: [], ...extra }) as CampaignMap;
let n = 0;
const ids = () => `id-${++n}`;

test("a two-way link puts a door on each map and keeps an existing way back", () => {
  const town = map("town", "Testville"),
    inn = map("inn", "The Gilded Tankard");
  const one = linkMaps([town, inn], town, inn, { x: 0.25, y: 0.4 }, { twoWay: true, visibility: "party", inside: true }, ids);
  assert.equal(one.from.connected!.links.length, 1);
  assert.deepEqual(
    { ...one.from.connected!.links[0], id: "" },
    { id: "", targetMapId: "inn", label: "The Gilded Tankard", x: 0.25, y: 0.4, visibility: "party" },
  );
  assert.equal(one.returnAdded, true);
  const back = one.to!.connected!.links[0];
  assert.equal(back.targetMapId, "town");
  assert.equal(back.label, "Testville");
  assert.deepEqual([back.x, back.y], [0.5, 0.5]);
  assert.equal(one.to!.connected!.parentMapId, "town");
  // Both maps still parse.
  connectedMapSchema.parse(one.from.connected);
  connectedMapSchema.parse(one.to!.connected);
  // A second door to the same inn: the inn already has a way back, so it changes nothing there.
  const two = linkMaps([one.from, one.to!], one.from, one.to!, { x: 0.9, y: 0.9 }, { twoWay: true, visibility: "dm", label: "Cellar hatch" }, ids);
  assert.equal(two.from.connected!.links.length, 2);
  assert.equal(two.from.connected!.links[1].label, "Cellar hatch");
  assert.equal(two.from.connected!.links[1].visibility, "dm");
  assert.equal(two.to, undefined);
  assert.equal(two.returnAdded, false);
});

test("one-way links touch only the starting map; nesting refuses loops", () => {
  const a = map("a", "World"),
    b = map("b", "Region", { connected: { ...connectedMapSchema.parse({}), parentMapId: "a" } });
  const r = linkMaps([a, b], a, b, { x: 0.1, y: 0.1 }, { twoWay: false, visibility: "party", inside: true }, ids);
  assert.equal(r.to, undefined, "b already has a parent");
  assert.equal(canNest([a, b], b, a), false, "a world inside its own region would loop");
  assert.equal(canNest([a, b], a, a), false);
  assert.throws(() => linkMaps([a], a, a, { x: 0, y: 0 }, { twoWay: true, visibility: "party" }));
});

test("doors can be changed and removed", () => {
  const town = map("town", "Testville"),
    inn = map("inn", "Inn"),
    keep = map("keep", "Keep");
  const { from } = linkMaps([town, inn], town, inn, { x: 0.2, y: 0.2 }, { twoWay: false, visibility: "party" }, ids);
  const link = from.connected!.links[0];
  const moved = updateLink(from, link.id, { targetMapId: "keep", label: "Keep gate", visibility: "dm", entry: { x: 0.3, y: 0.4, zoom: 2 } });
  assert.deepEqual(
    { ...moved.connected!.links[0], id: "" },
    { id: "", targetMapId: "keep", label: "Keep gate", x: 0.2, y: 0.2, visibility: "dm", entry: { x: 0.3, y: 0.4, zoom: 2 } },
  );
  assert.equal(updateLink(moved, link.id, { entry: null }).connected!.links[0].entry, undefined);
  assert.throws(() => updateLink(moved, link.id, { targetMapId: "town" }));
  assert.equal(removeLink(moved, link.id).connected!.links.length, 0);
  void keep;
});

test("pinning a record places it once and moves it if already there", () => {
  const town = map("town", "Testville");
  const first = pinRecord(town, { kind: "shop", id: "s1" }, { x: 0.3, y: 0.3 }, "party", ids);
  assert.equal(first.moved, false);
  const again = pinRecord(first.map, { kind: "shop", id: "s1" }, { x: 0.6, y: 0.7 }, "dm", ids);
  assert.equal(again.moved, true);
  assert.equal(again.map.connected!.placements.length, 1);
  assert.deepEqual([again.map.connected!.placements[0].x, again.map.connected!.placements[0].y, again.map.connected!.placements[0].visibility], [0.6, 0.7, "dm"]);
  assert.equal(again.map.connected!.placements[0].id, first.map.connected!.placements[0].id);
  connectedMapSchema.parse(again.map.connected);
});

test("one search across records, with plain group names", () => {
  const table = {
    shops: [{ id: "s1", name: "Brass Lantern Smithy" }],
    purses: [
      { id: "c1", kind: "character", name: "Mira" },
      { id: "f1", kind: "fund", name: "Party fund" },
      { id: "n1", kind: "character", control: "npc", name: "Old Lantern Bram" },
    ],
    holdings: [],
    listings: [],
    handouts: [],
    journal: { market: { locations: [{ id: "l1", name: "Lantern Square" }] }, world: { npcs: [{ id: "n1", name: "Old Lantern Bram" }], maps: [] } },
  } as unknown as CloudTable;
  const all = recordChoices(table, map("m", "M", { connected: { ...connectedMapSchema.parse({}), placements: [{ id: "p", record: { kind: "shop", id: "s1" }, x: 0, y: 0, visibility: "party" }] } }));
  assert.deepEqual(all.map((c) => [c.group, c.name, c.onMap]), [
    ["Places", "Lantern Square", false],
    ["Shops", "Brass Lantern Smithy", true],
    ["NPCs", "Old Lantern Bram", false],
    ["Characters", "Mira", false],
  ]);
  assert.deepEqual(searchRecordChoices(all, "lantern").map((c) => c.name), ["Lantern Square", "Brass Lantern Smithy", "Old Lantern Bram"]);
  assert.deepEqual(searchRecordChoices(all, "mir").map((c) => c.name), ["Mira"]);
});
