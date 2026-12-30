import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rollSpec } from "../characters/model.mjs";
import { itemIndex } from "./game-ready.ts";
import {
  backgroundRules,
  blankBuild,
  buildSheet,
  classRules,
  equipmentOptions,
  featRules,
  improvementSlots,
  pactSlots,
  pointBuySpent,
  spellAllowance,
  spellRules,
  spellSlots,
  speciesRules,
  subclassRules,
  upgradeBuild,
  type BuildData,
  type CharacterBuild,
} from "./rules.ts";
import { applyBuild, initiativeCorrection, kitItems, readBuild, toPlaySheet, BUILDER_SPELL_SOURCE } from "./play-sheet.ts";

const rows = (file: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${file}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
const classRows = rows("classes-srd-2024");
const classes = new Map(classRows.filter((r) => !r.subclass_of).map((r) => classRules(r)).map((c) => [c.key, c]));
const subclasses = new Map(classRows.filter((r) => r.subclass_of).map((r) => subclassRules(r)).map((s) => [s.key, s]));
const feats = new Map(rows("feats-srd-2024").map((r) => featRules(r)).map((f) => [f.key, f]));
const spells = new Map(rows("spells-srd-2024").map((r) => spellRules(r)).map((s) => [s.key, s]));
const species = (name: string) => speciesRules(rows("species-srd-2024").find((r) => r.name === name)!);
const background = (name: string) => backgroundRules(rows("backgrounds-srd-2024").find((r) => r.name === name)!);
const cls = (name: string) => [...classes.values()].find((c) => c.name === name)!;
const items = itemIndex(rows("items-srd-2024"));
const data = (extra: Partial<BuildData> = {}): BuildData => ({ classes, subclasses, feats, spells, items, ...extra });
const spellKey = (name: string) => [...spells.values()].find((s) => s.name === name)!.key;

const fighterBuild = (): CharacterBuild => ({
  ...blankBuild(),
  name: "Mira",
  species: "srd-2024_human",
  background: "srd-2024_soldier",
  classes: [{ key: cls("Fighter").key, levels: 1 }],
  scores: { method: "standard", base: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 } },
  bonuses: { str: 2, con: 1 },
  classSkills: ["Perception", "Survival"],
  classEquipment: "A",
  // Every choice a 2024 Human Soldier Fighter makes (game-ready.ts lists them).
  choices: {
    "human:skill": ["Insight"],
    "human:feat": ["Alert"],
    "Human:size": ["Medium"],
    languages: ["Dwarvish", "Elvish"],
    "bg:tool": ["Dice Set"],
    "Fighter:style": ["Great Weapon Fighting"],
    "Fighter:mastery": ["Greatsword", "Javelin", "Longsword"],
  },
});

test("every 2024 class reads its hit die, saves, skills, improvements and subclass level", () => {
  assert.equal(classes.size, 12);
  for (const c of classes.values()) {
    assert.ok([6, 8, 10, 12].includes(c.hitDie), `${c.name} hit die ${c.hitDie}`);
    assert.equal(c.saves.length, 2, `${c.name} saves`);
    assert.ok(c.skills.count >= 2 && c.skills.from.length >= c.skills.count, `${c.name} skills`);
    assert.ok(Object.keys(equipmentOptions(c.equipment)).length >= 2, `${c.name} equipment options`);
    assert.equal(c.subclassLevel, 3, `${c.name} subclass level`);
    assert.equal(c.epicBoonLevel, 19);
    assert.ok(c.primaryAbilities.abilities.length >= 1, `${c.name} primary ability`);
  }
  assert.deepEqual(cls("Fighter").saves, ["str", "con"], "the table wins over the API's saving_throws field");
  assert.deepEqual(cls("Fighter").asiLevels, [4, 6, 8, 12, 14, 16]);
  assert.deepEqual(cls("Rogue").asiLevels, [4, 8, 10, 12, 16]);
  assert.equal(cls("Wizard").skills.from.includes("Insight"), true, "'In sight' in the source text still reads as Insight");
  assert.equal(cls("Bard").skills.from.length, 18, "Choose any 3 skills");
  assert.equal(subclasses.size, 12);
  assert.equal(subclasses.get("srd-2024_champion")?.classKey, cls("Fighter").key);
});

test("species, backgrounds, feats and spells", () => {
  const dwarf = species("Dwarf");
  assert.deepEqual([dwarf.speed, dwarf.darkvision], [30, 120]);
  const soldier = background("Soldier");
  assert.deepEqual(soldier.abilities, ["str", "dex", "con"]);
  assert.deepEqual(soldier.skills, ["Athletics", "Intimidation"]);
  assert.equal(equipmentOptions(soldier.equipment).B, "50 GP");
  const grappler = [...feats.values()].find((f) => f.name === "Grappler")!;
  assert.deepEqual(grappler.abilityChoice, ["str", "dex"]);
  assert.equal([...feats.values()].find((f) => f.name === "Ability Score Improvement")!.repeatable, true);
  const fireBolt = spells.get(spellKey("Fire Bolt"))!;
  assert.equal(fireBolt.level, 0);
  assert.ok(fireBolt.classes.includes("Wizard"));
});

test("spell slots, Pact Magic and spell allowances follow the SRD 5.2 tables", () => {
  assert.deepEqual(spellSlots([{ cls: cls("Wizard"), levels: 5 }]).slots.map((s) => s.max), [4, 3, 2]);
  assert.deepEqual(spellSlots([{ cls: cls("Paladin"), levels: 1 }]).slots.map((s) => s.max), [2], "2024 Paladins cast from level 1");
  // Multiclass: Paladin 5 (half, rounded up: 3) + Sorcerer 3 = caster level 6.
  assert.equal(spellSlots([{ cls: cls("Paladin"), levels: 5 }, { cls: cls("Sorcerer"), levels: 3 }]).casterLevel, 6);
  assert.deepEqual(pactSlots(1), { count: 1, level: 1 });
  assert.deepEqual(pactSlots(5), { count: 2, level: 3 });
  assert.deepEqual(pactSlots(11), { count: 3, level: 5 });
  assert.deepEqual(pactSlots(20), { count: 4, level: 5 });
  assert.deepEqual(spellAllowance(cls("Wizard"), 1), { cantrips: 3, prepared: 4, maxLevel: 1, counted: true });
  assert.deepEqual(spellAllowance(cls("Wizard"), 10), { cantrips: 5, prepared: 15, maxLevel: 5, counted: true });
  assert.deepEqual(spellAllowance(cls("Ranger"), 9), { cantrips: 0, prepared: 9, maxLevel: 3, counted: true });
  assert.deepEqual(spellAllowance(cls("Fighter"), 20), { cantrips: 0, prepared: 0, maxLevel: 0, counted: false });
});

test("a level 1 Human Soldier Fighter in chain mail", () => {
  const r = buildSheet(fighterBuild(), data({ species: species("Human"), background: background("Soldier") }));
  assert.deepEqual(r.todo, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.sheet.classLevel, "Fighter 1");
  assert.deepEqual([r.scores.str, r.scores.con], [17, 14]);
  assert.equal(r.sheet.armorClass, "16", "chain mail, no Dex");
  assert.equal(r.sheet.hitPoints, "12", "10 + Con 2");
  assert.equal(r.sheet.hitDice, "1d10");
  assert.equal(r.sheet.saves.str, "+5");
  assert.equal(r.sheet.skills.find((s) => s.name === "Athletics")!.bonus, "+5", "Soldier's Athletics");
  assert.equal(r.sheet.passivePerception, "13");
  assert.match(r.sheet.features, /Second Wind/);
  assert.match(r.sheet.features, /Feat: Savage Attacker/);
});

test("levelling: subclass, improvements, feats, hit points and proficiency", () => {
  const first = fighterBuild();
  const build: CharacterBuild = { ...first, classes: [{ key: cls("Fighter").key, levels: 6 }], choices: { ...first.choices, "Fighter:mastery": ["Greatsword", "Javelin", "Longsword", "Flail"] } };
  const before = buildSheet(build, data({ species: species("Human"), background: background("Soldier") }));
  assert.ok(before.todo.includes("Choose a Fighter subclass."));
  assert.ok(before.todo.includes("Choose Fighter 4 (Ability Score Improvement)."));
  assert.ok(before.todo.includes("Choose Fighter 6 (Ability Score Improvement)."));
  assert.deepEqual(improvementSlots(build, classes).map((s) => s.slot), [`${cls("Fighter").key}@4`, `${cls("Fighter").key}@6`]);
  const grappler = [...feats.values()].find((f) => f.name === "Grappler")!;
  const r = buildSheet(
    {
      ...build,
      classes: [{ key: cls("Fighter").key, levels: 6, subclass: "srd-2024_champion" }],
      improvements: [
        { slot: `${cls("Fighter").key}@4`, kind: "asi", asi: { str: 1, con: 1 } },
        { slot: `${cls("Fighter").key}@6`, kind: "feat", feat: grappler.key, featAbility: "str" },
      ],
    },
    data({ species: species("Human"), background: background("Soldier") }),
  );
  assert.deepEqual(r.todo, []);
  assert.deepEqual([r.scores.str, r.scores.con], [19, 15]);
  assert.equal(r.sheet.classLevel, "Fighter (Champion) 6");
  // 10 + 5 levels x 6 (average of d10) + Con 2 x 6.
  assert.equal(r.sheet.hitPoints, String(10 + 5 * 6 + 2 * 6));
  assert.equal(r.sheet.hitDice, "6d10");
  assert.equal(r.sheet.proficiency, "+3");
  assert.match(r.sheet.features, /Improved Critical \(Champion 3\)/);
  assert.match(r.sheet.features, /Extra Attack \(Fighter 5\)/);
  assert.match(r.sheet.features, /Feat: Grappler/);
  assert.doesNotMatch(r.sheet.features, /Superior Critical/, "a level 15 feature stays out at 6");
  // Rolled hit points: each roll must fit the die.
  const rolled = buildSheet({ ...build, hp: { method: "rolled", rolls: [10, 3, 11] } }, data());
  assert.ok(rolled.todo.some((t) => /Enter roll 3 \(1 to 10\)/.test(t)));
  assert.ok(rolled.todo.some((t) => /Enter roll 4/.test(t)));
});

test("multiclassing, spells and Dwarven Toughness", () => {
  const wizard = cls("Wizard"),
    cleric = cls("Cleric");
  const chosen = ["Fire Bolt", "Light", "Mage Hand", "Magic Missile", "Shield", "Sleep", "Detect Magic"].map(spellKey);
  const build: CharacterBuild = {
    ...blankBuild(),
    name: "Brannoc",
    species: "srd-2024_dwarf",
    background: "srd-2024_acolyte",
    classes: [
      { key: wizard.key, levels: 1 },
      { key: cleric.key, levels: 1 },
    ],
    scores: { method: "standard", base: { str: 8, dex: 12, con: 14, int: 15, wis: 13, cha: 10 } },
    bonuses: { int: 2, wis: 1 },
    classSkills: ["Arcana", "History"],
    spells: { [wizard.key]: chosen },
  };
  const r = buildSheet(build, data({ species: species("Dwarf"), background: background("Acolyte") }));
  assert.equal(r.level, 2);
  assert.equal(r.sheet.classLevel, "Wizard 1 / Cleric 1");
  assert.equal(r.sheet.hitDice, "1d6 + 1d8");
  // 6 + (8/2 + 1) + Con 2 x 2 + Dwarven Toughness 2.
  assert.equal(r.sheet.hitPoints, String(6 + 5 + 4 + 2));
  assert.deepEqual(r.slots.map((s) => s.max), [3], "caster level 2");
  assert.ok(r.todo.some((t) => /Cleric: 0 of 3 cantrips/.test(t)));
  assert.ok(r.todo.some((t) => /Cleric: 0 of 4 prepared spells/.test(t)));
  // A build from before the spellbook (2026-12-28): the cantrips and prepared spells are all
  // chosen, and the only Wizard reminder is the two book entries still to pick.
  assert.deepEqual(r.todo.filter((t) => /^Wizard:/.test(t)), ["Wizard: 4 of 6 spells in the spellbook."]);
  assert.ok(!r.warnings.some((w) => /spellbook/.test(w)), "the prepared spells stand in for the old build's book");
  assert.equal(r.spells.length, 7);
  assert.ok(!r.warnings.some((w) => /Multiclassing/.test(w)));
  const weak = buildSheet({ ...build, bonuses: { int: 2, cha: 1 }, scores: { ...build.scores, base: { ...build.scores.base, wis: 12 } } }, data());
  assert.ok(weak.warnings.some((w) => /Multiclassing into or out of Cleric needs Wisdom 13/.test(w)));
  const wrong = buildSheet({ ...build, spells: { [wizard.key]: [...chosen, spellKey("Cure Wounds")] } }, data());
  assert.ok(wrong.warnings.some((w) => /Cure Wounds isn't on the Wizard spell list/.test(w)));
});

test("point buy, unarmoured classes, and old level-1 builds", () => {
  const base = { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 };
  assert.equal(pointBuySpent(base), 0 + 7 + 5 + 9 + 4 + 2);
  const barb = buildSheet(
    {
      ...blankBuild(),
      name: "Gorm",
      classes: [{ key: cls("Barbarian").key, levels: 1 }],
      scores: { method: "standard", base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } },
      classSkills: ["Athletics"],
      classEquipment: "B",
    },
    data(),
  );
  assert.equal(barb.sheet.armorClass, String(10 + 1 + 2), "Unarmored Defense: 10 + Dex + Con");
  assert.ok(barb.todo.some((t) => /Choose 2 class skills \(1 chosen\)/.test(t)));
  assert.ok(buildSheet({ ...blankBuild(), bonuses: { str: 3 } }, data({ background: background("Soldier") })).warnings.some((w) => /\+2 at most/.test(w)));
  // A phase 1 build (v1) still reads. (Keys come from the data, not typed out: gitleaks takes a
  // literal "classKey: <slug>" for an API key.)
  const fighterKey = cls("Fighter").key;
  const v1 = { v: 1, edition: "2024", name: "Old", level: 1, species: "s", classKey: fighterKey, background: "b", scores: blankBuild().scores, bonuses: {}, classSkills: [], classEquipment: "A", backgroundEquipment: "A" };
  const up = upgradeBuild(v1 as never);
  assert.deepEqual([up.v, up.classes, up.hp.method, up.improvements, up.spells], [2, [{ key: fighterKey, levels: 1 }], "average", [], {}]);
});

test("personal details go to the sheet's own text, and an edit works on that text", () => {
  const soldier = background("Soldier"),
    fighter = cls("Fighter");
  const story = "Player: Sam\nAlignment: Lawful Neutral\nTrait: Counts everything.\nHook: A letter arrived.";
  const build = { ...fighterBuild(), story };
  const result = buildSheet(build, data({ species: species("Human"), background: soldier }));
  const sheet = toPlaySheet(build, result, { cls: fighter, background: soldier });
  assert.equal(sheet.description, story, "the sheet's Personality & background text");
  // The saved build leaves the story out: from here on it is the sheet's text, which the player
  // keeps changing, so an edit never brings an old copy back.
  assert.equal(sheet.source.includes("Counts everything"), false);
  assert.equal(readBuild(sheet.source)!.story, undefined);
  const earlier = readBuild(`lootsplitter-build:v1:${JSON.stringify(build)}`)!;
  assert.equal(earlier.story, undefined, "a story an earlier builder kept in the build is not read back");
  // The player rewrites the box on the sheet; Level up / Edit build without touching the
  // details keeps it, and changing a detail in the builder writes the new text.
  const played = { ...sheet, description: `${story}\nGrew up on the docks.` };
  assert.equal(applyBuild(played, earlier, result, { cls: fighter, background: soldier }).description, played.description);
  const changed = applyBuild(played, { ...earlier, story: played.description.replace("Lawful Neutral", "Neutral Good") }, result, { cls: fighter, background: soldier });
  assert.match(changed.description, /^Player: Sam\nAlignment: Neutral Good\n/);
  assert.match(changed.description, /Grew up on the docks\.$/);
  // Emptied in the builder: the box is emptied, not left as it was.
  assert.equal(applyBuild(played, { ...earlier, story: "" }, result, { cls: fighter, background: soldier }).description, "");
});

test("the built sheet is valid, keeps its build, and Edit build keeps the player's own things", () => {
  assert.deepEqual(kitItems("Chain Mail, Greatsword, 8 Javelins, and 4 GP; Spear, 14 GP"), {
    items: [
      { name: "Chain Mail", quantity: 1 },
      { name: "Greatsword", quantity: 1 },
      { name: "Javelins", quantity: 8 },
      { name: "Spear", quantity: 1 },
    ],
    gp: 18,
  });
  const soldier = background("Soldier"),
    fighter = cls("Fighter");
  const build = fighterBuild();
  const result = buildSheet(build, data({ species: species("Human"), background: soldier }));
  const sheet = toPlaySheet(build, result, { cls: fighter, background: soldier });
  // Review says +4 (Dexterity +2, Alert +2). The sheet's own initiative value is what is added
  // to Dexterity (the app's sheet adds the modifier itself when it shows and rolls it), so it
  // holds Alert's +2 and the app's roll comes to +4. Until 2026-12-28 the builder wrote the whole
  // +4 there, and the app's sheet showed and rolled +6.
  assert.equal(result.sheet.initiative, "+4");
  assert.deepEqual([sheet.hp, sheet.maxHp, sheet.ac, sheet.initiative, sheet.proficiency, sheet.level], [12, 12, 16, 2, 2, 1], "Alert adds the proficiency bonus to initiative");
  assert.equal(rollSpec(sheet, "initiative", "").formula, "1d20+4", "the app's sheet rolls what Review shows");
  // A sheet the builder saved before: the whole bonus is in the sheet's value. Review says what a
  // save will change, and the save puts it right. A sheet saved since has nothing to say.
  const before = { ...sheet, initiative: 4 };
  assert.equal(rollSpec(before, "initiative", "").formula, "1d20+6");
  assert.equal(initiativeCorrection(before, result.sheet.initiative, result), "Initiative on the sheet +6 → +4: an earlier version of the builder counted Dexterity twice.");
  assert.equal(initiativeCorrection(sheet, result.sheet.initiative, result), undefined);
  assert.equal(applyBuild(before, build, result, { cls: fighter, background: soldier }).initiative, 2, "Level up / Edit build and a save correct it");
  assert.equal(sheet.skills.Athletics.rank, 1);
  assert.equal(sheet.coins.gp, 18);
  assert.deepEqual(readBuild(sheet.source), build);
  assert.equal(readBuild("Imported from a PDF"), null);
  // Play a bit: take 5 damage, add a note and a spell of your own, then level up to 2.
  const played = {
    ...sheet,
    hp: 7,
    features: sheet.features + "\n\nMy notes: owes Bram 5 gp.",
    spells: [{ name: "Homebrew trick", level: 0, prepared: true, description: "", formula: "", source: "Mine" }],
  };
  const next = { ...build, classes: [{ key: fighter.key, levels: 2 }] };
  const nextResult = buildSheet(next, data({ species: species("Human"), background: soldier }));
  const levelled = applyBuild(played, next, nextResult, { cls: fighter, background: soldier }, [result.sheet.features, result.sheet.proficiencies].join("\n\n"));
  assert.equal(levelled.level, 2);
  assert.equal(levelled.maxHp, 12 + 6 + 2);
  assert.equal(levelled.hp, levelled.maxHp - 5, "damage taken carries over");
  assert.equal(levelled.ac, 16);
  assert.equal(levelled.coins.gp, 18, "coins untouched");
  assert.match(levelled.features, /Action Surge/);
  assert.match(levelled.features, /My notes: owes Bram 5 gp\.$/);
  assert.deepEqual(levelled.spells.map((s) => s.source), ["Mine"]);
  assert.deepEqual(readBuild(levelled.source)?.classes, [{ key: fighter.key, levels: 2 }]);
  // A wizard's builder spells are replaced on edit; slots keep what was used.
  const wiz = cls("Wizard");
  const wb: CharacterBuild = { ...build, classes: [{ key: wiz.key, levels: 3 }], spells: { [wiz.key]: [spellKey("Fire Bolt"), spellKey("Shield")] } };
  const ws = toPlaySheet(wb, buildSheet(wb, data()), { cls: wiz });
  assert.deepEqual(ws.slots, [
    { level: 1, max: 4, used: 0 },
    { level: 2, max: 2, used: 0 },
  ]);
  assert.equal(ws.spellAbility, "int");
  assert.ok(ws.spells.every((s) => s.source.startsWith(BUILDER_SPELL_SOURCE)));
  const wb2 = { ...wb, spells: { [wiz.key]: [spellKey("Fire Bolt")] } };
  const ws2 = applyBuild(
    {
      ...ws,
      slots: [
        { level: 1, max: 4, used: 3 },
        { level: 2, max: 2, used: 2 },
      ],
    },
    wb2,
    buildSheet(wb2, data()),
    { cls: wiz },
  );
  assert.deepEqual(ws2.spells.map((s) => s.name), ["Fire Bolt"]);
  assert.deepEqual(ws2.slots.map((s) => s.used), [3, 2]);
});
