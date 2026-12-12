import assert from "node:assert/strict";
import { test } from "node:test";
import { itemHits, priceIndexSeries, priceIndexWindow, shopSummary, sortShops } from "./market-view.ts";
import type { Shop, StockLine } from "./types.ts";

const shop = (id: string, extra: Partial<Shop> = {}): Shop => ({
  id, name: id, keeper: "", place: "", notes: "", sellRate: 1, buyRate: 0.5, wealth: "modest" as Shop["wealth"], category: "mixed", priceScale: 1, ...extra,
});
const line = (id: string, shopId: string, name: string, copper: number, quantity: number | null): StockLine => ({
  id, shopId, name, copper, quantity, notes: "", baseCopper: copper, rarity: "common",
});

test("the price index follows recorded inflation changes and ends at today's level", () => {
  const events = [
    { at: 100, kind: "prices", change: { entity: "realm", before: { inflation: 1 }, after: { inflation: 1.05 } } },
    { at: 50, kind: "management" },
    { at: 200, kind: "prices", change: { entity: "realm", before: { inflation: 1.05 }, after: { inflation: 1.05, tax: 2 } } },
    { at: 300, kind: "prices", change: { entity: "stock", before: { copper: 1 }, after: { copper: 2 } } },
    { at: 400, kind: "prices", change: { entity: "realm", before: { inflation: 1.05 }, after: { inflation: 0.9 } } },
  ];
  assert.deepEqual(priceIndexSeries(events, 0.9, 500), [
    { at: 100, percent: 100 },
    { at: 100, percent: 105 },
    { at: 400, percent: 90 },
    { at: 500, percent: 90 },
  ]);
  assert.deepEqual(priceIndexSeries([], 1.1, 500), [{ at: 500, percent: 110 }]);
  assert.deepEqual(priceIndexWindow(priceIndexSeries(events, 0.9, 500), 250), [
    { at: 250, percent: 105 },
    { at: 400, percent: 90 },
    { at: 500, percent: 90 },
  ]);
});

test("shop summaries count sold-out lines and flag a nearly empty purse", () => {
  const stock = [line("a", "s", "Rope", 100, 0), line("b", "s", "Torch", 1, null), line("c", "s", "Bedroll", 100, 3), line("d", "t", "Rope", 90, 2)];
  assert.deepEqual(shopSummary(shop("s"), stock), { lines: 3, soldOut: 1, units: 3, purseLow: false });
  assert.equal(shopSummary(shop("s", { merchantPurse: 0 }), stock).purseLow, true);
  assert.equal(shopSummary(shop("s", { merchantPurse: 2000, merchantPurseRefill: 10000 }), stock).purseLow, true);
  assert.equal(shopSummary(shop("s", { merchantPurse: 2001, merchantPurseRefill: 10000 }), stock).purseLow, false);
});

test("item search lists matching stock across shops, in stock and cheapest first", () => {
  const shops = [shop("s"), shop("t", { sellRate: 1.5 }), shop("u")];
  const stock = [line("a", "s", "Hempen rope", 100, 0), line("d", "t", "Silk rope", 100, 2), line("e", "u", "Rope ladder", 120, 1), line("f", "u", "Torch", 1, 1)];
  assert.deepEqual(itemHits(shops, stock, " rope ").map((h) => h.line.id), ["e", "d", "a"]);
  assert.deepEqual(itemHits(shops, stock, "r"), []);
  // A shop the seat cannot see is not passed in, so its stock never appears.
  assert.deepEqual(itemHits([shops[0]!], stock, "rope").map((h) => h.line.id), ["a"]);
});

test("shops sort by name, sell rate or stock lines, pinned first", () => {
  const shops = [shop("b", { sellRate: 0.9 }), shop("a", { sellRate: 1.2 }), shop("c")];
  const stock = [line("1", "c", "x", 1, 1), line("2", "c", "y", 1, 1), line("3", "a", "z", 1, 1)];
  assert.deepEqual(sortShops(shops, stock, "name").map((s) => s.id), ["a", "b", "c"]);
  assert.deepEqual(sortShops(shops, stock, "cheapest").map((s) => s.id), ["b", "c", "a"]);
  assert.deepEqual(sortShops(shops, stock, "stock").map((s) => s.id), ["c", "a", "b"]);
  assert.deepEqual(sortShops(shops, stock, "name", ["c"]).map((s) => s.id), ["c", "a", "b"]);
});
