import { test } from "node:test";
import assert from "node:assert/strict";
import { bookPacks, bookSheets, planBookEntries, priceCopper, readSources, BOOK_PACK_ID } from "./index-book-entries.ts";
import { previewResourcePack, resourceCombatant, type ResourceLibrary } from "./resource-packs.ts";
import { planIndexUpdate } from "./index-workbook-update.ts";
import { detectWorkbook } from "./import-detect.ts";
import type { SheetTable } from "./quest-import.ts";

const tables: SheetTable[] = [
  { name: "Places", rows: [["Place", "Type", "Inside", "Description"]] },
  {
    name: "Open5e · Monsters",
    rows: [
      ["Creature", "Kind", "Size, type, alignment", "CR", "XP", "AC", "HP", "Initiative", "Source", "PDF page", "Summary", "Status"],
      ["Coldfire Premonition", "Creature", "Gargantuan Elemental, Chaotic Evil", "13", "10,000", "17", "297", "2", "Saga of the Seasons p.203; The Raider's Guide to Valika p.163", "205; 165", "An elemental scourge.", "New"],
      ["Mjork Sootling", "Creature", "Tiny Elemental", "1/4", "50", "12", "7", "", "Saga of the Seasons p.223", "", "", ""],
      ["Tangle Weed", "Creature", "Medium plant", "1", "200", "12", "30", "1", "Saga of the Seasons p.236", "", "", ""],
    ],
  },
  { name: "Spells", rows: [["Spell", "Type", "Detail", "Source", "PDF page", "Summary"], ["Suffocate", "Spell", "3rd-level conjuration · Sorcerer, Warlock, Wizard", "Grim Hollow: The Players Guide p.127", "129", "Grasping hands."]] },
  { name: "Magic Items", rows: [["Item", "Type", "Detail", "Source"], ["Pale Coral", "Weapon (Rapier)", "Weapon (Rapier), Very Rare (Requires Attunement)", "Saga of the Seasons p.242"]] },
  { name: "Equipment", rows: [["Item", "Type", "Detail", "Source"], ["Blackpowder pistol", "Advanced weapon (ranged)", "200 gp · 2d4 piercing · 4 lb.", "Grim Hollow: The Players Guide p.131"], ["None", "", "", ""]] },
  { name: "Rules", rows: [["Rule", "Type", "Detail", "Source"], ["Grievous Wounds", "Optional rule", "", "Grim Hollow: The Campaign Guide p.215"]] },
];
// A campaign whose Monster Grimoire pack already has Tangle Weed.
const library: ResourceLibrary = {
  packs: [
    {
      format: "lootsplit.resource-pack", version: 1, id: "grimoire", revision: "1", title: "Monster Grimoire", description: "", attribution: "",
      entries: [{ id: "tw", kind: "creature", name: "Tangle Weed", text: "", sources: [{ book: "Grimoire", pdfPage: 1, printedPage: null }], warnings: [], tags: [], stats: { ac: 12, hp: 30, cr: 1, xp: 200, initiativeBonus: 1 } }],
    },
  ],
};

test("category sheets are found by name (with or without the Open5e prefix) and heading", () => {
  assert.deepEqual(bookSheets(tables).map((s) => [s.sheet, s.category, s.rows.length]), [
    ["Open5e · Monsters", "Monsters", 3],
    ["Magic Items", "Magic Items", 1],
    ["Spells", "Spells", 1],
    ["Equipment", "Equipment", 1],
    ["Rules", "Rules", 1],
  ]);
  assert.equal(detectWorkbook(tables).what, "Index workbook · 0 places, 3 monsters, 1 magic items, 1 spells, 1 equipment, 1 rules");
});

test("rows become creatures, items and references, skipping what a pack already has", () => {
  const plan = planBookEntries(tables, library);
  assert.deepEqual(plan.changes.map((c) => [c.group, c.name, c.entry.kind]), [
    ["Monsters", "Coldfire Premonition", "creature"],
    ["Monsters", "Mjork Sootling", "creature"],
    ["Magic Items", "Pale Coral", "item"],
    ["Spells", "Suffocate", "reference"],
    ["Equipment", "Blackpowder pistol", "item"],
    ["Rules", "Grievous Wounds", "reference"],
  ]);
  assert.deepEqual(plan.skipped, [{ sheet: "Open5e · Monsters", name: "Tangle Weed", reason: "Already in the resource pack Monster Grimoire." }]);
  const [premonition, sootling, coral, , pistol] = plan.changes.map((c) => c.entry);
  assert.deepEqual(premonition!.kind === "creature" && premonition!.stats, { ac: 17, hp: 297, cr: 13, xp: 10000, initiativeBonus: 2 });
  assert.deepEqual(premonition!.sources, [
    { book: "Saga of the Seasons", pdfPage: 205, printedPage: "203" },
    { book: "The Raider's Guide to Valika", pdfPage: 165, printedPage: "163" },
  ]);
  assert.equal(sootling!.kind === "creature" && sootling!.stats.cr, 0.25);
  assert.ok(plan.changes[1]!.lines.some((l) => /Missing initiativeBonus/.test(l.now)));
  assert.equal(coral!.kind === "item" && coral!.rarity, "very rare");
  assert.equal(pistol!.kind === "item" && pistol!.baseCopper, 20000);
  // Through the planner the index update uses, after the Places sheet.
  const all = planIndexUpdate(tables, { market: { currentLocationId: null, locations: [] }, npcs: [], shops: [], quests: [], draftOf: () => ({}) as never, library });
  assert.deepEqual(all.sheets, ["Places", "Open5e · Monsters", "Magic Items", "Spells", "Equipment", "Rules"]);
  assert.equal(all.changes.length, 6);
});

test("the chosen rows make a pack the import accepts; applying it again adds nothing", () => {
  const plan = planBookEntries(tables, library);
  const [pack] = bookPacks(plan.changes.map((c) => c.entry));
  assert.equal(pack!.id, BOOK_PACK_ID);
  assert.equal(previewResourcePack(library, pack!).status, "Import");
  const premonition = pack!.entries[0]!;
  assert.equal(premonition.kind === "creature" && resourceCombatant(pack!, premonition).ac, 17);
  const after: ResourceLibrary = { packs: [...library.packs, pack!] };
  assert.equal(planBookEntries(tables, after).changes.length, 0);
});

test("prices, sources and big imports", () => {
  assert.deepEqual([priceCopper("500 gp · 1d8"), priceCopper("3 sp"), priceCopper("1,200gp"), priceCopper("free")], [50000, 30, 120000, null]);
  assert.deepEqual(readSources("My Bestiary p.12", ""), [{ book: "My Bestiary", pdfPage: 12, printedPage: "12" }]);
  assert.deepEqual(readSources("", ""), [{ book: "Index workbook", pdfPage: 1, printedPage: null }]);
  const many = Array.from({ length: 1300 }, (_, i) => ({ id: `r${i}`, kind: "reference" as const, name: `Rule ${i}`, text: "x".repeat(900), sources: [{ book: "B", pdfPage: 1, printedPage: null }], warnings: [], tags: [] }));
  const packs = bookPacks(many);
  assert.ok(packs.length >= 2 && packs.every((p) => p.entries.length <= 1200 && JSON.stringify(p).length < 1_500_000));
  assert.equal(new Set(packs.map((p) => p.revision)).size, packs.length);
});

test("the same entry in two books becomes one entry citing both", () => {
  const twice: SheetTable[] = [
    { name: "Classes", rows: [["Option", "Type", "Detail", "Source", "PDF page"], ["Lich", "Transformation", "", "Grim Hollow: The Campaign Guide p.46", "52"], ["Lich", "Transformation", "More boons", "Grim Hollow: The Players Guide p.82", "84"]] },
  ];
  const plan = planBookEntries(twice, undefined);
  assert.equal(plan.changes.length, 1);
  assert.deepEqual(plan.changes[0]!.entry.sources.map((s) => [s.printedPage, s.pdfPage]), [["46", 52], ["82", 84]]);
  assert.match(plan.changes[0]!.entry.text, /Also in: Grim Hollow: The Players Guide p\.82/);
  assert.deepEqual(plan.skipped, []);
});
