import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  backgroundRules,
  blankBuild,
  buildSheet,
  classRules,
  equipmentOptions,
  pointBuySpent,
  speciesRules,
  type CharacterBuild,
} from "./rules.ts";

const rows = (file: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${file}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
const byName = (file: string, name: string) => rows(file).find((r) => r.name === name && !r.subclass_of)!;
const fighter = classRules(byName("classes-srd-2024", "Fighter")),
  wizard = classRules(byName("classes-srd-2024", "Wizard")),
  barbarian = classRules(byName("classes-srd-2024", "Barbarian"));

test("every 2024 class reads its hit die, saves and skill choice from the Core Traits table", () => {
  const all = rows("classes-srd-2024").filter((r) => !r.subclass_of).map((r) => classRules(r));
  assert.equal(all.length, 12);
  for (const c of all) {
    assert.ok([6, 8, 10, 12].includes(c.hitDie), `${c.name} hit die ${c.hitDie}`);
    assert.equal(c.saves.length, 2, `${c.name} saves`);
    assert.ok(c.skills.count >= 2 && c.skills.from.length >= c.skills.count, `${c.name} skills`);
    assert.ok(Object.keys(equipmentOptions(c.equipment)).length >= 2, `${c.name} equipment options`);
  }
  assert.deepEqual(fighter.saves, ["str", "con"], "the table wins over the API's saving_throws field");
  assert.equal(wizard.skills.from.includes("Insight"), true, "'In sight' in the source text still reads as Insight");
  assert.equal(all.find((c) => c.name === "Bard")!.skills.from.length, 18, "Choose any 3 skills");
  assert.equal(fighter.subclassLevel, 3);
  assert.ok(fighter.features.some((f) => f.name === "Second Wind"));
});

test("species and backgrounds", () => {
  const dwarf = speciesRules(byName("species-srd-2024", "Dwarf"));
  assert.equal(dwarf.speed, 30);
  assert.equal(dwarf.darkvision, 120);
  const soldier = backgroundRules(byName("backgrounds-srd-2024", "Soldier"));
  assert.deepEqual(soldier.abilities, ["str", "dex", "con"]);
  assert.deepEqual(soldier.skills, ["Athletics", "Intimidation"]);
  assert.equal(soldier.feat, "Savage Attacker");
  assert.deepEqual(Object.keys(equipmentOptions(soldier.equipment)), ["A", "B"]);
  assert.equal(equipmentOptions(soldier.equipment).B, "50 GP");
});

test("a level 1 Human Soldier Fighter in chain mail", () => {
  const build: CharacterBuild = {
    ...blankBuild(),
    name: "Mira",
    species: "srd-2024_human",
    classKey: fighter.key,
    background: "srd-2024_soldier",
    scores: { method: "standard", base: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 } },
    bonuses: { str: 2, con: 1 },
    classSkills: ["Perception", "Survival"],
    classEquipment: "A",
  };
  const r = buildSheet(build, {
    cls: fighter,
    species: speciesRules(byName("species-srd-2024", "Human")),
    background: backgroundRules(byName("backgrounds-srd-2024", "Soldier")),
  });
  assert.deepEqual(r.todo, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.sheet.classLevel, "Fighter 1");
  assert.deepEqual([r.scores.str, r.scores.con], [17, 14]);
  assert.equal(r.sheet.abilities.str.modifier, "+3");
  assert.equal(r.sheet.armorClass, "16", "chain mail, no Dex");
  assert.equal(r.sheet.hitPoints, "12", "10 + Con 2");
  assert.equal(r.sheet.hitDice, "1d10");
  assert.equal(r.sheet.saves.str, "+5");
  assert.equal(r.sheet.saves.dex, "+2");
  assert.equal(r.sheet.skills.find((s) => s.name === "Athletics")!.bonus, "+5", "Soldier's Athletics");
  assert.equal(r.sheet.passivePerception, "13", "10 + Wis 1 + proficiency 2");
  assert.match(r.sheet.equipment, /Chain Mail/);
  assert.match(r.sheet.features, /Second Wind/);
  assert.match(r.sheet.features, /Feat: Savage Attacker/);
});

test("unarmoured classes, point buy, and what's still to choose", () => {
  const elf = speciesRules(byName("species-srd-2024", "Elf"));
  const sage = backgroundRules(byName("backgrounds-srd-2024", "Sage"));
  const base = { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 };
  assert.equal(pointBuySpent(base), 0 + 7 + 5 + 9 + 4 + 2);
  const wiz = buildSheet(
    { ...blankBuild(), name: "Quill", scores: { method: "point-buy", base }, bonuses: { int: 2, con: 1 }, classSkills: ["Arcana", "Investigation"], classEquipment: "A" },
    { cls: wizard, species: elf, background: sage },
  );
  assert.deepEqual(wiz.todo, []);
  assert.equal(wiz.sheet.armorClass, "12", "10 + Dex 2");
  assert.equal(wiz.sheet.hitPoints, "8", "6 + Con 2");
  assert.ok(wiz.warnings.some((w) => /Arcana comes from the background/.test(w)), "Sage gives Arcana already");
  const barb = buildSheet(
    { ...blankBuild(), name: "Gorm", scores: { method: "standard", base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } }, bonuses: {}, classSkills: ["Athletics"], classEquipment: "B" },
    { cls: barbarian },
  );
  assert.equal(barb.sheet.armorClass, String(10 + 1 + 2), "Unarmored Defense: 10 + Dex + Con");
  assert.ok(barb.todo.some((t) => /Choose a species/.test(t)));
  assert.ok(barb.todo.some((t) => /Choose 2 class skills \(1 chosen\)/.test(t)));
  assert.ok(buildSheet({ ...blankBuild(), bonuses: { str: 3 } }, {}).warnings.some((w) => /\+2 at most/.test(w)));
});

test("the built sheet is a valid character sheet, with its build kept for later", async () => {
  const { toPlaySheet, readBuild, kitItems } = await import("./play-sheet.ts");
  assert.deepEqual(kitItems("Chain Mail, Greatsword, Flail, 8 Javelins, Dungeoneer's Pack, and 4 GP; Spear, 14 GP"), {
    items: [
      { name: "Chain Mail", quantity: 1 },
      { name: "Greatsword", quantity: 1 },
      { name: "Flail", quantity: 1 },
      { name: "Javelins", quantity: 8 },
      { name: "Dungeoneer's Pack", quantity: 1 },
      { name: "Spear", quantity: 1 },
    ],
    gp: 18,
  });
  const soldier = backgroundRules(byName("backgrounds-srd-2024", "Soldier"));
  const build: CharacterBuild = {
    ...blankBuild(),
    name: "Mira",
    scores: { method: "standard", base: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 } },
    bonuses: { str: 2, con: 1 },
    classSkills: ["Perception", "Survival"],
  };
  const result = buildSheet(build, { cls: fighter, species: speciesRules(byName("species-srd-2024", "Human")), background: soldier });
  const sheet = toPlaySheet(build, result, { cls: fighter, background: soldier });
  assert.equal(sheet.edition, "2024");
  assert.deepEqual([sheet.hp, sheet.maxHp, sheet.ac, sheet.initiative, sheet.proficiency], [12, 12, 16, 2, 2]);
  assert.equal(sheet.saves.str.rank, 1);
  assert.equal(sheet.skills.Athletics.rank, 1);
  assert.equal(sheet.skills.Arcana.rank, 0);
  assert.equal(sheet.coins.gp, 4 + 14);
  assert.deepEqual(readBuild(sheet.source), build);
  assert.equal(readBuild("Imported from a PDF"), null);
});
