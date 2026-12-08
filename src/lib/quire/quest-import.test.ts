// Quest index import and connections: invented quest lists only (nothing from a real campaign or book).
import test from "node:test";
import assert from "node:assert/strict";
import {
  clauses,
  giverCommands,
  giverMap,
  giverNames,
  guessRole,
  importNotes,
  newGiverId,
  suggestGiver,
  type GiverChoice,
  importCommands,
  namedTitles,
  planColumns,
  planQuests,
  readDelimited,
  readXlsx,
  rowsFrom,
} from "./quest-import.ts";
import { questChain, questConnections, questWeb } from "./quest-connections.ts";
import type { Quest } from "./quests-schema.ts";

const csv = [
  "Brass Lantern Company quest index,,,,,,",
  ",,,,,,",
  "ID,Type,Quest / event,Questgiver,Prerequisite / trigger,Outcome / follow-up,Status",
  "BL-01,Quest,The Unlit Lamp,Odette Fenwick,None,Lamp Relit → The Canal Ghost,Not started",
  'BL-02,Quest,The Canal Ghost,—,"The Unlit Lamp completed; week 3",May lead to Smugglers’ Crate,Not started',
  "BL-03,Event,Smugglers' Crate,Customs House,Week 4,Alternative to The Unlit Lamp,Completed",
  "BL-04,Quest,The Unlit Lamp,Odette Fenwick,None,Same quest as BL-01,Not started",
  ",,,,,,",
].join("\n");

test("columns are recognised from their headings", () => {
  assert.equal(guessRole("Quest / event"), "title");
  assert.equal(guessRole("Questgiver"), "giver");
  assert.equal(guessRole("Type"), "category");
  assert.equal(guessRole("Prerequisite / trigger"), "after");
  assert.equal(guessRole("Outcome / follow-up (reference)"), "leadsTo");
  assert.equal(guessRole("Actual outcome"), "notes");
  assert.equal(guessRole("Book page"), "notes");
  assert.equal(guessRole("Season"), "arc");
});

test("a CSV becomes rows with type, giver, notes and connection text; the title row above is skipped", () => {
  const tables = [readDelimited(csv, "Index")];
  const plans = planColumns(tables);
  assert.equal(plans[0]!.header, 2);
  const rows = rowsFrom(tables, plans);
  assert.deepEqual(rows.map((r) => r.title), ["The Unlit Lamp", "The Canal Ghost", "Smugglers' Crate", "The Unlit Lamp"]);
  assert.equal(rows[0]!.category, "Quest");
  assert.equal(rows[0]!.arc, "", "one sheet: no arc from the sheet name");
  assert.equal(rows[1]!.giver, "", "— is empty");
  assert.equal(rows[0]!.notes, "ID: BL-01\nOutcome / follow-up: Lamp Relit → The Canal Ghost");
  assert.doesNotMatch(rows[0]!.notes, /Not started/);
  assert.match(rows[2]!.notes, /Status: Completed/);
  assert.match(rows[1]!.notes, /Prerequisite \/ trigger: The Unlit Lamp completed; week 3/);
});

test("connections come from both columns; alternatives and repeats don't connect", () => {
  const tables = [readDelimited(csv, "Index")];
  const rows = rowsFrom(tables, planColumns(tables));
  const planned = planQuests(rows, {
    importId: "i1",
    existing: [],
    npcs: [{ id: "npc-odette", name: "Odette Fenwick" }],
  });
  assert.equal(planned[0]!.giverNpcId, "npc-odette");
  assert.equal(planned[3]!.duplicateOf, planned[0]!.id);
  // Canal Ghost comes after Unlit Lamp (named in both its prerequisite and the lamp's outcome: once).
  assert.deepEqual(planned[1]!.after.map((a) => a.title), ["The Unlit Lamp"]);
  // "May lead to Smugglers' Crate" links the crate after the ghost (curly and straight apostrophes match).
  assert.deepEqual(planned[2]!.after.map((a) => a.title), ["The Canal Ghost"]);
  // "Alternative to The Unlit Lamp" and "Same quest as" make no link.
  assert.deepEqual(planned[0]!.after, []);
  assert.deepEqual(clauses(["Alternative to X; unlocks Y", "affects Z"]), ["unlocks Y"]);
});

test("titles are found whole, longest first, never inside a longer word", () => {
  assert.deepEqual(namedTitles("Lamp Relit → The Canal Ghost", ["The Canal", "The Canal Ghost"]), ["The Canal Ghost"]);
  assert.deepEqual(namedTitles("The shipwrecked crew", ["Shipwreck"]), []);
  assert.deepEqual(namedTitles("ÁSA’S RETURN begins", ["Ása's Return"]), ["Ása's Return"]);
});

test("commands make DM-only drafts with stable IDs; links to rows left out are dropped", () => {
  const tables = [readDelimited(csv, "Index")];
  const rows = rowsFrom(tables, planColumns(tables));
  const planned = planQuests(rows, { importId: "i2", existing: [{ id: "old", title: "Old Road" }], npcs: [] });
  const chosen = planned.filter((p) => !p.duplicateOf && p.row.title !== "The Unlit Lamp");
  const commands = importCommands(chosen, new Set(chosen.map((p) => p.id)));
  assert.ok(commands.every((c) => /^quest-[0-9a-f]{16}$/.test(c.id)), "IDs say nothing about row order");
  assert.equal(new Set(commands.map((c) => c.id)).size, 2);
  assert.deepEqual(planQuests(rows, { importId: "i2", existing: [], npcs: [] }).map((p) => p.id), planned.map((p) => p.id), "stable for a retry");
  assert.ok(commands.every((c) => c.kind === "quest-save" && c.questId === null && c.revision === null));
  assert.deepEqual(commands[0]!.quest.after, [], "The Unlit Lamp wasn't imported");
  assert.deepEqual(commands[1]!.quest.after, [{ questId: commands[0]!.id, note: "May lead to Smugglers’ Crate" }]);
  assert.equal(commands[1]!.quest.summary, "", "nothing is shown to players by default");
  assert.match(commands[0]!.quest.dmNotes!, /^ID: BL-02\n/);
  assert.equal(commands[1]!.quest.dmNotes!.split("\n")[0], "Quest giver: Customs House", "an unmatched giver is kept in DM notes");
});

test("a workbook's sheets become arcs", async () => {
  const xlsx = await tinyXlsx({
    Spring: [["Quest", "Type", "Unlocks"], ["First Thaw", "Quest", "Second Thaw"], ["Second Thaw", "Event", ""]],
    Summer: [["Quest", "Type", "Unlocks"], ["High Sun", "Quest", ""]],
  });
  const tables = await readXlsx(xlsx);
  assert.deepEqual(tables.map((t) => t.name), ["Spring", "Summer"]);
  const rows = rowsFrom(tables, planColumns(tables));
  assert.deepEqual(rows.map((r) => [r.title, r.arc]), [["First Thaw", "Spring"], ["Second Thaw", "Spring"], ["High Sun", "Summer"]]);
  const planned = planQuests(rows, { importId: "x", existing: [], npcs: [] });
  assert.deepEqual(planned[1]!.after.map((a) => a.title), ["First Thaw"]);
});

const quest = (id: string, extra: Partial<Quest> = {}): Quest => ({
  id,
  title: id,
  status: "active",
  audience: { kind: "none" },
  summary: "",
  locationIds: [],
  markers: [],
  areas: [],
  objectives: [],
  rewardLinks: [],
  log: [],
  createdAt: Number(id.replace(/\D/g, "")) || 0,
  updatedAt: 0,
  revision: 0,
  ...extra,
});

test("connections: before, after and whole chains; missing quests are skipped", () => {
  const quests = [
    quest("q1", { arc: "Spring" }),
    quest("q2", { arc: "Spring", after: [{ questId: "q1", note: "spared" }, { questId: "gone" }] }),
    quest("q3", { arc: "Autumn", after: [{ questId: "q2" }] }),
    quest("q4", { arc: "Spring" }),
  ];
  const c = questConnections(quests, "q2");
  assert.deepEqual(c.before.map((l) => [l.quest.id, l.note]), [["q1", "spared"]]);
  assert.deepEqual(c.after.map((l) => l.quest.id), ["q3"]);
  assert.deepEqual([...questChain(quests, "q3", "before")].sort(), ["q1", "q2"]);
  assert.deepEqual([...questChain(quests, "q1", "after")].sort(), ["q2", "q3"]);
  const web = questWeb(quests);
  assert.deepEqual(web.arcs, [{ arc: "Spring", first: 0, last: 1 }, { arc: "Autumn", first: 2, last: 2 }]);
  const col = Object.fromEntries(web.nodes.map((n) => [n.quest.id, n.column]));
  assert.deepEqual(col, { q1: 0, q2: 1, q3: 2, q4: 0 });
  assert.equal(web.edges.length, 2);
  assert.deepEqual(questWeb(quests, { onlyConnected: true }).nodes.map((n) => n.quest.id).sort(), ["q1", "q2", "q3"]);
  // A cycle doesn't hang the layout.
  const loop = questWeb([quest("a1", { after: [{ questId: "b2" }] }), quest("b2", { after: [{ questId: "a1" }] })]);
  assert.equal(loop.nodes.length, 2);
});

/** A minimal stored (uncompressed) .xlsx built in memory. */
async function tinyXlsx(sheets: Record<string, string[][]>) {
  const files: [string, string][] = [];
  const names = Object.keys(sheets);
  files.push([
    "xl/workbook.xml",
    `<?xml version="1.0"?><x:workbook xmlns:x="m" xmlns:r="r"><x:sheets>${names.map((n, i) => `<x:sheet name="${n}" sheetId="${i + 1}" r:id="R${i}"/>`).join("")}</x:sheets></x:workbook>`,
  ]);
  files.push([
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0"?><Relationships>${names.map((_, i) => `<Relationship Id="R${i}" Target="/xl/worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  ]);
  names.forEach((n, i) => {
    const rows = sheets[n]!.map(
      (r, ri) => `<x:row r="${ri + 1}">${r.map((c, ci) => `<x:c r="${String.fromCharCode(65 + ci)}${ri + 1}" t="inlineStr"><x:is><x:t>${c.replace(/&/g, "&amp;")}</x:t></x:is></x:c>`).join("")}</x:row>`,
    );
    files.push([`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0"?><x:worksheet><x:sheetData>${rows.join("")}</x:sheetData></x:worksheet>`]);
  });
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, body] of files) {
    const n = enc.encode(name);
    const data = enc.encode(body);
    const local = new Uint8Array(30 + n.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, n.length, true);
    local.set(n, 30);
    const c = new Uint8Array(46 + n.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, n.length, true);
    cv.setUint32(42, offset, true);
    c.set(n, 46);
    parts.push(local, data);
    central.push(c);
    offset += local.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

test("quest givers: suggestions, choices and new hidden NPCs", () => {
  const tables = [readDelimited(CSV_GIVERS, "Index")];
  const rows = rowsFrom(tables, planColumns(tables));
  const names = giverNames(rows);
  assert.deepEqual(names.map((n) => [n.name, n.count]), [["Odette Fenwick", 2], ["the Harbourmaster", 1], ["Brother Ansel", 1]]);
  const npcs = [
    { id: "npc-odette", name: "odette  fenwick" },
    { id: "npc-harbour", name: "Harbourmaster" },
    { id: "npc-ansel-1", name: "Ansel" },
    { id: "npc-ansel-2", name: "Ansel the Younger" },
  ];
  assert.deepEqual(suggestGiver("Odette Fenwick", npcs), { kind: "npc", npcId: "npc-odette" }, "exact, case and spaces ignored");
  assert.deepEqual(suggestGiver("the Harbourmaster", npcs), { kind: "npc", npcId: "npc-harbour" }, "one NPC named inside the cell");
  assert.deepEqual(suggestGiver("Brother Ansel", npcs), { kind: "npc", npcId: "npc-ansel-1" }, "only Ansel is a whole-word part of it");
  assert.deepEqual(suggestGiver("Ans", npcs), { kind: "notes" }, "two NPCs contain it: no guess");
  const choices = new Map<string, GiverChoice>([
    [names[0]!.key, { kind: "npc", npcId: "npc-odette" }],
    [names[1]!.key, { kind: "new", name: "Harbourmaster Quill" }],
    [names[2]!.key, { kind: "notes" }],
  ]);
  const planned = planQuests(rows, { importId: "g1", existing: [], npcs, givers: giverMap(choices, "g1") });
  const newId = newGiverId("g1", names[1]!.key);
  assert.deepEqual(planned.map((p) => p.giverNpcId), ["npc-odette", newId, undefined, "npc-odette"]);
  assert.match(importNotes(planned[2]!), /^Quest giver: Brother Ansel/, "left in notes");
  assert.doesNotMatch(importNotes(planned[1]!), /Quest giver/);
  const create = giverCommands(choices, { importId: "g1", locationId: "corriden", usedKeys: new Set(names.map((n) => n.key)) });
  assert.equal(create.length, 1);
  assert.deepEqual(create[0]!.npc, { id: newId, name: "Harbourmaster Quill", description: "", locationId: "corriden", visible: false, barterAllowed: false, controllerPurseId: null });
  assert.equal(create[0]!.copper, 0);
  // Only givers of chosen rows are created; IDs are stable for a retry.
  assert.equal(giverCommands(choices, { importId: "g1", locationId: "corriden", usedKeys: new Set() }).length, 0);
  assert.equal(newGiverId("g1", names[1]!.key), newId);
});

const CSV_GIVERS = [
  "Quest,Type,Questgiver",
  "First Light,Quest,Odette Fenwick",
  "Harbour Dues,Quest,the Harbourmaster",
  "Chapel Bells,Event,Brother Ansel",
  "Second Light,Quest,ODETTE FENWICK",
].join("\n");
