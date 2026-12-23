import { BOOK_CATEGORIES } from "./index-book-entries.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { blankCommodities, blankIndexWorkbook, blankQuestList, INDEX_COLUMNS, INDEX_SHEETS, INDEX_MARKER, QUEST_LIST_COLUMNS } from "./blank-files.ts";
import { guessRole, readDelimited, readXlsx } from "./quest-import.ts";
import { planIndexUpdate } from "./index-workbook-update.ts";
import { parseCommodityImport } from "./commodity-import.ts";
import { columnName } from "./xlsx-write.ts";

test("column names run A…Z, AA…", () => {
  assert.deepEqual([0, 25, 26, 27, 701, 702].map(columnName), ["A", "Z", "AA", "AB", "ZZ", "AAA"]);
});

test("the blank index workbook reads back with the importer's headings and a marker", async () => {
  const tables = await readXlsx(blankIndexWorkbook());
  assert.deepEqual(tables.map((t) => t.name), ["Read me", "Places", "NPCs", "Shops", "Quests", ...BOOK_CATEGORIES, "Lootsplitter"]);
  for (const s of INDEX_SHEETS)
    assert.deepEqual(tables.find((t) => t.name === s)!.rows[0], INDEX_COLUMNS[s].map((c) => c.name));
  assert.equal(tables.at(-1)!.rows[0]![0], INDEX_MARKER);
  // Blank: the importer finds the sheets and nothing to do.
  const plan = planIndexUpdate(tables, { market: { currentLocationId: null, locations: [] }, npcs: [], shops: [], quests: [], draftOf: () => ({}) as never });
  assert.deepEqual([plan.sheets, plan.changes, plan.skipped], [["Places", "NPCs", "Shops", "Quests", ...BOOK_CATEGORIES], [], []]);
});

test("only the chosen sheets, and names to start from, with awkward text kept", async () => {
  const tables = await readXlsx(blankIndexWorkbook(["Places", "Quests"], { Places: [["Salt & <Pepper> \"Isle\"", "Region", "", ""]] }));
  assert.deepEqual(tables.map((t) => t.name), ["Read me", "Places", "Quests", "Lootsplitter"]);
  assert.deepEqual(tables[1]!.rows[1], ["Salt & <Pepper> \"Isle\"", "Region"]);
  assert.throws(() => blankIndexWorkbook([]), /at least one sheet/);
});

test("a filled-in blank workbook adds what it names", async () => {
  // Fill the generated file the way a spreadsheet app would: same sheets, rows below the headings.
  const tables = (await readXlsx(blankIndexWorkbook())).map((t) =>
    t.name === "Places" ? { ...t, rows: [...t.rows, ["Grey Coast", "Region", "", "A cold shore."], ["Saltmere", "Town", "Grey Coast", ""]] }
    : t.name === "NPCs" ? { ...t, rows: [...t.rows, ["Ida Brack", "Saltmere", "A netmaker.", "", "", "fair"]] }
    : t.name === "Quests" ? { ...t, rows: [...t.rows, ["Mend the Wall", "Act 1", "Side", "Active", "Ida Brack", "Saltmere", "The wall is failing."]] }
    : t,
  );
  let n = 0;
  const plan = planIndexUpdate(tables, { market: { currentLocationId: null, locations: [] }, npcs: [], shops: [], quests: [], draftOf: () => ({}) as never, newId: () => `id-${++n}` });
  assert.deepEqual(plan.changes.map((c) => `${c.kind} ${c.name}`), ["new-place Grey Coast", "new-place Saltmere", "new-npc Ida Brack", "new-quest Mend the Wall"]);
  assert.deepEqual(plan.skipped, []);
});

test("the blank quest list's headings are the roles the quest import guesses", () => {
  const t = readDelimited(blankQuestList(), "quests.csv");
  assert.deepEqual(t.rows[0], QUEST_LIST_COLUMNS);
  assert.deepEqual(t.rows[0]!.map(guessRole), ["title", "category", "arc", "giver", "summary", "after", "leadsTo", "objectives", "reward", "location", "status", "outcome", "notes"]);
});

test("the blank commodity list has the import's columns", () => {
  const filled = `${blankCommodities()}custom.iron,Iron ingots,10 lb bundle,smith,1000,10,,true,\r\n`;
  assert.equal(parseCommodityImport(filled)[0]!.name, "Iron ingots");
});
