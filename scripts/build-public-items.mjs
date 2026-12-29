// Builds the public item look-up's index from the bundled SRD item files (owner, 2026-12-24:
// "a homepage feature … that allows item look up with price scale adjustments based on the value
// of 1 gp, as well as tapping into Lootsplitters current systems to simulate an economy for that
// item"). Writes:
//   src/lib/website/public-items.ts   one small row per item (name, address, price, quick facts),
//                                     for the look-up box, the item list and each item page's numbers
//   public/sitemap-items.xml          every item page's address, for search engines
// Run: node scripts/build-public-items.mjs   (scripts/public-items.test.mjs fails if either file
// is out of date with the SRD files). Both SRDs only; third-party books are not published here.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deploymentOrigins } from "../src/lib/deployment/origins.mjs";
import { itemFacts, itemGroup } from "../src/lib/website/item-facts.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
/** @param {string} name @returns {any[]} */
const rows = (name) => JSON.parse(readFileSync(`${root}src/lib/quire/srd/${name}.json`, "utf8")).rows;

/** SRD 5.2.1, "Magic Item Rarities and Values" (page 206), in gold pieces. Artifacts are priceless. */
/** @type {Record<string, number>} */
export const RARITY_VALUE_GP = { common: 100, uncommon: 400, rare: 4000, "very rare": 40000, legendary: 200000 };
/** The shop category the app prices each kind of item under (season, shortage, war, plague, roads). */
/** @type {Record<string, string>} */
const SHOP_FOR_GROUP = {
  Weapon: "smith", Armor: "smith", Ammunition: "smith", Shield: "smith",
  "Adventuring Gear": "general", "Equipment Pack": "general", Tools: "general", "Trade Good": "general",
  Poison: "apothecary", Potion: "apothecary",
  Mount: "stable", "Land Vehicle": "stable", "Waterborne Vehicle": "stable",
  Wand: "curios", Rod: "curios", Staff: "curios", Ring: "jewels", "Wondrous Item": "curios", "Spellcasting Focus": "curios",
  Scroll: "scribe",
};
/** @param {unknown} name */
const slugOf = (name) => String(name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
/** @param {unknown} cost */
const copperOf = (cost) => { const n = Math.round(Number(cost) * 100); return Number.isSafeInteger(n) && n > 0 ? n : 0; };

/** The index rows, in name order. One row per distinct name; SRD 5.2 leads where both have it. */
/** @param {(section: string) => any[]} [read] @returns {any[]} */
export function buildPublicItems(read = rows) {
  const sources = [["items", "srd-2024"], ["items", "srd-2014"], ["magicitems", "srd-2024"], ["magicitems", "srd-2014"]];
  const gearCost = new Map();
  for (const [kind, edition] of sources.slice(0, 2)) for (const r of read(`${kind}-${edition}`)) gearCost.set(r.key, copperOf(r.cost));
  const bySlug = new Map();
  for (const [kind, edition] of sources)
    for (const r of read(`${kind}-${edition}`)) {
      const slug = slugOf(r.name);
      if (!slug) continue;
      // The SRD's own category (six thrown or swung goods are filed as weapons by the source).
      const group = itemGroup(r);
      const rarity = kind === "magicitems" ? String(r.rarity?.name ?? "").toLowerCase() : "";
      let copper = copperOf(r.cost), basis = copper ? "book" : "none";
      if (!copper && rarity === "artifact") basis = "priceless";
      else if (!copper && RARITY_VALUE_GP[rarity] && group !== "Scroll") {
        // SRD 5.2.1: halve the value of a consumable; a magic weapon or armour adds its base item's cost.
        const half = group === "Potion" || group === "Ammunition";
        const base = gearCost.get(r.weapon?.key ?? r.armor?.key ?? "") ?? 0;
        copper = (RARITY_VALUE_GP[rarity] * 100) / (half ? 2 : 1) + base;
        basis = half ? "rarity-half" : base ? "rarity-base" : "rarity";
      }
      const seen = bySlug.get(slug);
      if (seen) {
        seen.refs.push([`${kind}-${edition}`, r.key]);
        // A later book's price is kept beside the first when it differs (5.1 beside 5.2).
        if (copper && seen.copper && basis === "book" && seen.basis === "book" && copper !== seen.copper && !seen.other) seen.other = copper;
        if (!seen.rarity && rarity) seen.rarity = rarity;
        continue;
      }
      // The quick facts a list row shows (item-facts.mjs; the item page reads the same records).
      const quick = itemFacts(r);
      bySlug.set(slug, {
        slug, name: r.name, magic: kind === "magicitems", group, shop: SHOP_FOR_GROUP[group] ?? "general", rarity, copper, basis, other: 0,
        // A magic item's row says its rarity and attunement; its base weapon or armour is on its page.
        ...(kind === "items" && quick.summary ? { facts: quick.summary } : {}), ...(kind === "items" && quick.weight ? { weight: quick.weight } : {}), ...(quick.attunement ? { attune: true } : {}),
        refs: [[`${kind}-${edition}`, r.key]],
      });
    }
  return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.slug.localeCompare(b.slug));
}

/** @param {any[]} items */
export function publicItemsModule(items) {
  return `// Generated by scripts/build-public-items.mjs from the bundled SRD item files. Do not edit by hand.
// SRD 5.1 and SRD 5.2 by Wizards of the Coast LLC, CC-BY-4.0 (credited on each item page and in resources.ts).
export type PublicItem = {
  slug: string;
  name: string;
  /** A magic item (priced by rarity) or ordinary gear (priced by the book). */
  magic: boolean;
  /** The SRD's own category: Weapon, Adventuring Gear, Wondrous Item… */
  group: string;
  /** The shop category the app prices it under. */
  shop: "smith" | "general" | "apothecary" | "stable" | "curios" | "scribe" | "jewels";
  /** common, uncommon, rare, very rare, legendary, artifact, or "" for ordinary gear. */
  rarity: string;
  /** Whole copper; 0 when the books give no price. */
  copper: number;
  /** Where the price comes from. */
  basis: "book" | "rarity" | "rarity-half" | "rarity-base" | "priceless" | "none";
  /** The other SRD's book price in copper when it differs, else 0. */
  other: number;
  /** A weapon's or armour's own numbers, for a list row: "1d8 piercing · Ammunition (150/600), Heavy, Two-Handed". */
  facts?: string;
  /** Pounds, when the book gives a weight. */
  weight?: number;
  /** A magic item that requires attunement. */
  attune?: true;
  /** The bundled rows this item is drawn from: [section, key], the leading book first. */
  refs: [string, string][];
};
export const PUBLIC_ITEMS: PublicItem[] = ${JSON.stringify(items)};
`;
}
/** @param {{ slug: string }[]} items @param {string} [website] */
export function itemsSitemap(items, website = deploymentOrigins.website) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.map((i) => `  <url><loc>${website}/items/${i.slug}</loc></url>\n`).join("")}</urlset>\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const items = buildPublicItems();
  writeFileSync(`${root}src/lib/website/public-items.ts`, publicItemsModule(items));
  writeFileSync(`${root}public/sitemap-items.xml`, itemsSitemap(items));
  /** @param {string} k */
  const by = (k) => items.reduce((/** @type {Record<string, number>} */ m, i) => ((m[i[k]] = (m[i[k]] ?? 0) + 1), m), {});
  console.log(`${items.length} items`, by("basis"), by("shop"));
}
