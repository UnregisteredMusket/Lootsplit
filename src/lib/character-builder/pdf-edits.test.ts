// A fillable PDF that was edited by hand (review, 2026-12-28: both visible name fields were
// changed, the file reopened, and the old name came back without warning). The importer must
// see the visible edits, say which it can read back, and let the player choose.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { sheetSchema } from "../characters/model.mjs";
import { quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { embeddedCharacter, pdfVisibleEdits } from "./pdf-embed.ts";
import { toPlaySheet } from "./play-sheet.ts";
import { characterSheetPdf } from "./sheet-pdf.ts";

const rows = (k: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-2014.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
const data = builderDataFrom({ classes: rows("classes"), species: rows("species"), backgrounds: rows("backgrounds"), feats: rows("feats"), spells: rows("spells"), items: rows("items") });

/** Every form field of a PDF as the app's importer reads them (pdf.ts keeps empty strings out). */
async function fieldsOf(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const fields: Record<string, string> = {};
  for (const [name, entries] of (await doc.getFieldObjects()) as Map<string, { value?: unknown }[]>) {
    const v = entries.find((e) => e.value !== undefined && e.value !== "Off" && e.value !== "")?.value;
    if (typeof v === "string") fields[name] = v;
  }
  return fields;
}
async function edited(bytes: Uint8Array, changes: Record<string, string>) {
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  for (const [name, value] of Object.entries(changes)) form.getTextField(name).setText(value);
  return doc.save();
}
function cleric() {
  const cls = [...data.classes.values()].find((c) => c.name === "Cleric")!;
  const { build, result } = quickCharacter(data, { edition: "2014", level: 1, classKey: cls.key }, seeded(9));
  return toPlaySheet(build, result, { cls });
}

test("an untouched PDF sheet has no visible edits", async () => {
  const sheet = cleric();
  const fields = await fieldsOf(await characterSheetPdf(sheet));
  const found = pdfVisibleEdits(fields, sheetSchema.parse(embeddedCharacter(fields)));
  assert.ok(found, "the PDF carries what its fields held when it was made");
  assert.deepEqual(found.edits, []);
});

test("hand edits to the name, hit points and coins are found and can be read back; the snapshot is kept for comparison", async () => {
  const sheet = cleric();
  const bytes = await edited(await characterSheetPdf(sheet), { CharacterName: "Sister Renamed", "CharacterName 2": "Sister Renamed", HPCurrent: "3", GP: "41" });
  const fields = await fieldsOf(bytes);
  const snapshot = sheetSchema.parse(embeddedCharacter(fields));
  assert.equal(snapshot.name, sheet.name, "the embedded character still has the old name");
  const found = pdfVisibleEdits(fields, snapshot)!;
  assert.deepEqual(found.edits.map((e) => [e.field, e.before, e.after, e.applies]), [
    ["CharacterName", sheet.name, "Sister Renamed", true],
    ["HPCurrent", String(sheet.hp), "3", true],
    ["GP", String(sheet.coins.gp), "41", true],
    ["CharacterName 2", sheet.name, "Sister Renamed", true],
  ]);
  const next = sheetSchema.parse(found.edited);
  assert.equal(next.name, "Sister Renamed");
  assert.equal(next.hp, 3);
  assert.equal(next.coins.gp, 41);
  assert.equal(next.maxHp, sheet.maxHp, "nothing else moves");
  assert.equal(next.source, sheet.source, "the build inside the character is untouched");
});

test("an edit Lootsplitter can't read back is listed, never applied or dropped silently", async () => {
  const sheet = cleric();
  const bytes = await edited(await characterSheetPdf(sheet), { Equipment: "A borrowed mule", AC: "plenty" });
  const fields = await fieldsOf(bytes);
  const found = pdfVisibleEdits(fields, sheetSchema.parse(embeddedCharacter(fields)))!;
  const byField = Object.fromEntries(found.edits.map((e) => [e.field, e]));
  assert.equal(byField.Equipment?.applies, false);
  assert.equal(byField.Equipment?.after, "A borrowed mule");
  assert.equal(byField.AC?.applies, false, "\"plenty\" is not an Armor Class");
  assert.equal(sheetSchema.parse(found.edited).ac, sheet.ac);
});

test("a PDF from before 2026-12-28 has no field record: the importer says it cannot tell", async () => {
  const sheet = cleric();
  const fields = await fieldsOf(await characterSheetPdf(sheet));
  delete fields.LootsplitterFields;
  assert.equal(pdfVisibleEdits(fields, sheetSchema.parse(embeddedCharacter(fields))), null);
});
