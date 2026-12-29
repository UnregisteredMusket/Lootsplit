import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildPublicItems, itemsSitemap, publicItemsModule, RARITY_VALUE_GP } from "../../../scripts/build-public-items.mjs";
import { deploymentOrigins } from "../deployment/origins.mjs";
import { isPublicPage, pageRobots, canonicalPublicUrl } from "../deployment/public-urls.mjs";
import { PUBLIC_ITEMS } from "./public-items.ts";
import { descriptionBlocks, emphasisRuns, loadPublicItem, publicItem } from "./public-item-detail.ts";

const root = new URL("../../../", import.meta.url);
const rowsFor = async (section: string) => JSON.parse(readFileSync(new URL(`src/lib/quire/srd/${section}.json`, root), "utf8")).rows;

test("the committed index and item sitemap are what the builder makes from the bundled SRD files", () => {
  const items = buildPublicItems();
  assert.equal(readFileSync(new URL("src/lib/website/public-items.ts", root), "utf8"), publicItemsModule(items), "run: node scripts/build-public-items.mjs");
  assert.equal(readFileSync(new URL("public/sitemap-items.xml", root), "utf8"), itemsSitemap(items), "run: node scripts/build-public-items.mjs");
  assert.equal(PUBLIC_ITEMS.length, items.length);
});

test("every item has one address of its own, a whole-copper price or a reason for none, and only SRD sources", () => {
  const slugs = new Set<string>();
  for (const item of PUBLIC_ITEMS) {
    assert.match(item.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, item.name);
    assert.ok(!slugs.has(item.slug), item.slug); slugs.add(item.slug);
    assert.ok(Number.isSafeInteger(item.copper) && item.copper >= 0, item.name);
    assert.equal(item.copper === 0, item.basis === "none" || item.basis === "priceless", item.name);
    for (const [section] of item.refs) assert.match(section, /^(items|magicitems)-srd-(2014|2024)$/, item.name);
  }
  assert.ok(PUBLIC_ITEMS.length > 1000);
});

test("prices follow the books: gear at its listed cost, magic items at the SRD 5.2.1 value for their rarity", () => {
  const at = (slug: string) => publicItem(slug)!;
  assert.deepEqual([at("longsword").copper, at("longsword").basis], [1500, "book"]);
  assert.deepEqual([at("component-pouch").copper, at("plate-armor").copper], [2500, 150000]);
  assert.deepEqual([at("gauntlets-of-ogre-power").copper, at("gauntlets-of-ogre-power").basis], [RARITY_VALUE_GP.uncommon * 100, "rarity"]);
  // As in the SRD's own example: a Rare item's value plus the cost of plate armor is 5,500 gp.
  const plate = at("armor-of-resistance-plate");
  assert.deepEqual([plate.rarity, plate.copper, plate.basis], ["rare", 550000, "rarity-base"]);
  const potion = PUBLIC_ITEMS.find((i) => i.basis === "rarity-half" && i.rarity === "rare")!;
  assert.equal(potion.copper, 200000, potion.name);
  assert.equal(PUBLIC_ITEMS.filter((i) => i.rarity === "artifact").every((i) => i.basis === "priceless"), true);
});

test("item pages are public pages with a canonical address; the sitemap lists each once on the website", () => {
  for (const slug of ["longsword", "gauntlets-of-ogre-power"]) {
    assert.ok(isPublicPage(`/items/${slug}`)); assert.equal(pageRobots(`/items/${slug}`), "");
    assert.equal(canonicalPublicUrl(`/items/${slug}/`), `${deploymentOrigins.website}/items/${slug}`);
  }
  for (const path of ["/items/Longsword", "/items/a/b", "/items/..", "/items/%2e", "/itemsx"]) assert.equal(pageRobots(path), "noindex", path);
  assert.ok(isPublicPage("/items"));
  const locs = [...itemsSitemap(PUBLIC_ITEMS).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locs.length, PUBLIC_ITEMS.length); assert.equal(new Set(locs).size, locs.length);
  assert.ok(locs.every((l) => l.startsWith(`${deploymentOrigins.website}/items/`)));
});

test("an item page reads its text from each SRD that has the item, with the SRD's credit", async () => {
  const sword = (await loadPublicItem("longsword", rowsFor))!;
  assert.deepEqual(sword.sources.map((s) => s.edition), ["5.2", "5.1"]);
  assert.equal(sword.sources[0].type, "Martial melee weapon");
  assert.deepEqual(sword.sources[0].facts, [
    { label: "Damage", value: "1d8" },
    { label: "Damage type", value: "Slashing" },
    { label: "Properties", value: "Versatile (1d10)" },
    { label: "Mastery", value: "Sap" },
    { label: "Weight", value: "3 lb" },
  ]);
  // SRD 5.1 has no weapon mastery: its own facts say so by leaving it out.
  assert.deepEqual(sword.sources[1].facts.map((f) => f.label), ["Damage", "Damage type", "Properties", "Weight"]);
  assert.match(sword.sources[0].attribution, /System Reference Document 5\.2 .*Creative Commons Attribution 4\.0/);
  assert.doesNotMatch(sword.sources[0].attribution, /Open5e|Lootsplitter/);
  const gauntlets = (await loadPublicItem("GAUNTLETS-OF-OGRE-POWER", rowsFor))!;
  assert.match(gauntlets.sources[0].description, /Strength is 19/);
  assert.equal(gauntlets.sources[0].type, "Wondrous item, uncommon (requires attunement)");
  assert.deepEqual(gauntlets.sources[0].facts, [{ label: "Rarity", value: "Uncommon" }, { label: "Attunement", value: "Required" }], "no weight row when the book gives none");
  assert.equal(await loadPublicItem("no-such-item", rowsFor), null);
  for (const item of PUBLIC_ITEMS.filter((_, i) => i % 40 === 0)) assert.ok((await loadPublicItem(item.slug, rowsFor))!.sources.length >= 1, item.slug);
});

test("descriptions become paragraphs, lists and tables", () => {
  const blocks = descriptionBlocks("First line\nstill first.\n\n| d100 | Effect |\n|---|---|\n| 01 | Boom |\n| 02 | Fizz |\n\n- one\n- two\n\nLast.");
  assert.deepEqual(blocks, [{ kind: "p", text: "First line still first." }, { kind: "table", head: ["d100", "Effect"], rows: [["01", "Boom"], ["02", "Fizz"]] }, { kind: "list", items: ["one", "two"] }, { kind: "p", text: "Last." }]);
  assert.deepEqual(emphasisRuns("A **bold** word"), [["A ", false], ["bold", true], [" word", false]]);
});
