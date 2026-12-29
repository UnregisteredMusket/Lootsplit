import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { rollSpec, sheetSchema } from "../characters/model.mjs";
import { sheetFromFields } from "../quire/sheet.ts";
import { quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { embeddedCharacter, EMBEDDED_FIELD } from "./pdf-embed.ts";
import { toPlaySheet } from "./play-sheet.ts";
import { PDFDocument, PDFName } from "pdf-lib";
import { blankCharacterSheetPdf, characterSheetPdf, plainText, PREPARED_MARK, SHEET_LOGO_URL } from "./sheet-pdf.ts";

const rows = (k: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-2024.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
const data = builderDataFrom({ classes: rows("classes"), species: rows("species"), backgrounds: rows("backgrounds"), feats: rows("feats"), spells: rows("spells"), items: rows("items") });

/** Every filled form field of a PDF, as the app's importer reads them (pdf.ts). */
async function fieldsOf(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes, verbosity: 0 }).promise;
  const fields: Record<string, string> = {};
  const checked: string[] = [];
  for (const [name, entries] of (await doc.getFieldObjects()) as Map<string, { value?: unknown }[]>) {
    const v = entries.find((e) => e.value !== undefined && e.value !== "Off" && e.value !== "")?.value;
    if (typeof v === "string") fields[name] = v;
    if (/^Check Box /.test(name) && v) checked.push(name);
  }
  return { fields, checked, pages: doc.numPages };
}

function wizard() {
  const cls = [...data.classes.values()].find((c) => c.name === "Wizard")!;
  const { build, result } = quickCharacter(data, { edition: "2024", level: 9, classKey: cls.key }, seeded(4));
  return toPlaySheet({ ...build, story: "Trait: Counts everything.\nIdeal: Curiosity.\nBond: A mentor's notebook.\nFlaw: Trusts maps more than people." }, result, { cls });
}

test("the PDF sheet: the usual fifth-edition field names, filled, and the whole character inside", async () => {
  const sheet = wizard();
  const { fields, checked, pages } = await fieldsOf(await characterSheetPdf(sheet));
  assert.equal(pages, 3, "abilities and combat; details and spells; features in full");
  assert.equal(fields.CharacterName, sheet.name);
  assert.equal(fields.ClassLevel, sheet.classes);
  assert.equal(fields.Race, sheet.species);
  assert.equal(fields.INT, String(sheet.scores.int));
  assert.equal(fields.AC, String(sheet.ac));
  assert.equal(fields.HPMax, String(sheet.maxHp));
  // The Initiative box holds the whole bonus (the Dexterity modifier and the sheet's own
  // initiative value), as a filled-in sheet does and as the app's sheet shows it.
  const initiative = Math.floor((sheet.scores.dex - 10) / 2) + sheet.initiative;
  assert.equal(fields.Initiative, `${initiative >= 0 ? "+" : "-"}${Math.abs(initiative)}`);
  assert.equal(rollSpec(sheet, "initiative", "").formula, `1d20${initiative >= 0 ? "+" : ""}${initiative}`);
  assert.equal(fields["Wpn Name"], sheet.attacks[0]!.name);
  assert.equal(fields.PersonalityTraits, "Counts everything.");
  assert.ok(checked.includes("Check Box ST Intelligence") && checked.includes("Check Box ST Wisdom"), "wizard saves ticked");
  assert.ok(fields["Spells 0"], "cantrips listed");
  // Lootsplitter reads it back whole.
  const back = sheetSchema.parse(embeddedCharacter(fields));
  assert.deepEqual(back, { ...sheet, portrait: "" });
  // And the importer for other sheets reads the same fields.
  const draft = sheetFromFields(fields)!;
  assert.equal(draft.name, sheet.name);
  assert.equal(draft.abilities.int.score, String(sheet.scores.int));
  assert.equal(draft.armorClass, String(sheet.ac));
  assert.equal(draft.coins.gp, sheet.coins.gp);
  assert.match(draft.attacks, new RegExp(sheet.attacks[0]!.name));
});

test("personal details fill the Player, Alignment, Personality traits, Ideals, Bonds and Flaws boxes", async () => {
  const sheet = {
    ...wizard(),
    description: "Player: Sam\nAlignment: Lawful Neutral\nTrait: Counts everything.\nTrait: Hums while working.\nIdeal: Curiosity.\nBond: A mentor's notebook.\nFlaw: Trusts maps more than people.\nHook: A letter arrived.",
  };
  const { fields } = await fieldsOf(await characterSheetPdf(sheet));
  assert.equal(fields.PlayerName, "Sam");
  assert.equal(fields.Alignment, "Lawful Neutral");
  assert.equal(fields.PersonalityTraits, "Counts everything.\nHums while working.");
  assert.equal(fields.Ideals, "Curiosity.");
  assert.equal(fields.Bonds, "A mentor's notebook.");
  assert.equal(fields.Flaws, "Trusts maps more than people.");
  assert.equal(fields.Backstory, "Hook: A letter arrived.", "what isn't a labelled detail is the backstory");
  // A name given at export is used instead of the sheet's own.
  assert.equal((await fieldsOf(await characterSheetPdf(sheet, { playerName: "Alex" }))).fields.PlayerName, "Alex");
  // A sheet without them leaves the boxes empty to write in.
  const bare = (await fieldsOf(await characterSheetPdf({ ...sheet, description: "" }))).fields;
  assert.equal(bare.PlayerName, undefined);
  assert.equal(bare.Alignment, undefined);
});

test("a box holds only characters a phone reader draws, and the form names its font", async () => {
  // A reader that redraws the boxes from their values drew "•" as a space and a quotation mark
  // (the mark before a prepared spell), "…" as "&" and a curly apostrophe as a gap.
  assert.equal(plainText("can’t “wait” — 1–2 • more…"), "can't \"wait\" - 1-2 · more...");
  assert.equal(PREPARED_MARK, "*");
  const base = wizard();
  const levelled = base.spells.filter((sp) => sp.level > 0);
  assert.ok(levelled.length >= 2, "the wizard has levelled spells");
  const sheet = {
    ...base,
    features: `${base.features}\nOnce you use this feature, you can’t do so again — “really” • twice…`,
    spells: base.spells.map((sp) => (sp.name === levelled[1]!.name ? { ...sp, prepared: false } : sp)),
  };
  const bytes = await characterSheetPdf(sheet);
  // A copy for the reader: it takes the bytes it is given.
  const { fields } = await fieldsOf(bytes.slice());
  const level = levelled[0]!.level;
  const lines = fields[`Spells ${level}`]!.split("\n");
  assert.ok(lines.includes(`* ${levelled[0]!.name}`), "a prepared spell has the mark");
  if (levelled[1]!.level === level) assert.ok(lines.includes(levelled[1]!.name), "one that isn't prepared has none");
  assert.match(fields["Features Full"]!, /you can't do so again - "really" · twice\.\.\./);
  for (const [name, value] of Object.entries(fields)) assert.ok([...value].every((ch) => ch.codePointAt(0)! <= 0xff), `${name} holds only plain characters`);
  // The form's default resources carry the field font, as the PDF format asks.
  const form = (await PDFDocument.load(bytes)).getForm().acroForm.dict;
  assert.ok(form.lookup(PDFName.of("DR")), "default resources");
  assert.match(String(form.lookup(PDFName.of("DA"))), /^\(\/Helvetica 0 Tf 0 g\)$/);
});

test("the emblem is the kobold mark when its file is given, and the sheet is made without it", async () => {
  const sheet = wizard();
  assert.equal(SHEET_LOGO_URL, "/brand/kobold-mark-parchment-384.png");
  const logo = new Uint8Array(readFileSync(new URL(`../../../public${SHEET_LOGO_URL}`, import.meta.url)));
  const images = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1").split("/Subtype /Image").length - 1;
  const withMark = await characterSheetPdf(sheet, { logo });
  // One picture (and its transparency), drawn on each of the three pages' headers.
  assert.equal(images(withMark), 2, "the mark and its mask, stored once");
  assert.equal((await fieldsOf(withMark)).pages, 3);
  assert.equal(images(await characterSheetPdf(sheet)), 0, "no file: the first emblem, drawn");
  // A file that isn't the picture: still a sheet.
  const odd = await characterSheetPdf(sheet, { logo: new Uint8Array([1, 2, 3, 4]) });
  assert.equal(images(odd), 0);
  assert.equal((await fieldsOf(odd)).fields.CharacterName, sheet.name);
  assert.equal(images(await blankCharacterSheetPdf("2024", logo)), 2, "the blank sheet carries it too");
});

test("a blank sheet prints empty boxes and carries no character", async () => {
  const { fields, pages } = await fieldsOf(await blankCharacterSheetPdf());
  assert.equal(pages, 2);
  assert.equal(fields[EMBEDDED_FIELD], undefined);
  assert.deepEqual(Object.keys(fields), []);
});

test("text the PDF fonts can't draw is swapped, not fatal; other PDFs carry no character", async () => {
  const sheet = { ...wizard(), name: "Zoë −1 → ✓ 日本" };
  const { fields } = await fieldsOf(await characterSheetPdf(sheet));
  assert.equal(fields.CharacterName, "Zoë -1 -> v ??");
  assert.equal(sheetSchema.parse(embeddedCharacter(fields)).name, "Zoë −1 → ✓ 日本", "the embedded copy keeps every character");
  assert.equal(embeddedCharacter({ CharacterName: "Someone" }), null);
  assert.equal(embeddedCharacter({ [EMBEDDED_FIELD]: "lootsplitter-character:v1:not base64!" }), null);
});

test("sheets that split class, subclass and level into their own boxes still import", () => {
  const draft = sheetFromFields({ "Character Name": "Ash", Class: "Fighter", Subclass: "Champion", "Character Level": "5", STR: "16", DEX: "12", CON: "14" })!;
  assert.equal(draft.classLevel, "Fighter (Champion) 5");
});
