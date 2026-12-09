import { test } from "node:test";
import assert from "node:assert/strict";
import { marketLocationsSchema } from "./shop-locations.ts";
import { roomFreeMarket, roomFreeTable, tableForProtocol, hasRooms } from "./tabletop-protocol.ts";
import { campaignResourcePacks } from "./campaign-pack-export.ts";
import { readJournal } from "./journal.ts";
import type { CloudTable } from "./cloud.ts";

// An invented coast: a region, a town with an area, a tavern that is a region of its own, rooms.
const places = [
  { id: "coast", kind: "region" as const, parentId: null, name: "Grey Coast", description: "" },
  { id: "salt", kind: "town" as const, parentId: "coast", name: "Saltmere", description: "" },
  { id: "docks", kind: "area" as const, parentId: "salt", name: "Docks", description: "" },
  { id: "inn", kind: "region" as const, parentId: null, name: "The Gull Inn", description: "" },
  { id: "attic", kind: "room" as const, parentId: "inn", name: "Attic", description: "" },
  { id: "chest", kind: "room" as const, parentId: "attic", name: "Behind the chest", description: "" },
  { id: "shed", kind: "room" as const, parentId: "docks", name: "Net shed", description: "" },
  { id: "hall", kind: "room" as const, parentId: "salt", name: "Moot hall", description: "" },
];
const market = { currentLocationId: "salt", locations: places };

test("a room sits inside any place or another room, never in a loop or on its own", () => {
  assert.ok(marketLocationsSchema.safeParse(market).success);
  const bad = (locations: unknown[]) => !marketLocationsSchema.safeParse({ currentLocationId: null, locations }).success;
  assert.ok(bad([{ id: "r", kind: "room", parentId: null, name: "Lost room", description: "" }]));
  assert.ok(bad([{ id: "a", kind: "room", parentId: "b", name: "A", description: "" }, { id: "b", kind: "room", parentId: "a", name: "B", description: "" }]));
  // An area still needs a city or town; a room doesn't make one.
  assert.ok(bad([...places, { id: "x", kind: "area", parentId: "attic", name: "X", description: "" }]));
});

test("protocol 39: older apps read rooms as areas of their town or towns of their region", () => {
  const old = roomFreeMarket(market);
  const at = (id: string) => old.locations.find((l) => l.id === id)!;
  assert.deepEqual([at("attic").kind, at("attic").parentId], ["town", "inn"]);
  assert.deepEqual([at("chest").kind, at("chest").parentId], ["town", "inn"]);
  assert.deepEqual([at("shed").kind, at("shed").parentId], ["area", "salt"]);
  assert.deepEqual([at("hall").kind, at("hall").parentId], ["area", "salt"]);
  assert.ok(marketLocationsSchema.safeParse({ ...old, locations: old.locations.map((l) => ({ ...l, kind: l.kind })) }).success, "a valid tree for the old rules");
  assert.ok(old.locations.every((l) => l.kind !== "room"));
  const table = { purses: [], holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [], journal: readJournal({ market, reports: [{ id: "r1", name: "Old", at: 1, snapshot: JSON.stringify({ journal: { market } }) }] }) } as unknown as CloudTable;
  assert.ok(hasRooms(table));
  const viewed = tableForProtocol(table, 38);
  assert.equal(JSON.stringify(viewed).includes('"kind":"room"'), false, "no room anywhere, archives included");
  assert.equal(tableForProtocol(table, 39), table, "current apps read rooms as they are");
  assert.equal(roomFreeTable(viewed), viewed);
});

test("an exported room is a place reference linked to what it is inside", () => {
  const table = { purses: [], holdings: [], shops: [], stock: [], ledger: [], listings: [], loans: [], sheets: [], notes: [], journal: readJournal({ market }) } as unknown as CloudTable;
  const pack = campaignResourcePacks({ name: "Saltmere", exportedAt: Date.UTC(2026, 11, 9), table }).packs[0]!;
  const attic = pack.entries.find((e) => e.name === "Attic")!;
  assert.equal(attic.kind, "reference");
  assert.ok(attic.tags.includes("room"));
  assert.deepEqual(attic.relatedIds, ["place-inn"]);
  assert.match(attic.text, /^Inside: The Gull Inn/);
});
