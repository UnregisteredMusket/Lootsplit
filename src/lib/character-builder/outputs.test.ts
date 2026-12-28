// The same character through every output (specification T05): what Review works out, the saved
// sheet, the character file reopened, the fillable PDF's visible fields, the character inside
// the PDF, the printed sheet, and the sheet after a level-up is merged into it. A number that
// differs between two of them is a defect whichever one is right. The expected values of the
// first three are the specification's own (its "When the class and sheet disagree" table).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { blankSheet, rollSpec, sheetSchema, type PlaySheet } from "../characters/model.mjs";
import { buildDataFor, quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom, type BuilderData } from "./load.ts";
import { embeddedCharacter } from "./pdf-embed.ts";
import { SHEET_TEXT_LIMIT, applyBuild, readBuild, toPlaySheet } from "./play-sheet.ts";
import { printableSheet, sheetNumbers } from "./printable.ts";
import { buildSheet, type AbilityKey, type BuildResult, type CharacterBuild } from "./rules.ts";
import { characterSheetPdf } from "./sheet-pdf.ts";

type Edition = "2024" | "2014";
const rows = (k: string, e: Edition) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-${e}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
const load = (e: Edition): BuilderData => builderDataFrom({ classes: rows("classes", e), species: rows("species", e), backgrounds: rows("backgrounds", e), feats: rows("feats", e), spells: rows("spells", e), items: rows("items", e) });
const data = { "2024": load("2024"), "2014": load("2014") };
const classOf = (e: Edition, name: string) => [...data[e].classes.values()].find((c) => c.name === name && !c.book)!;
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

function character(edition: Edition, name: string, level: number, o: { sub?: string; scores?: Partial<Record<AbilityKey, number>>; unarmored?: boolean; seed?: number } = {}) {
  const d = data[edition];
  const cls = classOf(edition, name);
  const sub = o.sub ? [...d.subclasses.values()].find((s) => s.classKey === cls.key && s.name.includes(o.sub!)) : undefined;
  const human = d.species.find((s) => s.name === "Human" && !s.parent)!;
  let build = quickCharacter(d, { edition, level, classKey: cls.key, subclassKey: sub?.key, speciesKey: human.key, gold: o.unarmored }, seeded(o.seed ?? 5)).build;
  if (o.unarmored) build = { ...build, purchases: [] };
  let result = buildSheet(build, buildDataFor(build, d));
  if (o.scores) {
    const base = { ...build.scores.base };
    for (const [k, v] of Object.entries(o.scores) as [AbilityKey, number][]) base[k] += v - result.scores[k];
    build = { ...build, scores: { method: "manual", base } };
    result = buildSheet(build, buildDataFor(build, d));
  }
  return { build, result, cls, d };
}
async function pdfFields(sheet: PlaySheet) {
  const doc = await getDocument({ data: await characterSheetPdf(sheet), verbosity: 0 }).promise;
  const fields: Record<string, string> = {};
  for (const [name, entries] of (await doc.getFieldObjects()) as Map<string, { value?: unknown }[]>) {
    const v = entries.find((e) => e.value !== undefined && e.value !== "Off" && e.value !== "")?.value;
    if (typeof v === "string") fields[name] = v;
  }
  return fields;
}
/** The numbers every output must agree on, read from one of them. */
type Numbers = { name: string; ac: string; hp: string; speed: string; initiative: string; proficiency: string; ability: string; dc: string; attack: string; slots: string; firstAttack: string };
const fromReview = (build: CharacterBuild, r: BuildResult): Numbers => ({
  name: build.name,
  ac: r.sheet.armorClass,
  hp: r.sheet.hitPoints,
  speed: r.sheet.speed,
  initiative: r.sheet.initiative,
  proficiency: r.sheet.proficiency,
  ability: r.casting[0]?.ability ?? "",
  dc: r.casting[0] ? String(r.casting[0].dc) : "",
  attack: r.casting[0] ? signed(r.casting[0].attack) : "",
  slots: r.slots.map((s) => `${s.level}:${s.max}`).join(" "),
  firstAttack: r.attacks[0] ? `${r.attacks[0].name} ${signed(r.attacks[0].bonus)} ${r.attacks[0].damage}` : "",
});
const fromSheet = (sheet: PlaySheet): Numbers => {
  const n = sheetNumbers(sheet);
  const casts = sheet.spells.length > 0 || sheet.slots.length > 0;
  return {
    name: sheet.name,
    ac: String(sheet.ac),
    hp: String(sheet.maxHp),
    speed: sheet.speed,
    // As the app's sheet rolls it: 1d20 + the Dexterity modifier + the sheet's own initiative
    // value, which is a bonus on top of Dexterity and not the total (model.mjs rollSpec).
    initiative: rollSpec(sheet, "initiative", "").formula.replace(/^1d20/, ""),
    proficiency: signed(sheet.proficiency),
    ability: casts ? sheet.spellAbility : "",
    dc: casts ? String(n.spellDc) : "",
    attack: casts ? signed(n.spellAttack) : "",
    slots: [...sheet.slots].sort((a, b) => a.level - b.level).map((s) => `${s.level}:${s.max}`).join(" "),
    firstAttack: sheet.attacks[0] ? `${sheet.attacks[0].name} ${signed(sheet.attacks[0].bonus)} ${sheet.attacks[0].damage}` : "",
  };
};
const fromPdf = (f: Record<string, string>): Numbers => ({
  name: f.CharacterName ?? "",
  ac: f.AC ?? "",
  hp: f.HPMax ?? "",
  speed: f.Speed ?? "",
  initiative: f.Initiative ?? "",
  proficiency: f.ProfBonus ?? "",
  ability: (f["SpellcastingAbility 2"] ?? "").toLowerCase(),
  dc: f.SpellSaveDC ?? "",
  attack: f.SpellAtkBonus ?? "",
  slots: [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((l) => f[`SlotsTotal ${l}`]).map((l) => `${l}:${f[`SlotsTotal ${l}`]}`).join(" "),
  firstAttack: f["Wpn Name"] ? `${f["Wpn Name"]} ${f["Wpn1 AtkBonus"] ?? ""} ${f["Wpn1 Damage"] ?? ""}` : "",
});

/** Review → saved sheet → reopened file → PDF fields → the character in the PDF → print. */
async function everyOutput(build: CharacterBuild, result: BuildResult, cls: ReturnType<typeof classOf>) {
  const review = fromReview(build, result);
  const sheet = toPlaySheet(build, result, { cls });
  assert.deepEqual(fromSheet(sheet), review, "the saved sheet agrees with Review");
  const reopened = sheetSchema.parse(JSON.parse(JSON.stringify(sheet))) as PlaySheet;
  assert.deepEqual(reopened, sheet, "the character file reopens unchanged");
  const fields = await pdfFields(sheet);
  const visible = fromPdf(fields);
  // The PDF's first weapon row holds as much of the damage as the box fits; compare what it shows.
  assert.deepEqual({ ...visible, firstAttack: visible.firstAttack.slice(0, 18) }, { ...review, firstAttack: review.firstAttack.slice(0, 18) }, "the PDF's visible fields agree with Review");
  assert.deepEqual(sheetSchema.parse(embeddedCharacter(fields)), { ...sheet, portrait: "" }, "the character inside the PDF is the saved sheet");
  const page = printableSheet(sheet);
  for (const [label, value] of [["Armor Class", review.ac], ["Hit Points", review.hp], ["Speed", review.speed], ["Initiative", review.initiative]] as const)
    assert.ok(page.includes(`<b>${value}</b><span>${label}</span>`), `the printed sheet shows ${label} ${value}`);
  if (review.dc) assert.ok(page.includes(`Spell save DC ${review.dc} · Spell attack ${review.attack}`), "the printed sheet shows the same spell numbers");
  for (const s of sheet.slots) assert.ok(page.includes(`Level ${s.level} (${s.max} slot${s.max === 1 ? "" : "s"})`), `the printed sheet shows the level ${s.level} slots`);
  return { review, sheet, fields, page };
}

test("2014 Life Cleric 1, WIS 16 and INT 9: Wisdom, DC 13 and +5 in Review, the file, the PDF and print", async () => {
  const c = character("2014", "Cleric", 1, { sub: "Life", scores: { wis: 16, int: 9 } });
  const { review } = await everyOutput(c.build, c.result, c.cls);
  assert.deepEqual([review.ability, review.dc, review.attack], ["wis", "13", "+5"]);
});

test("2024 Ranger 1, DEX 16 and WIS 15: Wisdom, DC 12 and +4 for spells everywhere; the bow still uses Dexterity", async () => {
  const c = character("2024", "Ranger", 1, { scores: { dex: 16, wis: 15 } });
  const { review, sheet } = await everyOutput(c.build, c.result, c.cls);
  assert.deepEqual([review.ability, review.dc, review.attack], ["wis", "12", "+4"]);
  const bow = sheet.attacks.find((a) => /bow/i.test(a.name));
  assert.ok(bow, "the Ranger's kit has a bow");
  assert.equal(bow.bonus, 2 + 3, "proficiency + Dexterity");
});

test("2024 Paladin 1 with equal STR and CHA modifiers still casts with Charisma in every output", async () => {
  for (const scores of [{ str: 14, cha: 15 }, { str: 16, cha: 13 }]) {
    const c = character("2024", "Paladin", 1, { scores });
    const { review } = await everyOutput(c.build, c.result, c.cls);
    assert.equal(review.ability, "cha");
    assert.equal(review.dc, String(8 + 2 + Math.floor((scores.cha - 10) / 2)));
  }
});

test("2014 unarmored Human Monk 5, DEX 15 and WIS 14: AC 14, 40 ft, unarmed +5 for 1d6 + 2, a dart 1d4 + 2, in every output", async () => {
  const c = character("2014", "Monk", 5, { sub: "Open Hand", scores: { dex: 15, wis: 14 }, unarmored: true });
  // No weapons were bought: add the dart the specification checks separately.
  const build = { ...c.build, classEquipment: "GOLD", purchases: [{ name: "Dart", quantity: 2 }] };
  const result = buildSheet(build, buildDataFor(build, c.d));
  const { review, sheet, page } = await everyOutput(build, result, c.cls);
  assert.deepEqual([review.ac, review.speed], ["14", "40 ft"]);
  const row = (name: string) => sheet.attacks.find((a) => a.name === name);
  assert.deepEqual([row("Unarmed Strike")?.bonus, row("Unarmed Strike")?.damage.replace(/\s+/g, " ")], [5, "1d6 +2 bludgeoning"]);
  assert.deepEqual([row("Dart")?.bonus, row("Dart")?.damage], [5, "1d4 + 2 piercing"]);
  assert.ok(page.includes("Unarmed Strike") && page.includes("1d6 +2 bludgeoning"), "the printed sheet lists it");
});

test("initiative: the sheet keeps the bonus on top of Dexterity, so the app's roll, the PDF and print all show Review's total", async () => {
  const mod = (score: number) => Math.floor((score - 10) / 2);
  // A 2014 Fighter with DEX 16 and nothing else: +3 in Review, so the sheet's own value is 0.
  const plain = character("2014", "Fighter", 3, { scores: { dex: 16 } });
  assert.equal(plain.result.sheet.initiative, "+3");
  const plainSheet = toPlaySheet(plain.build, plain.result, { cls: plain.cls });
  assert.equal(plainSheet.initiative, 0, "Dexterity is not written into the sheet's initiative bonus");
  assert.equal(rollSpec(plainSheet, "initiative", "").formula, "1d20+3", "the app rolls what Review says");
  // Characters whose initiative has more in it than Dexterity (Alert, Jack of All Trades,
  // Remarkable Athlete), and one with a penalty.
  for (const c of [character("2024", "Rogue", 3), character("2014", "Bard", 9), character("2014", "Fighter", 7), character("2024", "Wizard", 5, { scores: { dex: 8 } })]) {
    const where = `${c.build.edition} ${c.cls.name} ${c.result.level}`;
    const total = Number(c.result.sheet.initiative);
    const sheet = toPlaySheet(c.build, c.result, { cls: c.cls });
    assert.equal(sheet.initiative, total - mod(c.result.scores.dex), `${where}: the sheet holds only what is added to Dexterity`);
    assert.equal(rollSpec(sheet, "initiative", "").formula, `1d20${total >= 0 ? "+" : ""}${total}`, `${where}: the app's roll`);
    assert.equal((await pdfFields(sheet)).Initiative, `${total >= 0 ? "+" : "-"}${Math.abs(total)}`, `${where}: the PDF's Initiative box`);
    assert.ok(printableSheet(sheet).includes(`<b>${signed(total)}</b><span>Initiative</span>`), `${where}: the printed sheet`);
  }
  // A sheet made by hand in the app, never by the builder: DEX 16 and a +1 of its own is +4 on paper too.
  const own = sheetSchema.parse({ ...blankSheet(), name: "Hand Made", scores: { ...blankSheet().scores, dex: 16 }, initiative: 1 }) as PlaySheet;
  assert.equal((await pdfFields(own)).Initiative, "+4");
  assert.ok(printableSheet(own).includes("<b>+4</b><span>Initiative</span>"));
});

test("a multiclass caster's slots are on the sheet, in the PDF and in print, also where no spell has that level", async () => {
  const c = character("2024", "Wizard", 1, { scores: { int: 15, wis: 14 } });
  const cleric = classOf("2024", "Cleric");
  const build = { ...c.build, classes: [...c.build.classes, { key: cleric.key, levels: 2 }] };
  const result = buildSheet(build, buildDataFor(build, c.d));
  const { review, page, sheet } = await everyOutput(build, result, c.cls);
  assert.equal(review.slots, "1:4 2:2");
  assert.ok(!sheet.spells.some((s) => s.level === 2), "no level 2 spell is known");
  assert.ok(page.includes("Level 2 (2 slots)"), "the level 2 slots are printed all the same");
  // Each class's own casting line is in the features, since the sheet has one spellcasting box.
  assert.match(sheet.features, /Spellcasting \(Wizard\): Intelligence, spell save DC \d+, spell attack \+\d+\./);
  assert.match(sheet.features, /Spellcasting \(Cleric\): Wisdom, spell save DC \d+, spell attack \+\d+\./);
});

test("a level 20 caster with a long name in several scripts: every output holds it whole, nothing is cut, the credits stay", async () => {
  const c = character("2014", "Druid", 20, { sub: "Land" });
  const name = "Ætheløs Ünïcödé-Šárka 阿爾忒彌斯 Долгое Имя Ωμέγα of the Seven Whispering Moons";
  assert.ok(name.length <= 120);
  const build = { ...c.build, name };
  const result = buildSheet(build, buildDataFor(build, c.d));
  const sheet = toPlaySheet(build, result, { cls: c.cls, credits: ["Example Credit Line One.", "Example Credit Line Two."] });
  assert.equal(sheet.name, name);
  assert.ok(sheet.features.length <= SHEET_TEXT_LIMIT && sheet.source.length <= SHEET_TEXT_LIMIT);
  assert.ok(sheet.features.includes("Example Credit Line One.") && sheet.features.includes("Example Credit Line Two."), "credits survive the fitting");
  assert.deepEqual(readBuild(sheet.source), JSON.parse(JSON.stringify(build)), "the whole build is in the sheet");
  assert.deepEqual(sheetSchema.parse(JSON.parse(JSON.stringify(sheet))), sheet);
  const fields = await pdfFields(sheet);
  // The PDF's own fonts can't draw every script, so the visible name is a stand-in; the
  // character inside the file keeps the real one, and that is what reopens.
  assert.equal((sheetSchema.parse(embeddedCharacter(fields)) as PlaySheet).name, name);
  assert.ok(fields.CharacterName && fields.CharacterName.length > 0);
  const page = printableSheet(sheet);
  assert.ok(page.includes(`<h1>${name}</h1>`), "the printed sheet carries the name as typed");
});

test("after a level-up the merged sheet shows what Review worked out, and keeps what the player owns", async () => {
  const before = character("2014", "Monk", 4, { sub: "Open Hand", unarmored: true });
  const cls = before.cls;
  const sheet = toPlaySheet(before.build, before.result, { cls });
  const played: PlaySheet = {
    ...sheet,
    hp: sheet.maxHp - 6,
    notes: "Owes the ferryman two silver.",
    coins: { ...sheet.coins, gp: sheet.coins.gp + 7 },
    equipment: [...sheet.equipment, { name: "Lucky river stone", quantity: 1, notes: "", weight: 0.5, equipped: false }],
    attacks: [...sheet.attacks, { name: "Improvised oar", bonus: 3, damage: "1d6 bludgeoning", notes: "my own" }],
    resources: sheet.resources.map((r) => (r.name === "Ki Points" ? { ...r, current: 1 } : r)),
  };
  const build = { ...before.build, classes: [{ ...before.build.classes[0]!, levels: 5 }] };
  const result = buildSheet(build, buildDataFor(build, before.d));
  const merged = applyBuild(played, build, result, { cls }, { result: before.result });
  // What the builder owns follows the new level.
  assert.equal(String(merged.maxHp), result.sheet.hitPoints);
  assert.equal(merged.speed, result.sheet.speed);
  assert.equal(merged.level, 5);
  assert.equal(merged.attacks.find((a) => a.name === "Unarmed Strike")?.damage.replace(/\s+/g, " "), "1d6 +2 bludgeoning".replace("+2", `+${Math.floor((result.scores.dex - 10) / 2)}`));
  // What the player owns is untouched.
  assert.equal(merged.maxHp - merged.hp, 6, "damage taken");
  assert.equal(merged.notes, played.notes);
  assert.equal(merged.coins.gp, played.coins.gp);
  assert.ok(merged.equipment.some((e) => e.name === "Lucky river stone"));
  assert.ok(merged.attacks.some((a) => a.name === "Improvised oar" && a.damage === "1d6 bludgeoning"));
  assert.equal(merged.resources.find((r) => r.name === "Ki Points")?.max, 5);
  assert.ok((merged.resources.find((r) => r.name === "Ki Points")?.current ?? 0) <= 5);
  // And the merged sheet goes through the PDF and print like any other.
  const fields = await pdfFields(merged);
  assert.equal(fields.HPMax, String(merged.maxHp));
  assert.equal(fields.HPCurrent, String(merged.hp));
  assert.ok(printableSheet(merged).includes("Improvised oar"));
});
