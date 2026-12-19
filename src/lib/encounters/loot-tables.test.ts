import assert from "node:assert/strict";
import test from "node:test";
import {
  biomesOf,
  buildRegionalTable,
  fitToDie,
  lootTier,
  scoreItem,
  srdCandidate,
  tableCover,
  tableRanges,
  type EnemyContext,
  type LootCandidate,
  type RegionContext,
} from "./loot-tables.ts";

test("a table's results take runs of numbers on its die, with their chances", () => {
  const entries = [{ weight: 3 }, { weight: 1 }, { weight: 2 }];
  assert.deepEqual(tableRanges(entries), [
    { from: 1, to: 3, chance: 0.5 },
    { from: 4, to: 4, chance: 1 / 6 },
    { from: 5, to: 6, chance: 1 / 3 },
  ]);
  // No die named: the total of the weights is the die, as before.
  assert.deepEqual(tableCover({ entries }), { die: 6, covered: 6, state: "exact" });
  assert.deepEqual(tableCover({ die: 20, entries }), { die: 20, covered: 6, state: "short" });
  assert.deepEqual(tableCover({ die: 4, entries }), { die: 4, covered: 6, state: "over" });
});

test("fit to a die keeps proportions, gives every result a number and covers the die exactly", () => {
  const fitted = fitToDie([{ weight: 3, n: "a" }, { weight: 1, n: "b" }, { weight: 2, n: "c" }], 20);
  assert.deepEqual(fitted.map((e) => e.weight), [9, 4, 7]);
  assert.equal(fitted.reduce((sum, e) => sum + e.weight, 0), 20);
  assert.deepEqual(fitted.map((e) => e.n), ["a", "b", "c"]);
  for (const die of [4, 6, 8, 10, 12, 20, 100])
    for (const count of [1, 2, 3, 4])
      assert.equal(fitToDie(Array.from({ length: count }, (_, i) => ({ weight: i * 7 + 1 })), die).reduce((s, e) => s + e.weight, 0), die);
  // More results than numbers: the first four get one each; the rest stay for the DM to remove.
  const crowded = fitToDie([{ weight: 5 }, { weight: 5 }, { weight: 5 }, { weight: 5 }, { weight: 9 }], 4);
  assert.deepEqual(crowded.map((e) => e.weight), [1, 1, 1, 1, 9]);
  assert.deepEqual(fitToDie([], 6), []);
});

const item = (name: string, category: string, rarity: LootCandidate["rarity"], from: LootCandidate["from"] = "srd", notes = ""): LootCandidate => ({
  name, category, rarity, copper: 100, notes, catalogId: from === "catalog" ? `c-${name}` : "", from,
});
const port: RegionContext = {
  places: [
    { name: "The Drowned Docks", kind: "area", description: "Rotting piers." },
    { name: "Port Vex", kind: "city", description: "A harbor city on the reef coast." },
    { name: "Sapphire Coast", kind: "region", description: "" },
  ],
  localItems: new Set(["fishing net", "pearl"]),
  localCategories: new Map([["provisions", 4]]),
};
const nowhere: RegionContext = { places: [], localItems: new Set(), localCategories: new Map() };
const pirates: EnemyContext = { types: ["humanoid"], environments: ["coast"], highestCr: 2 };
const wolves: EnemyContext = { types: ["beast"], environments: ["forest"], highestCr: 1 };

test("the kind of country comes from the places' own words, then from where the enemies live", () => {
  assert.deepEqual(biomesOf(port, wolves), ["coast", "urban"]);
  assert.deepEqual(biomesOf(nowhere, wolves), ["forest"]);
  assert.deepEqual(biomesOf(nowhere, { types: [], environments: [], highestCr: 0 }), []);
  assert.deepEqual([0, 4, 5, 10, 11, 16, 17, 30].map(lootTier), [1, 1, 2, 2, 3, 3, 4, 4]);
});

test("an item scores for being local, fitting the country and fitting the enemies, with reasons", () => {
  const biomes = biomesOf(port, pirates);
  const net = scoreItem(item("Fishing net", "provisions", "common", "catalog"), port, pirates, biomes);
  assert.deepEqual(net.reasons, ["in this campaign's catalog", "sold in Sapphire Coast", "fits coast country", "fits humanoid enemies"]);
  assert.equal(net.score, 1 + 1 + 3 + 2 + 2);
  const plain = scoreItem(item("Abacus", "tools", "common"), nowhere, { types: [], environments: [], highestCr: 0 }, []);
  assert.deepEqual([plain.score, plain.reasons], [1, []]);
  // Beasts leave hides, not longswords; nobody loots a galley.
  const sword = item("Longsword", "weapon", "common");
  assert.ok(scoreItem(sword, nowhere, wolves, ["forest"]).score < 0.5);
  assert.ok(scoreItem(sword, nowhere, pirates, ["coast"]).score >= 3);
  assert.ok(scoreItem(item("Wolf pelt", "trade good", "common"), nowhere, wolves, ["forest"]).score >= 3);
  assert.ok(scoreItem(item("Galley", "waterborne vehicle", "common"), port, pirates, biomes).score < 1);
  // Beasts led by a humanoid: made goods are back.
  assert.ok(scoreItem(sword, nowhere, { types: ["beast", "humanoid"], environments: [], highestCr: 1 }, []).score >= 3);
});

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const stock: LootCandidate[] = [
  ...["Fishing net", "Rope", "Rations", "Dagger", "Lantern", "Pearl", "Cutlass", "Waterskin", "Torch", "Hook"].map((n) => item(n, "adventuring gear", "common")),
  ...["Potion of Healing", "Cloak of the Manta Ray", "Trident +1"].map((n) => item(n, "wondrous item", "uncommon")),
  ...["Ring of Swimming", "Cape of the Mountebank"].map((n) => item(n, "ring", "rare")),
  item("Staff of the Magi", "staff", "magic"),
];

test("a regional table covers its die exactly, commonest first, by the fight's tier", () => {
  for (const die of [4, 6, 8, 10, 12, 20, 100] as const)
    for (const seed of [1, 2, 3]) {
      const t = buildRegionalTable({ die, items: stock, region: port, enemies: pirates, rng: seeded(seed) });
      assert.equal(t.entries.reduce((sum, e) => sum + e.weight, 0), die, `d${die} seed ${seed}`);
      assert.ok(t.entries.every((e) => e.weight >= 1));
      assert.equal(new Set(t.entries.map((e) => e.item.name)).size, t.entries.length, "no result twice");
      const order = t.entries.map((e) => ["common", "uncommon", "rare", "magic"].indexOf(e.item.rarity));
      assert.deepEqual(order, [...order].sort((a, b) => a - b));
      // A challenge 2 fight: nothing of the rarest kind.
      assert.ok(t.entries.every((e) => e.item.rarity !== "magic"));
    }
  // The same draw twice gives the same table.
  assert.deepEqual(
    buildRegionalTable({ die: 20, items: stock, region: port, enemies: pirates, rng: seeded(7) }),
    buildRegionalTable({ die: 20, items: stock, region: port, enemies: pirates, rng: seeded(7) }),
  );
  // Tier 1 on a d20: about 70% common, and the rest less common.
  const low = buildRegionalTable({ die: 20, items: stock, region: port, enemies: pirates, rng: seeded(4) });
  const numbers = (t: typeof low, r: string) => t.entries.filter((e) => e.item.rarity === r).reduce((s, e) => s + e.weight, 0);
  assert.ok(numbers(low, "common") >= 12 && numbers(low, "common") <= 16, String(numbers(low, "common")));
  // A challenge 18 fight holds more of the rarer kinds than a challenge 2 one.
  const high = buildRegionalTable({ die: 20, items: stock, region: port, enemies: { ...pirates, highestCr: 18 }, rng: seeded(4) });
  assert.equal(high.tier, 4);
  assert.ok(numbers(high, "common") < numbers(low, "common"));
  assert.ok(numbers(high, "magic") >= 1);
});

test("the campaign's own item wins over the SRD's, local items are drawn far more often, and thin stock still works", () => {
  const own = item("Rope", "general", "common", "catalog");
  const t = buildRegionalTable({ die: 100, items: [...stock, own], region: port, enemies: pirates, rng: seeded(3) });
  const rope = t.entries.find((e) => e.item.name === "Rope");
  if (rope) assert.equal(rope.item.from, "catalog");
  // Over many draws of a small table, the item the region's shops sell turns up more than a plain one.
  let local = 0,
    plain = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const drawn = buildRegionalTable({ die: 4, items: stock, region: port, enemies: { types: [], environments: [], highestCr: 0 }, rng: seeded(seed) });
    if (drawn.entries.some((e) => e.item.name === "Pearl")) local++;
    if (drawn.entries.some((e) => e.item.name === "Torch")) plain++;
  }
  assert.ok(local > plain * 1.5, `${local} against ${plain}`);
  // Only rare things to offer: they take the whole die. Nothing to offer: an empty table.
  const rare = buildRegionalTable({ die: 6, items: stock.filter((i) => i.rarity === "rare"), region: nowhere, enemies: pirates, rng: seeded(1) });
  assert.deepEqual(rare.entries.map((e) => e.weight).reduce((a, b) => a + b, 0), 6);
  assert.deepEqual(buildRegionalTable({ die: 6, items: [], region: nowhere, enemies: pirates }).entries, []);
});

test("bundled SRD rows become candidates", () => {
  assert.deepEqual(srdCandidate({ name: "Amulet", desc: "Can be used as a holy symbol.", cost: "5.00", category: { name: "Adventuring Gear" } }), {
    name: "Amulet", category: "adventuring gear", rarity: "common", copper: 500, notes: "Can be used as a holy symbol.", catalogId: "", from: "srd",
  });
  const belt = srdCandidate({ name: "Belt of Frost Giant Strength", desc: "", cost: "0.00", category: { name: "Wondrous Item" }, rarity: { name: "Very Rare" }, requires_attunement: true })!;
  assert.deepEqual([belt.rarity, belt.copper, belt.requiresAttunement], ["magic", 0, true]);
  assert.equal(srdCandidate({ name: "Wand", rarity: { name: "Uncommon" } })!.rarity, "uncommon");
  assert.equal(srdCandidate({ name: "Ring", rarity: { name: "Rare" } })!.rarity, "rare");
  assert.equal(srdCandidate({ name: "" }), null);
});
