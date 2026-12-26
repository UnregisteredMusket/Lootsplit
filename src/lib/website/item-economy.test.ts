import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ECONOMY, priceBasis, searchItems, shopRarity, simulate } from "./item-economy.ts";
import { PUBLIC_ITEMS } from "./public-items.ts";
import { scalePrice, BUY_RATE } from "../quire/scale.ts";

const item = (slug: string) => PUBLIC_ITEMS.find((i) => i.slug === slug)!;

test("a shop's price in the look-up is the app's own scalePrice, to the copper", () => {
  for (const slug of ["longsword", "component-pouch", "gauntlets-of-ogre-power", "dancing-longsword", "potion-of-healing"]) {
    const it = item(slug);
    for (const wealth of ["poor", "modest", "rich", "princely"] as const)
      for (const season of [0, 1, 2, 3, 4]) {
        const settings = { ...DEFAULT_ECONOMY, wealth, season, war: 1.5, shortage: 0.5, roads: 0.5, inflation: 1.2 };
        const sim = simulate(it, settings)!;
        assert.equal(sim.copper, scalePrice(it.copper, { wealth, rarity: shopRarity(it), priceScale: 1, category: it.shop, realm: settings }), `${slug} ${wealth} ${season}`);
        assert.equal(sim.buysCopper, Math.round(it.copper * BUY_RATE[wealth]));
        assert.equal(sim.seasons.find((s) => s.current)!.copper, sim.copper);
        assert.ok(Number.isSafeInteger(sim.copper) && sim.copper > 0);
      }
  }
});

test("with every modifier at its default, an ordinary item in a modest shop costs its book price", () => {
  const sim = simulate(item("longsword"), DEFAULT_ECONOMY)!;
  assert.equal(sim.copper, 1500);
  assert.deepEqual(sim.lines, [{ label: "List price", text: "15 gp" }]);
  assert.equal(sim.seasons.length, 5);
});

test("the black market adds the app's default premium, and the list says so", () => {
  const plain = simulate(item("longsword"), DEFAULT_ECONOMY)!, black = simulate(item("longsword"), { ...DEFAULT_ECONOMY, blackMarket: true })!;
  assert.equal(black.copper, Math.round(plain.copper * 1.5));
  assert.ok(black.lines.some((l) => l.label === "Black market" && l.text === "+50%"));
});

test("keeping an item's real value re-prices it when a gold piece is worth more or less", () => {
  // The standard gold piece is $100; at $50 a gold piece buys half as much, so the price doubles.
  const half = simulate(item("longsword"), { ...DEFAULT_ECONOMY, gpDollars: 50, keepRealValue: true })!;
  assert.equal(half.listCopper, 3000);
  const same = simulate(item("longsword"), { ...DEFAULT_ECONOMY, gpDollars: 50 })!;
  assert.equal(same.listCopper, 1500, "the value of a gold piece alone never changes a gold price, as in the app");
});

test("an item the books give no price has no simulation, and says why", () => {
  const scroll = item("spell-scroll-1st-level");
  assert.equal(simulate(scroll, DEFAULT_ECONOMY), undefined);
  assert.match(priceBasis(scroll), /no single price/);
  assert.match(priceBasis(item("gauntlets-of-ogre-power")), /of an Uncommon magic item/);
});

test("search ranks an exact name first and needs two letters", () => {
  assert.deepEqual(searchItems(PUBLIC_ITEMS, "l"), []);
  assert.equal(searchItems(PUBLIC_ITEMS, "longsword")[0].slug, "longsword");
  assert.ok(searchItems(PUBLIC_ITEMS, "ogre power").some((i) => i.slug === "gauntlets-of-ogre-power"));
  assert.ok(searchItems(PUBLIC_ITEMS, "pouch component").some((i) => i.slug === "component-pouch"));
  assert.ok(searchItems(PUBLIC_ITEMS, "sword", 5).length === 5);
});

test("the sliders' words: every quarter step has a name; the price lines name the level", async () => {
  const { LEVELS, levelName, inflationName } = await import("./economy-levels.ts");
  for (const list of Object.values(LEVELS)) assert.equal(list.length, 9);
  assert.equal(levelName("war", 0), "Peace");
  assert.equal(levelName("war", 1), "Regional conflict");
  assert.equal(levelName("war", 2), "Total war");
  assert.equal(levelName("roads", 1), "Normal traffic");
  assert.equal(inflationName(1), "Stable coin");
  assert.equal(inflationName(2.5), "Hyperinflation");
  const sword = PUBLIC_ITEMS.find((i) => i.name === "Longsword" && i.copper)!;
  const sim = simulate(sword, { ...DEFAULT_ECONOMY, war: 2 })!;
  assert.ok(sim.lines.some((l) => /^War: Total war$/.test(l.label) && /^\+/.test(l.text)), JSON.stringify(sim.lines));
});
