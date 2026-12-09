import test from "node:test";
import assert from "node:assert/strict";
import { matchMapPins, mergeMapPins, parseMapPins } from "./map-pin-import.ts";
import type { MarketLocation } from "./shop-locations.ts";

const place = (
  id: string,
  name: string,
  kind: MarketLocation["kind"],
  parentId: string | null = null,
) => ({ id, name, kind, parentId, description: "" }) as MarketLocation;
const places = [
  place("r-noden", "Nordenland", "region"),
  place("c-erle", "Erlefurt", "city", "r-noden"),
  place("r-lies", "Liesech", "region"),
  place("c-lies", "Liesech", "city", "r-lies"),
  place("r-kan", "Kandar", "region"),
  place("t-rune", "Runeheim", "town", "r-kan"),
  place("c-rune", "Runeheim", "city", "r-kan"),
  place("t-crow", "Crow’s Bend", "town"),
  place("r-bur", "Bürach Empire", "region"),
];

test("JSON pins match by name and parent; null inside means a top-level place", () => {
  const pins = parseMapPins(
    JSON.stringify({
      format: "lootsplit.map-pins",
      version: 1,
      pins: [
        { name: "Erlefurt", inside: "Nordenland", x: 0.27, y: 0.33, note: "ignored" },
        { name: "Liesech", inside: "Liesech", x: 0.24, y: 0.62 },
        { name: "Liesech", inside: null, x: 0.25, y: 0.63 },
        { name: "Runeheim", inside: "Kandar", x: 0.54, y: 0.27 },
        { name: "Crow's Bend", x: 0.63, y: 0.49 },
        { name: "Burach Empire", x: 0.33, y: 0.45 },
        { name: "Landhaus", x: 0.43, y: 0.35 },
      ],
    }),
  );
  const { anchors, unmatched, ambiguous } = matchMapPins(pins, places);
  assert.deepEqual(
    anchors.map((a) => a.locationId),
    ["c-erle", "c-lies", "r-lies", "t-rune", "c-rune", "t-crow", "r-bur"],
  );
  assert.deepEqual(anchors[0], { locationId: "c-erle", x: 0.27, y: 0.33 });
  assert.deepEqual(unmatched, ["Landhaus"]);
  assert.deepEqual(ambiguous, []);
});

test("a name shared by several places without a parent is reported, not guessed", () => {
  const { anchors, ambiguous } = matchMapPins(parseMapPins("name,x,y\nLiesech,0.2,0.6\n"), places);
  assert.deepEqual(anchors, []);
  assert.deepEqual(ambiguous, ["Liesech"]);
});

test("CSV pins read quoted cells and an inside column", () => {
  const pins = parseMapPins('\uFEFFName,Inside,X,Y\r\n"Erlefurt","Nordenland",0.265,0.328\r\n');
  assert.deepEqual(pins, [{ name: "Erlefurt", inside: "Nordenland", x: 0.265, y: 0.328 }]);
});

test("bad files are refused with a usable message", () => {
  assert.throws(() => parseMapPins("{nope"), /not valid JSON/);
  assert.throws(
    () =>
      parseMapPins('{"format":"lootsplit.map-pins","version":1,"pins":[{"name":"A","x":2,"y":0}]}'),
    /between 0 and 1/,
  );
  assert.throws(() => parseMapPins("place,left,top\nA,1,1"), /header row/);
  assert.throws(() => parseMapPins("name,x,y\nA,abc,0.5"), /Row 2/);
});

test("merging moves anchored places and adds the rest", () => {
  const { anchors, added, moved } = mergeMapPins(
    [
      { locationId: "c-erle", x: 0.1, y: 0.1 },
      { locationId: "r-kan", x: 0.6, y: 0.1 },
    ],
    [
      { locationId: "c-erle", x: 0.27, y: 0.33 },
      { locationId: "t-crow", x: 0.63, y: 0.49 },
    ],
  );
  assert.equal(added, 1);
  assert.equal(moved, 1);
  assert.deepEqual(anchors, [
    { locationId: "c-erle", x: 0.27, y: 0.33 },
    { locationId: "r-kan", x: 0.6, y: 0.1 },
    { locationId: "t-crow", x: 0.63, y: 0.49 },
  ]);
});
