// Generator foundation (owner, 2026-12-08): "If I add a custom item it should be usable in the
// generator with a checkbox. Yes the campaign should be editable by name list and shop types."
import test from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import {
  addLexemeRows,
  blankPurse,
  listLexicon,
  loadShopTypes,
  removeNameList,
  renameNameList,
  restore,
  saveShopTypes,
  snapshot,
  type QuireFile,
} from "./economy.ts";
import { composeShelf } from "./compose.ts";
import {
  generatedName,
  namesFrom,
  nameListsOf,
  readShopTypes,
  shopTypeCategory,
  validateShopTypes,
  type ShopType,
} from "./generator-settings.ts";
import { DEFAULT_REALM } from "./scale.ts";
import { rngFrom } from "./names.ts";
import type { CatalogItem, Lexeme } from "./types.ts";

const item = (id: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id,
  name: id,
  category: "general",
  rarity: "common",
  baseCopper: 100,
  notes: "",
  origin: "hand",
  service: false,
  ...extra,
});
const flags = { common: true, uncommon: true, rare: true, magic: true };
const shelf = (catalog: CatalogItem[], extra: object = {}) =>
  composeShelf(
    catalog,
    { category: "mixed", wealth: "modest", flags, priceScale: 1, depth: 1, realm: DEFAULT_REALM, selection: "all", ...extra },
    rngFrom(1),
  ).map((line) => line.name);
const outfitter: ShopType = {
  id: "outfitter",
  name: "Jungle outfitter",
  categories: ["provisions"],
  itemIds: ["machete"],
};

test("an item with Use in generators cleared never goes on a generated shelf; custom items do", () => {
  const catalog = [item("rope"), item("homebrew charm", { origin: "hand" }), item("secret", { generator: false })];
  assert.deepEqual(shelf(catalog), ["homebrew charm", "rope"]);
});

test("a shop type stocks its categories and its chosen items, never unticked ones", () => {
  const catalog = [
    item("rations", { category: "provisions" }),
    item("machete", { category: "smith" }),
    item("sword", { category: "smith" }),
    item("bad jerky", { category: "provisions", generator: false }),
  ];
  assert.deepEqual(shelf(catalog, { shopType: outfitter }), ["machete", "rations"]);
  assert.equal(shopTypeCategory(outfitter), "mixed");
  assert.equal(shopTypeCategory({ ...outfitter, itemIds: [] }), "provisions");
});

test("shop types are checked before saving and read leniently", () => {
  assert.throws(() => validateShopTypes([{ ...outfitter, categories: [], itemIds: [] }]), /at least one/);
  assert.throws(() => validateShopTypes([outfitter, { ...outfitter, id: "two", name: "jungle OUTFITTER" }]), /own name/);
  assert.deepEqual(readShopTypes([outfitter, { nope: true }, outfitter]), [outfitter]);
  assert.deepEqual(readShopTypes("junk"), []);
});

test("a chosen name list is used every time; without one the old 60 % mix stays", () => {
  const lexicon: Lexeme[] = [
    { id: "1", name: "Itzel", kind: "person", bookId: "", notes: "", list: "Jungle" },
    { id: "2", name: "Tomas Reed", kind: "person", bookId: "", notes: "" },
  ];
  assert.deepEqual(nameListsOf(lexicon), ["Jungle"]);
  for (let seed = 0; seed < 30; seed += 1)
    assert.equal(generatedName(lexicon, "person", "Jungle", () => "built-in", rngFrom(seed)), "Itzel");
  // A list with none of that kind falls back to every saved name of the kind.
  assert.deepEqual(namesFrom(lexicon, "place", "Jungle"), []);
  assert.equal(namesFrom(lexicon, "person", "Nowhere").length, 2);
  const mixed = new Set(Array.from({ length: 40 }, (_, seed) => generatedName(lexicon, "person", undefined, () => "built-in", rngFrom(seed))));
  assert.ok(mixed.has("built-in"));
});

test("name lists and shop types are saved with the campaign and restored from its backup", async () => {
  const base: QuireFile = { kind: "quire", version: 2, exportedAt: 1, books: [], articles: [],
    purses: [{ ...blankPurse("character"), id: "hero" }], holdings: [], shops: [], stock: [], ledger: [] };
  await restore(base);
  assert.equal(
    await addLexemeRows([
      { name: "Itzel", kind: "person", bookId: "", notes: "", list: "Jungle" },
      { name: "Itzel", kind: "person", bookId: "", notes: "", list: "Coast" },
      { name: "Itzel", kind: "person", bookId: "", notes: "", list: "Jungle" },
    ]),
    2,
  );
  await saveShopTypes([outfitter]);
  const file = await snapshot();
  assert.deepEqual(file.shopTypes, [outfitter]);
  assert.equal(await renameNameList("Coast", "Jungle"), 1);
  assert.equal(await removeNameList("Jungle"), 2);
  assert.equal((await listLexicon()).length, 0);
  await restore(base);
  assert.deepEqual(await loadShopTypes(), []);
  await restore(file);
  assert.deepEqual(await loadShopTypes(), [outfitter]);
  assert.deepEqual(nameListsOf(await listLexicon()), ["Coast", "Jungle"]);
  // An older backup (no shopTypes) restores without any.
  await assert.rejects(restore({ ...base, shopTypes: "junk" } as unknown as QuireFile), /shop types/);
});
