import { test } from "node:test";
import assert from "node:assert/strict";
import { detectByName, detectText, detectWorkbook } from "./import-detect.ts";
import { blankCommodities, blankIndexWorkbook, blankQuestList } from "./blank-files.ts";
import { readXlsx } from "./quest-import.ts";

test("workbooks: the index (blank or filled), a quest list, something else", async () => {
  const blank = await readXlsx(blankIndexWorkbook());
  assert.deepEqual(detectWorkbook(blank), { kind: "index", what: "Index workbook · 0 places, 0 NPCs, 0 shops, 0 quests" });
  const filled = blank.map((t) => (t.name === "NPCs" ? { ...t, rows: [...t.rows, ["Ida Brack", "Saltmere"]] } : t));
  assert.match(detectWorkbook(filled).what, /1 NPCs/);
  // An exported index without the marker is still an index.
  assert.equal(detectWorkbook([{ name: "Places", rows: [["Place", "Type"], ["Grey Coast", "Region"]] }]).kind, "index");
  assert.deepEqual(detectWorkbook([{ name: "Act I", rows: [["Quest", "Giver", "Reward"], ["Mend the Wall", "Ida", "5 gp"], ["", "", ""]] }]), { kind: "quests", what: "Quest list · 1 row" });
  assert.equal(detectWorkbook([{ name: "Sheet1", rows: [["a", "b"]] }]).kind, "unknown");
});

test("JSON files by their format marker or shape", () => {
  const j = (v: unknown, name = "f.json") => detectText(name, JSON.stringify(v));
  assert.deepEqual(j({ format: "lootsplit.npcs", npcs: [{}, {}] }), { kind: "npcs", what: "NPC file · 2 NPCs" });
  assert.equal(j({ format: "lootsplit.resource-pack" }).kind, "resource-pack");
  assert.equal(j({ format: "lootsplit.resource-pack-bundle", packs: [{}] }).what, "Resource pack bundle · 1 pack");
  assert.equal(j({ format: "lootsplit.property-operations" }).kind, "property");
  assert.equal(j({ format: "lootsplit.map-pins", pins: [] }).kind, "map-pins");
  assert.equal(j({ kind: "quire-table", version: 1 }).kind, "backup");
  assert.equal(j({ version: 1, commodities: [{}] }).kind, "commodities");
  assert.equal(j({ body: { name: "Ambush", loot: [], tables: [] } }).kind, "encounter");
  assert.equal(j(["Saltmere", "Grey Coast"]).kind, "names");
  assert.equal(j([{ region: "Grey Coast", town: "Saltmere" }]).kind, "names");
  assert.equal(j({ hello: 1 }).kind, "unknown");
  assert.equal(detectText("broken.json", "{nope").kind, "unknown");
});

test("CSV and text: commodities, quests, names, write-ups", () => {
  assert.equal(detectText("goods.csv", blankCommodities()).kind, "commodities");
  assert.deepEqual(detectText("quests.csv", `${blankQuestList()}Mend the Wall,Side\r\n`), { kind: "quests", what: "Quest list · 1 row" });
  assert.equal(detectText("names.csv", "region,town\nGrey Coast,Saltmere\n").kind, "names");
  const names = detectText("names.txt", "Saltmere\nGrey Coast\n");
  assert.deepEqual([names.kind, names.kind === "ask" && names.choices[0]], ["ask", "names"]);
  const story = detectText("s.md", "Session 4: The Runestone\nThe party reached the stones. Rain fell all night.");
  assert.deepEqual([story.kind, story.kind === "ask" && story.choices[0]], ["ask", "sessions"]);
});

test("files read on other screens are named by their extension", () => {
  assert.equal(detectByName("Aldric.pdf")?.kind, "ask");
  assert.equal(detectByName("port.png")?.kind, "picture");
  assert.equal(detectByName("battle.dd2vtt")?.kind, "picture");
  assert.equal(detectByName("quests.csv"), undefined);
});
