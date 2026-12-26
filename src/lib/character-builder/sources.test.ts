// Character builder phase 3: SRD 5.1 (2014), the third-party books, and a campaign's own index.
// The campaign content here is made up for the test; nothing from any real index is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { backgroundRules, blankBuild, buildSheet, classRules, featRules, spellAllowance, spellRules, spellSlots, speciesRules, subclassRules, type CharacterBuild } from "./rules.ts";
import { campaignContent, readLines, CAMPAIGN_BOOK } from "./custom.ts";
import { bookEntry } from "../quire/index-book-entries.ts";

const rows = (file: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${file}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
const by = <T extends { key: string }>(list: T[]) => new Map(list.map((x) => [x.key, x]));

test("SRD 5.1 (2014) classes, species and spells", () => {
  const classes = rows("classes-srd-2014").filter((r) => !r.subclass_of).map((r) => classRules(r));
  assert.equal(classes.length, 12);
  const get = (n: string) => classes.find((c) => c.name === n)!;
  for (const c of classes) {
    assert.equal(c.rules, "2014");
    assert.equal(c.book, "", `${c.name} is SRD`);
    assert.equal(c.saves.length, 2, `${c.name} saves`);
    assert.ok(c.skills.count >= 2, `${c.name} skill count`);
  }
  assert.deepEqual(get("Fighter").saves.sort(), ["con", "str"]);
  assert.equal(get("Fighter").skills.count, 2);
  assert.ok(get("Fighter").skills.from.includes("Survival"));
  assert.deepEqual(get("Fighter").asiLevels, [4, 6, 8, 12, 14, 16, 19]);
  assert.equal(get("Fighter").subclassLevel, 3, "Martial Archetype");
  assert.equal(get("Cleric").subclassLevel, 1, "Divine Domain");
  assert.equal(get("Wizard").subclassLevel, 2, "Arcane Tradition");
  assert.equal(get("Wizard").caster, "FULL");
  assert.equal(get("Paladin").caster, "HALF");
  assert.match(get("Fighter").equipmentText, /chain mail/);
  // 2014 half casters start at level 2; prepared casters prepare level + modifier.
  assert.deepEqual(spellSlots([{ cls: get("Paladin"), levels: 1 }]).slots, []);
  assert.deepEqual(spellSlots([{ cls: get("Paladin"), levels: 3 }]).slots.map((s) => s.max), [3]);
  assert.deepEqual(spellAllowance(get("Wizard"), 3, 3), { cantrips: 3, prepared: 6, maxLevel: 2, counted: true });
  assert.deepEqual(spellAllowance(get("Sorcerer"), 3), { cantrips: 4, prepared: 4, maxLevel: 2, counted: true });
  // 2014 multiclass rounds half casters down: Paladin 3 (1) + Wizard 2 = caster level 3.
  assert.equal(spellSlots([{ cls: get("Paladin"), levels: 3 }, { cls: get("Wizard"), levels: 2 }]).casterLevel, 3);
  const species = rows("species-srd-2014").map((r) => speciesRules(r));
  const dwarf = species.find((s) => s.name === "Dwarf")!,
    hill = species.find((s) => s.name === "Hill Dwarf")!,
    human = species.find((s) => s.name === "Human")!,
    halfElf = species.find((s) => s.name === "Half-Elf")!;
  assert.deepEqual([dwarf.speed, dwarf.size, dwarf.bonuses], [25, "Medium", { con: 2 }]);
  assert.equal(hill.parent, dwarf.key);
  assert.deepEqual(hill.bonuses, { wis: 1 });
  assert.deepEqual(human.bonuses, { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 });
  assert.deepEqual(halfElf.bonusChoice, { count: 2, amount: 1 });
  assert.equal(halfElf.bonuses.cha, 2);
  assert.ok(!dwarf.traits.some((t) => /^(Age|Speed|Ability Score Increase)$/.test(t.name)));
});

test("a 2014 Hill Dwarf Cleric: species bonuses, lineage, prepared spells", () => {
  const classes = by(rows("classes-srd-2014").filter((r) => !r.subclass_of).map((r) => classRules(r)));
  const subclasses = by(rows("classes-srd-2014").filter((r) => r.subclass_of).map((r) => subclassRules(r)));
  const spells = by(rows("spells-srd-2014").map((r) => spellRules(r)));
  const species = rows("species-srd-2014").map((r) => speciesRules(r));
  const cleric = [...classes.values()].find((c) => c.name === "Cleric")!;
  const life = [...subclasses.values()].find((s) => s.classKey === cleric.key)!;
  const acolyte = backgroundRules(rows("backgrounds-srd-2014")[0]!);
  const pick = (names: string[]) => names.map((n) => [...spells.values()].find((s) => s.name === n)!.key);
  const build: CharacterBuild = {
    ...blankBuild(),
    edition: "2014",
    name: "Thora",
    species: species.find((s) => s.name === "Dwarf")!.key,
    lineage: species.find((s) => s.name === "Hill Dwarf")!.key,
    background: acolyte.key,
    classes: [{ key: cleric.key, levels: 1, subclass: life.key }],
    scores: { method: "standard", base: { str: 14, dex: 8, con: 13, int: 10, wis: 15, cha: 12 } },
    classSkills: ["Medicine", "Religion"],
    // Wisdom 15 + 1 = 16 (+3): 1 + 3 = 4 prepared spells; 3 cantrips.
    spells: { [cleric.key]: pick(["Guidance", "Sacred Flame", "Thaumaturgy", "Bless", "Cure Wounds", "Healing Word", "Shield of Faith"]) },
  };
  const r = buildSheet(build, {
    classes,
    subclasses,
    spells,
    species: species.find((s) => s.name === "Dwarf"),
    lineage: species.find((s) => s.name === "Hill Dwarf"),
    background: acolyte,
  });
  assert.deepEqual([r.scores.con, r.scores.wis], [15, 16]);
  assert.equal(r.sheet.race, "Hill Dwarf");
  assert.equal(r.sheet.speed, "25 ft");
  assert.equal(r.sheet.classLevel, `Cleric (${life.name}) 1`);
  assert.deepEqual(r.slots.map((s) => s.max), [2]);
  assert.ok(!r.todo.some((t) => /prepared|cantrips|ability bonuses/.test(t)), r.todo.join("; "));
  // The 2014 kit's "(a) or (b)" lines are choices; the kit is itemized once they are made.
  assert.ok(r.choices.some((c) => c.id === "kit2014:0" && c.options.length === 2), JSON.stringify(r.choices.map((c) => [c.id, c.options.length])) + r.todo.join(";"));
  assert.ok(r.todo.includes("Starting equipment 1: choose (a) or (b)."));
  assert.deepEqual(r.books, []);
});

test("third-party books are credited and read their own improvements", () => {
  const tp = rows("classes-third-party").filter((r) => !r.subclass_of).map((r) => classRules(r));
  const fighter = tp.find((c) => c.name === "Fighter" && /Black Flag/.test(c.book))!;
  assert.ok(fighter.bookKey, "a document key for the credit");
  assert.deepEqual(fighter.asiLevels, [4, 6, 8, 12, 14, 16, 19], "Black Flag calls it Improvement");
  assert.equal(fighter.epicBoonLevel, 20);
  assert.equal(fighter.subclassLevel, 3);
  const witch = tp.find((c) => c.name === "Witch")!;
  assert.equal(witch.caster, "FULL");
  assert.equal(spellAllowance(witch, 5).counted, false, "no table: spells are listed, not counted");
  const r = buildSheet({ ...blankBuild(), name: "Vex", classes: [{ key: fighter.key, levels: 1 }] }, { classes: by(tp) });
  assert.deepEqual(r.books, [fighter.bookKey]);
  const feats = rows("feats-third-party").map((r) => featRules(r));
  assert.ok(feats.every((f) => f.book && f.bookKey));
});

test("a campaign's own classes, subclasses, species, feats and spells from its index", () => {
  // Rows as a DM would type them into the index workbook (invented for this test).
  const entries = [
    bookEntry("Classes", { Option: "Lamplighter", Type: "Class", "Hit die": "d8", "Primary ability": "Wisdom", "Saving throws": "Dexterity, Wisdom", Skills: "Choose 2: Insight, Perception, Stealth, Survival", Spellcasting: "Half, Wisdom", "Subclass level": "3", Features: "1: Kindle — You light a lantern that sheds bright light.\n2: Wick Sense — You sense flames within 30 feet.\n3: Lamplighter Order — Choose an order." }, "classes-lamplighter"),
    bookEntry("Classes", { Option: "Order of the Long Night", Type: "Subclass", Class: "Lamplighter", Features: "3: Night Watch — You can't be surprised while awake." }, "classes-long-night"),
    bookEntry("Classes", { Option: "Dune Knight", Type: "Subclass", Class: "Fighter", Features: "3: Sand Step — Difficult terrain of sand costs no extra movement." }, "classes-dune"),
    bookEntry("Classes", { Option: "Mystery path", Type: "Subclass" }, "classes-mystery"),
    bookEntry("Species", { Species: "Mothfolk", Type: "Species", Size: "Small", Speed: "25", Darkvision: "60", Traits: "Dusty Wings — You fall gently.\nLamp Drawn — Advantage on saves against being charmed by light." }, "species-mothfolk"),
    bookEntry("Feats", { Feat: "Steady Flame", Type: "Feat", "Feat type": "General", "Ability increase": "Wisdom or Constitution", Summary: "Your light never gutters." }, "feats-steady-flame"),
    bookEntry("Spells", { Spell: "Ember Thread", Type: "Spell", Level: "1", School: "Evocation", Classes: "Lamplighter, Wizard", Tags: "Concentration", Summary: "A line of fire binds a creature." }, "spells-ember-thread"),
  ];
  assert.deepEqual(readLines(entries[0]!.text).fields["hit die"], "d8");
  const library = { packs: [{ format: "lootsplit.resource-pack" as const, version: 1 as const, id: "p", revision: "1", title: "Index", description: "", attribution: "", entries }] };
  const base = rows("classes-srd-2024").filter((r) => !r.subclass_of).map((r) => classRules(r));
  const content = campaignContent(library as never, base);
  const lamp = content.classes[0]!;
  assert.deepEqual([lamp.name, lamp.hitDie, lamp.caster, lamp.saves, lamp.skills.count, lamp.book, lamp.subclassLevel], ["Lamplighter", 8, "HALF", ["dex", "wis"], 2, CAMPAIGN_BOOK, 3]);
  assert.deepEqual(lamp.allFeatures.map((f) => [f.level, f.name]), [[1, "Kindle"], [2, "Wick Sense"], [3, "Lamplighter Order"]]);
  assert.deepEqual(content.subclasses.map((s) => [s.name, s.classKey]), [
    ["Order of the Long Night", lamp.key],
    ["Dune Knight", base.find((c) => c.name === "Fighter")!.key],
  ]);
  assert.deepEqual(content.incomplete.map((i) => i.name), ["Mystery path"]);
  assert.deepEqual([content.species[0]!.size, content.species[0]!.speed, content.species[0]!.darkvision, content.species[0]!.traits.length], ["Small", 25, 60, 2]);
  assert.deepEqual([...content.feats[0]!.abilityChoice].sort(), ["con", "wis"]);
  assert.deepEqual([content.spells[0]!.level, content.spells[0]!.classes, content.spells[0]!.concentration], [1, ["Lamplighter", "Wizard"], true]);
  // Build a Lamplighter 3 of the Long Night with the campaign's spell.
  const classes = by([...base, ...content.classes]);
  const r = buildSheet(
    {
      ...blankBuild(),
      name: "Ione",
      classes: [{ key: lamp.key, levels: 3, subclass: content.subclasses[0]!.key }],
      classSkills: ["Insight", "Stealth"],
      spells: { [lamp.key]: [content.spells[0]!.key] },
    },
    { classes, subclasses: by(content.subclasses), spells: by(content.spells), species: content.species[0] },
  );
  assert.equal(r.sheet.classLevel, "Lamplighter (Order of the Long Night) 3");
  assert.match(r.sheet.features, /Night Watch \(Order of the Long Night 3\)/);
  assert.deepEqual(r.slots.map((s) => s.max), [3], "half caster 3 → caster level 2");
  assert.equal(r.spells[0]!.name, "Ember Thread");
  assert.ok(!r.todo.some((t) => /prepared/.test(t)), "a campaign class's spells aren't counted");
});
