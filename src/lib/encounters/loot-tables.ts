// Loot table improvements (owner, 2026-12-18 23:29 ET and his answers):
// - "Pick a die (d6, d20, d100)": a table can name its die; each result takes a run of numbers on
//   it, in order, and a table that does not cover its die exactly is flagged.
// - "Make the loot tables regional based on campaign data and pull items from the index and
//   open5e. Develop a logic system to use appropriate items.": `buildRegionalTable` chooses
//   results from the campaign's catalog and the bundled SRD items by where the encounter is, who
//   was fought and how dangerous they were. No AI and nothing fetched: it scores and draws.
// Pure functions. The DM reviews and edits everything it produces.

/** The dice a table can use. Absent on a table: the total of its weights is the die, as before. */
export const TABLE_DICE = [4, 6, 8, 10, 12, 20, 100] as const;
export type TableDie = (typeof TABLE_DICE)[number];
type Weighted = { weight: number };

/** Each result's run of numbers and its chance, in the table's order. */
export function tableRanges(entries: readonly Weighted[]): { from: number; to: number; chance: number }[] {
  const total = entries.reduce((sum, e) => sum + e.weight, 0);
  let next = 1;
  return entries.map((e) => {
    const from = next;
    next += e.weight;
    return { from, to: next - 1, chance: total ? e.weight / total : 0 };
  });
}
/** How a table's results sit on its die: exactly, short of it (numbers left over) or past it. */
export function tableCover(table: { die?: number; entries: readonly Weighted[] }): {
  die: number;
  covered: number;
  state: "exact" | "short" | "over";
} {
  const covered = table.entries.reduce((sum, e) => sum + e.weight, 0);
  const die = table.die ?? covered;
  return { die, covered, state: covered === die ? "exact" : covered < die ? "short" : "over" };
}
/**
 * Spreads a die's numbers over the results in proportion to their present weights, every result
 * keeping at least one number. With more results than numbers, the first `die` results get one
 * each and the rest are returned unchanged for the DM to remove (the table stays flagged).
 */
export function fitToDie<T extends Weighted>(entries: readonly T[], die: number): T[] {
  if (!entries.length) return [];
  if (entries.length >= die) return entries.map((e, i) => (i < die ? { ...e, weight: 1 } : e));
  const total = entries.reduce((sum, e) => sum + e.weight, 0) || entries.length;
  const spare = die - entries.length;
  const exact = entries.map((e) => (e.weight / total) * spare);
  const whole = exact.map(Math.floor);
  let left = spare - whole.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    whole[i]++;
    left--;
  }
  return entries.map((e, i) => ({ ...e, weight: 1 + whole[i] }));
}

// ---------------------------------------------------------------------------------------------
// Regional loot tables.

export type LootRarity = "common" | "uncommon" | "rare" | "magic";
/** One thing a table could hold, from the campaign's catalog or the bundled SRD. */
export type LootCandidate = {
  name: string;
  /** A catalog category (provisions, smith, …) or an SRD one (Weapon, Potion, …), lower case. */
  category: string;
  rarity: LootRarity;
  copper: number;
  notes: string;
  catalogId: string;
  from: "catalog" | "srd";
  requiresAttunement?: boolean;
};
export type RegionContext = {
  /** The place the encounter is at and the places it lies in, innermost first. */
  places: { name: string; kind: string; description: string }[];
  /** Names of items the shops of that region stock, lower case. */
  localItems: ReadonlySet<string>;
  /** How many stocked lines each category has in that region. */
  localCategories: ReadonlyMap<string, number>;
};
export type EnemyContext = {
  /** Creature types of the enemies (humanoid, beast, undead …), lower case. */
  types: string[];
  /** Where those creatures are found, from the SRD (forest, coast …), lower case. */
  environments: string[];
  highestCr: number;
};

/** The kinds of country the logic knows, with the words that give one away. */
const BIOME_WORDS: Record<string, string[]> = {
  jungle: ["jungle", "rainforest", "tropic"],
  coast: ["coast", "sea", "port", "harbor", "harbour", "island", "isle", "reef", "beach", "bay", "strait", "shore", "ocean", "dock", "wharf"],
  mountain: ["mountain", "peak", "cliff", "crag", "highland", "ridge", "summit", "hill"],
  desert: ["desert", "dune", "waste", "badland"],
  swamp: ["swamp", "marsh", "bog", "fen", "mire", "bayou"],
  forest: ["forest", "wood", "grove", "thicket"],
  underground: ["cave", "cavern", "underground", "mine", "crypt", "tomb", "catacomb", "dungeon", "sewer", "underdark", "tunnel"],
  arctic: ["arctic", "snow", "ice", "frozen", "tundra", "glacier", "frost"],
  grassland: ["grassland", "plain", "steppe", "prairie", "savanna", "meadow", "farmland"],
  urban: ["city", "town", "village", "market", "street", "district", "ward", "quarter", "urban"],
};
/** What tends to turn up in each kind of country: words looked for in an item's name or notes. */
const BIOME_ITEMS: Record<string, string[]> = {
  jungle: ["vine", "poison", "blowgun", "feather", "herb", "antitoxin", "machete", "net", "spear", "dart", "insect", "hammock", "healer"],
  coast: ["net", "pearl", "fish", "rope", "sail", "shell", "coral", "trident", "hook", "oar", "spyglass", "salt", "water breathing", "swimming", "harpoon"],
  mountain: ["pick", "ore", "climb", "piton", "fur", "rope", "hammer", "iron", "silver", "crampon", "goat"],
  desert: ["waterskin", "silk", "glass", "spice", "scimitar", "tent", "incense", "camel"],
  swamp: ["poison", "herb", "leech", "boat", "pole", "antitoxin", "net", "lantern"],
  forest: ["bow", "arrow", "herb", "wood", "hide", "leather", "quiver", "trap", "axe", "druid"],
  underground: ["torch", "lantern", "gem", "ore", "pick", "oil", "chain", "crowbar", "candle", "darkvision", "mushroom"],
  arctic: ["fur", "snowshoe", "oil", "harpoon", "blanket", "cold", "winter", "frost"],
  grassland: ["saddle", "lance", "bit and bridle", "feed", "wagon", "javelin", "sling"],
  urban: ["lock", "thieves", "jewel", "ring", "fine", "ink", "book", "perfume", "signet", "disguise", "forgery", "playing card", "dice"],
};
/**
 * What a kind of creature would have on it or in its lair: categories it favours, words looked
 * for in an item's name, and whether it carries made goods (weapons, armour, tools) at all.
 */
const ENEMY_LOOT: Record<string, { categories: string[]; words: string[]; madeGoods: boolean }> = {
  humanoid: { categories: ["weapon", "armor", "smith", "adventuring gear", "general", "provisions", "tools", "ammunition"], words: ["ration", "rope", "potion"], madeGoods: true },
  giant: { categories: ["weapon", "smith", "trade good", "provisions"], words: ["club", "boulder", "sack", "hide"], madeGoods: true },
  undead: { categories: ["jewels", "ring", "curios", "wondrous item", "scroll"], words: ["amulet", "ring", "holy", "burial", "bone", "candle", "signet"], madeGoods: true },
  fiend: { categories: ["curios", "wondrous item", "scroll", "weapon"], words: ["flame", "contract", "chain", "unholy"], madeGoods: true },
  celestial: { categories: ["curios", "wondrous item", "scroll", "potion"], words: ["holy", "healing", "light"], madeGoods: true },
  fey: { categories: ["curios", "wondrous item", "potion", "cloth"], words: ["charm", "flower", "silver", "elven"], madeGoods: true },
  dragon: { categories: ["jewels", "trade good", "wondrous item", "ring", "weapon", "armor", "rod", "staff", "wand"], words: ["gem", "gold", "crown", "art"], madeGoods: true },
  construct: { categories: ["tools", "smith", "wondrous item", "scribe"], words: ["gear", "iron", "manual", "tinker"], madeGoods: true },
  aberration: { categories: ["curios", "wondrous item", "scroll"], words: ["strange", "mind", "eye"], madeGoods: false },
  elemental: { categories: ["trade good", "jewels", "potion"], words: ["gem", "elemental", "resistance"], madeGoods: false },
  monstrosity: { categories: ["trade good", "apothecary", "poison"], words: ["hide", "fang", "venom", "horn", "feather"], madeGoods: false },
  beast: { categories: ["trade good", "apothecary", "provisions", "poison"], words: ["hide", "pelt", "fang", "claw", "meat", "venom", "antler", "ivory"], madeGoods: false },
  plant: { categories: ["apothecary", "provisions", "poison", "potion"], words: ["herb", "seed", "root", "spore", "sap"], madeGoods: false },
  ooze: { categories: ["apothecary", "poison", "potion"], words: ["acid", "vial", "slime"], madeGoods: false },
};
const MADE_GOODS = ["weapon", "armor", "shield", "smith", "tools", "ammunition", "cloth", "scribe", "stable", "land vehicle", "waterborne vehicle"];
const LARGE = ["land vehicle", "waterborne vehicle", "stable"];

/** The kinds of country a region is, from its places' own words and where its enemies live. */
export function biomesOf(region: RegionContext, enemies: EnemyContext): string[] {
  const text = region.places.map((p) => `${p.name} ${p.description}`).join(" ").toLowerCase();
  const found = new Set<string>();
  for (const [biome, words] of Object.entries(BIOME_WORDS))
    if (words.some((w) => new RegExp(`\\b${w}`).test(text))) found.add(biome);
  if (region.places.some((p) => p.kind === "city" || p.kind === "town")) found.add("urban");
  // The enemies' own country counts only when the places say nothing about theirs.
  if (!found.size)
    for (const env of enemies.environments)
      for (const [biome, words] of Object.entries(BIOME_WORDS))
        if (biome === env || words.some((w) => env.includes(w))) found.add(biome);
  return [...found].sort();
}
/** How dangerous the fight was, as the four treasure tiers (challenge 0–4, 5–10, 11–16, 17+). */
export function lootTier(highestCr: number): 1 | 2 | 3 | 4 {
  return highestCr >= 17 ? 4 : highestCr >= 11 ? 3 : highestCr >= 5 ? 2 : 1;
}
/** The share of a table each rarity gets at each tier. */
export const TIER_SHARES: Record<1 | 2 | 3 | 4, Record<LootRarity, number>> = {
  1: { common: 0.7, uncommon: 0.25, rare: 0.05, magic: 0 },
  2: { common: 0.5, uncommon: 0.3, rare: 0.15, magic: 0.05 },
  3: { common: 0.3, uncommon: 0.35, rare: 0.25, magic: 0.1 },
  4: { common: 0.15, uncommon: 0.3, rare: 0.35, magic: 0.2 },
};

/** How well one item suits the region and the enemies, with the reasons in words. */
export function scoreItem(
  item: LootCandidate,
  region: RegionContext,
  enemies: EnemyContext,
  biomes: readonly string[],
): { score: number; reasons: string[] } {
  const name = item.name.toLowerCase();
  // A catalog item's notes are the DM's own few words; an SRD description is long rules text
  // that mentions half the world, so only its name is read.
  const text = item.from === "catalog" ? `${name} ${item.notes.slice(0, 300).toLowerCase()}` : name;
  const reasons: string[] = [];
  let score = 1;
  if (item.from === "catalog") {
    score += 1;
    reasons.push("in this campaign's catalog");
  }
  if (region.localItems.has(name)) {
    score += 3;
    reasons.push(`sold in ${region.places[region.places.length - 1]?.name ?? "this region"}`);
  } else if ((region.localCategories.get(item.category) ?? 0) > 0) {
    score += 1;
    reasons.push(`${item.category} is traded here`);
  }
  for (const biome of biomes)
    if (BIOME_ITEMS[biome]?.some((w) => text.includes(w))) {
      score += 2;
      reasons.push(`fits ${biome} country`);
      break;
    }
  const kinds = enemies.types.map((t) => ENEMY_LOOT[t]).filter(Boolean);
  for (const [i, kind] of kinds.entries())
    if (kind.categories.includes(item.category) || kind.words.some((w) => name.includes(w))) {
      score += 2;
      reasons.push(`fits ${enemies.types.filter((t) => ENEMY_LOOT[t])[i]} enemies`);
      break;
    }
  // Creatures that carry no made goods leave none behind, unless someone who does was with them.
  if (kinds.length && kinds.every((k) => !k.madeGoods) && MADE_GOODS.includes(item.category)) score *= 0.15;
  // Nobody loots a galley off a goblin.
  if (LARGE.includes(item.category)) score *= 0.1;
  return { score, reasons };
}

export type RegionalEntry = { weight: number; item: LootCandidate; reasons: string[] };
export type RegionalTable = { die: TableDie; tier: 1 | 2 | 3 | 4; biomes: string[]; entries: RegionalEntry[] };
/** How many different results a table of each die holds. */
const RESULTS: Record<TableDie, number> = { 4: 4, 6: 6, 8: 6, 10: 8, 12: 8, 20: 10, 100: 12 };
const ORDER: LootRarity[] = ["common", "uncommon", "rare", "magic"];

/**
 * A loot table for one encounter in one region. Each rarity gets its tier's share of the die;
 * within a rarity the better-suited items are likelier to be drawn and take more of the numbers.
 * A rarity with nothing to offer hands its share to the next more common one. `rng` returns
 * 0 ≤ x < 1. The result always covers its die exactly, commonest first.
 */
export function buildRegionalTable(input: {
  die: TableDie;
  items: readonly LootCandidate[];
  region: RegionContext;
  enemies: EnemyContext;
  rng?: () => number;
}): RegionalTable {
  const rng = input.rng ?? Math.random;
  const tier = lootTier(input.enemies.highestCr);
  const biomes = biomesOf(input.region, input.enemies);
  // One of each name: the campaign's own item wins over the SRD's.
  const byName = new Map<string, LootCandidate>();
  for (const item of input.items) {
    const key = item.name.trim().toLowerCase();
    if (!key) continue;
    const had = byName.get(key);
    if (!had || (had.from === "srd" && item.from === "catalog")) byName.set(key, item);
  }
  const scored = [...byName.values()].map((item) => ({ item, ...scoreItem(item, input.region, input.enemies, biomes) }));
  const wanted = Math.min(RESULTS[input.die], input.die, scored.length);
  // How many results each rarity gets, most common first; a rarity without items passes its share down.
  const shares = { ...TIER_SHARES[tier] };
  for (let i = ORDER.length - 1; i > 0; i--)
    if (!scored.some((s) => s.item.rarity === ORDER[i])) {
      shares[ORDER[i - 1]] += shares[ORDER[i]];
      shares[ORDER[i]] = 0;
    }
  if (!scored.some((s) => s.item.rarity === "common")) {
    // No common items at all: the commonest rarity that has any takes the common share.
    const first = ORDER.find((r) => scored.some((s) => s.item.rarity === r));
    if (first) shares[first] += shares.common;
    shares.common = 0;
  }
  const entries: (RegionalEntry & { score: number; share: number })[] = [];
  let leftResults = wanted;
  const active = ORDER.filter((r) => shares[r] > 0);
  const shareTotal = active.reduce((sum, r) => sum + shares[r], 0) || 1;
  for (const [index, rarity] of active.entries()) {
    const pool = scored.filter((s) => s.item.rarity === rarity);
    const remainingRarities = active.length - index - 1;
    let count = Math.max(1, Math.round((shares[rarity] / shareTotal) * wanted));
    count = Math.min(count, pool.length, Math.max(1, leftResults - remainingRarities));
    if (leftResults <= 0) break;
    // Weighted draw without putting back: a better score is likelier, never certain.
    const bag = [...pool];
    for (let n = 0; n < count && bag.length; n++) {
      const total = bag.reduce((sum, s) => sum + s.score, 0);
      let at = rng() * total;
      let pick = bag.length - 1;
      for (let i = 0; i < bag.length; i++) {
        at -= bag[i].score;
        if (at < 0) {
          pick = i;
          break;
        }
      }
      const [chosen] = bag.splice(pick, 1);
      entries.push({ weight: 1, item: chosen.item, reasons: chosen.reasons, score: chosen.score, share: shares[rarity] / shareTotal });
    }
    leftResults = wanted - entries.length;
  }
  // Numbers: each rarity's share of the die, split inside the rarity by score.
  const sized = entries.map((e) => {
    const peers = entries.filter((p) => p.item.rarity === e.item.rarity);
    const peerScore = peers.reduce((sum, p) => sum + p.score, 0) || 1;
    return { ...e, weight: Math.max(0.0001, e.share * (e.score / peerScore)) };
  });
  const fitted = fitToDie(sized, input.die);
  return {
    die: input.die,
    tier,
    biomes,
    entries: fitted.map(({ weight, item, reasons }) => ({ weight, item, reasons })),
  };
}

/** SRD rarity names as the catalog's four. Mundane gear is common. */
export function srdRarity(name: string | undefined): LootRarity {
  const r = (name ?? "").toLowerCase();
  return r === "rare" ? "rare" : r === "very rare" || r === "legendary" || r === "artifact" ? "magic" : r === "uncommon" || r === "common" ? "uncommon" : "common";
}
/** A bundled SRD item or magic item as a candidate. `cost` is in gold pieces. */
export function srdCandidate(row: {
  name?: unknown;
  desc?: unknown;
  cost?: unknown;
  category?: { name?: unknown } | null;
  rarity?: { name?: unknown } | null;
  requires_attunement?: unknown;
}): LootCandidate | null {
  if (typeof row.name !== "string" || !row.name.trim()) return null;
  const gold = Number(row.cost);
  const magic = !!row.rarity;
  return {
    name: row.name.slice(0, 120),
    category: String(row.category?.name ?? "").toLowerCase(),
    rarity: magic ? srdRarity(typeof row.rarity?.name === "string" ? row.rarity.name : undefined) : "common",
    copper: Number.isFinite(gold) && gold > 0 ? Math.round(gold * 100) : 0,
    notes: typeof row.desc === "string" ? row.desc.slice(0, 2000) : "",
    catalogId: "",
    from: "srd",
    ...(row.requires_attunement === true ? { requiresAttunement: true } : {}),
  };
}
