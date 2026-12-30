// Regression tests for the 2026-12-28 character builder review (pass 1: the character is right).
// Expected values are written out here from the handbook tables the review cites, never read
// back from the rules engine, so the engine and its data cannot agree on a wrong answer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildDataFor, quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { BUILDER_SPELL_SOURCE, SHEET_TEXT_LIMIT, applyBuild, isSameBuild, mergeCombat, readBuild, toPlaySheet } from "./play-sheet.ts";
import { sheetSchema } from "../characters/model.mjs";
import { affordable, blankBuild, buildSheet, buildStatus, spellSlots, type AbilityKey, type CharacterBuild } from "./rules.ts";

type Edition = "2024" | "2014";
const load = (edition: Edition) => {
  const rows = (k: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-${edition}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
  return builderDataFrom({ classes: rows("classes"), species: rows("species"), backgrounds: rows("backgrounds"), feats: rows("feats"), spells: rows("spells"), items: rows("items") });
};
const data = { "2024": load("2024"), "2014": load("2014") };
const EDITIONS: Edition[] = ["2014", "2024"];
const classOf = (edition: Edition, name: string) => [...data[edition].classes.values()].find((c) => c.name === name && !c.book)!;
const make = (edition: Edition, name: string, level: number, extra: { gold?: boolean; seed?: number; speciesName?: string } = {}) => {
  const d = data[edition];
  const cls = classOf(edition, name);
  const species = extra.speciesName ? d.species.find((s) => s.name === extra.speciesName && !s.parent) : undefined;
  const made = quickCharacter(d, { edition, level, classKey: cls.key, gold: extra.gold, speciesKey: species?.key }, seeded(extra.seed ?? 11));
  const sheet = toPlaySheet(made.build, made.result, { cls, background: d.backgrounds.find((b) => b.key === made.build.background) });
  return { ...made, cls, sheet, d };
};
/** The same build with different final choices, evaluated again. */
const rebuilt = (edition: Edition, build: CharacterBuild) => buildSheet(build, buildDataFor(build, data[edition]));
const mod = (score: number) => Math.floor((score - 10) / 2);
const prof = (level: number) => 2 + Math.floor((level - 1) / 4);

// Player's Handbook class entries (2014 pp. 51–109; SRD 5.2.1 pp. 28–80): the spellcasting ability.
const CASTS_WITH: Record<string, AbilityKey> = { Bard: "cha", Cleric: "wis", Druid: "wis", Paladin: "cha", Ranger: "wis", Sorcerer: "cha", Warlock: "cha", Wizard: "int" };

test("the saved sheet casts with the class's own ability, in both editions (Cleric WIS, Ranger WIS, Paladin CHA)", () => {
  for (const edition of EDITIONS)
    for (const [name, ability] of Object.entries(CASTS_WITH)) {
      // Half casters have no spells at level 1 in 2014; level 5 has spells for every class.
      const { sheet } = make(edition, name, 5);
      assert.equal(sheet.spellAbility, ability, `${edition} ${name}`);
    }
});

test("spell save DC and attack on the built sheet are 8 + proficiency + the casting modifier", () => {
  for (const edition of EDITIONS)
    for (const [name, ability] of Object.entries(CASTS_WITH)) {
      const { sheet } = make(edition, name, 5);
      assert.equal(8 + prof(5) + mod(sheet.scores[ability]), 8 + sheet.proficiency + mod(sheet.scores[sheet.spellAbility]), `${edition} ${name} DC`);
    }
});

// Class tables: the levels that grant an Ability Score Improvement (2014 PHB class tables; SRD 5.2.1).
const IMPROVEMENTS: Record<string, number[]> = {
  Fighter: [4, 6, 8, 12, 14, 16, 19],
  Rogue: [4, 8, 10, 12, 16, 19],
};
const STANDARD = [4, 8, 12, 16, 19];
const CLASSES = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"];

test("every core class has its whole improvement schedule (2014 Cleric 12 and Warlock 16 included)", () => {
  for (const name of CLASSES) {
    const expected = IMPROVEMENTS[name] ?? STANDARD;
    assert.deepEqual(classOf("2014", name).asiLevels, expected, `2014 ${name}`);
    // 2024: the same class levels; level 19 is the Epic Boon, which the engine keeps separately.
    assert.deepEqual(classOf("2024", name).asiLevels, expected.filter((l) => l !== 19), `2024 ${name}`);
  }
});

test("a generated 2014 Cleric 12 and Warlock 16 choose every improvement they have earned", () => {
  for (const [name, level, count] of [["Cleric", 12, 3], ["Warlock", 16, 4]] as const) {
    const { build, result } = make("2014", name, level);
    assert.equal(build.improvements.length, count, `2014 ${name} ${level}`);
    assert.deepEqual(result.todo, [], `2014 ${name} ${level}`);
  }
});

// Martial Arts die by Monk level (2014 PHB p. 72: d4, d6 at 5, d8 at 11, d10 at 17;
// SRD 5.2.1 p. 50: d6, d8 at 5, d10 at 11, d12 at 17).
const MARTIAL_ARTS: Record<Edition, [number, string][]> = {
  "2014": [[1, "1d4"], [4, "1d4"], [5, "1d6"], [10, "1d6"], [11, "1d8"], [16, "1d8"], [17, "1d10"], [20, "1d10"]],
  "2024": [[1, "1d6"], [4, "1d6"], [5, "1d8"], [10, "1d8"], [11, "1d10"], [16, "1d10"], [17, "1d12"], [20, "1d12"]],
};
test("a Monk's unarmed strike uses the edition's Martial Arts die at levels 1, 4, 5, 10, 11, 16, 17 and 20", () => {
  for (const edition of EDITIONS)
    for (const [level, die] of MARTIAL_ARTS[edition]) {
      const { result } = make(edition, "Monk", level);
      const unarmed = result.attacks.find((a) => /unarmed/i.test(a.name));
      assert.ok(unarmed, `${edition} Monk ${level}: an unarmed strike row`);
      assert.ok(unarmed.damage.startsWith(die), `${edition} Monk ${level}: ${unarmed.damage} should start ${die}`);
    }
});

// Monk weapons are melee weapons (2014 PHB p. 72: shortswords and simple melee weapons without
// heavy or two-handed), so a dart, a simple ranged weapon, keeps its own 1d4.
test("a Monk's dart keeps its own 1d4; a shortsword never exceeds the Martial Arts die's rule", () => {
  for (const edition of EDITIONS)
    for (const level of [1, 5, 11, 17]) {
      const { build } = make(edition, "Monk", level);
      const result = rebuilt(edition, { ...build, purchases: [...(build.purchases ?? []), { name: "Dart", quantity: 10 }, { name: "Shortsword", quantity: 1 }] });
      const dart = result.attacks.find((a) => /^dart/i.test(a.name));
      assert.ok(dart, `${edition} Monk ${level}: a dart row`);
      assert.ok(dart.damage.startsWith("1d4"), `${edition} Monk ${level} dart: ${dart.damage}`);
      const sword = result.attacks.find((a) => /^shortsword/i.test(a.name))!;
      const die = MARTIAL_ARTS[edition].filter(([l]) => l <= level).at(-1)![1];
      const bigger = Number(die.slice(2)) > 6 ? die : "1d6";
      assert.ok(sword.damage.startsWith(bigger), `${edition} Monk ${level} shortsword: ${sword.damage} should start ${bigger}`);
    }
});

// Unarmored Movement (Monk, no armor or shield): +10 ft at 2, +15 at 6, +20 at 10, +25 at 14, +30 at 18.
// Fast Movement (Barbarian, no heavy armor): +10 ft at 5. Same in both editions.
test("Unarmored Movement and Fast Movement are in the sheet's speed", () => {
  const monk: [number, number][] = [[1, 0], [2, 10], [5, 10], [6, 15], [10, 20], [14, 25], [18, 30], [20, 30]];
  for (const edition of EDITIONS) {
    for (const [level, bonus] of monk) {
      const { sheet } = make(edition, "Monk", level, { speciesName: "Human" });
      assert.equal(sheet.speed, `${30 + bonus} ft`, `${edition} Human Monk ${level}`);
    }
    for (const [level, bonus] of [[4, 0], [5, 10], [20, 10]] as const) {
      const { sheet } = make(edition, "Barbarian", level, { speciesName: "Human" });
      assert.equal(sheet.speed, `${30 + bonus} ft`, `${edition} Human Barbarian ${level}`);
    }
  }
});

test("bought with gold: a crossbow gets bolts, a bow gets arrows, and the focus suits the class", () => {
  const FOCUS: Record<string, RegExp> = {
    Wizard: /arcane focus|component pouch|^(crystal|orb|rod|staff|wand)\b/i,
    Sorcerer: /arcane focus|component pouch|^(crystal|orb|rod|staff|wand)\b/i,
    Warlock: /arcane focus|component pouch|^(crystal|orb|rod|staff|wand)\b/i,
    Cleric: /holy symbol|amulet|emblem|reliquary|component pouch/i,
    Paladin: /holy symbol|amulet|emblem|reliquary|component pouch/i,
    Druid: /druidic focus|sprig|totem|wooden staff|yew wand|component pouch/i,
    Ranger: /druidic focus|sprig|totem|wooden staff|yew wand|component pouch/i,
    Bard: /musical instrument|bagpipes|drum|dulcimer|flute|lute|lyre|horn|pan flute|shawm|viol|component pouch/i,
  };
  const anyFocus = /focus|holy symbol|amulet|emblem|reliquary|component pouch/i;
  for (const edition of EDITIONS)
    for (const name of CLASSES)
      for (const seed of [1, 2, 3, 5, 8, 13]) {
        const { build, result } = make(edition, name, 1, { gold: true, seed });
        const names = (build.purchases ?? []).map((p) => p.name);
        const where = `${edition} ${name} seed ${seed}: ${names.join(", ")}`;
        const has = (re: RegExp) => names.some((n) => re.test(n));
        if (has(/crossbow/i)) assert.ok(has(/bolt/i) && !has(/arrow/i), `bolts for a crossbow. ${where}`);
        if (has(/(short|long)bow/i)) assert.ok(has(/arrow/i), `arrows for a bow. ${where}`);
        if (has(/^sling/i)) assert.ok(has(/bullet/i), `bullets for a sling. ${where}`);
        for (const n of names.filter((n) => anyFocus.test(n))) assert.match(n, FOCUS[name] ?? /never/, `the focus suits the class. ${where}`);
        assert.ok(result.budget.spent <= result.budget.copper, `within budget. ${where}`);
      }
});

test("a Wizard who takes the gold still has the class spellbook", () => {
  for (const edition of EDITIONS)
    for (const seed of [1, 2, 3]) {
      const { sheet } = make(edition, "Wizard", 1, { gold: true, seed });
      assert.ok(sheet.equipment.some((e) => /spellbook/i.test(e.name)), `${edition} seed ${seed}: ${sheet.equipment.map((e) => e.name).join(", ")}`);
    }
});

// SRD 5.2.1 p. 96 / 2014 PHB p. 150: arrows (20) cost 1 gp and weigh 1 lb together.
test("twenty arrows are one 1 gp, 1 lb lot on the sheet, however the kit words it", () => {
  for (const edition of EDITIONS)
    for (const name of ["Rogue", "Ranger", "Fighter"])
      for (const seed of [1, 2, 3, 4]) {
        const { sheet } = make(edition, name, 1, { seed });
        for (const e of sheet.equipment.filter((x) => /^(arrows?|bolts?|crossbow bolts?)\b/i.test(x.name))) {
          const copper = (e.unitCopper ?? 0) * e.quantity, pounds = e.weight * e.quantity;
          const pieces = /\((\d+)\)/.exec(e.name) ? Number(/\((\d+)\)/.exec(e.name)![1]) * e.quantity : e.quantity;
          assert.equal(copper, pieces * 5, `${edition} ${name} seed ${seed}: ${e.quantity} × ${e.name} is ${copper} cp for ${pieces} pieces`);
          assert.ok(Math.abs(pounds - pieces / 20 * (/bolt/i.test(e.name) ? 1.5 : 1)) < 0.001, `${edition} ${name} seed ${seed}: ${e.quantity} × ${e.name} weighs ${pounds} lb`);
        }
      }
});

// 2014 PHB p. 107 and SRD 5.2.1 p. 78: six level 1 spells in the book at level 1, two more per
// Wizard level; prepared spells come from the book; cantrips are counted separately.
test("a Wizard's spellbook is kept apart from the prepared spells and the cantrips", () => {
  for (const edition of EDITIONS)
    for (const [level, inBook] of [[1, 6], [5, 14], [20, 44]] as const) {
      const { build, result, sheet, cls } = make(edition, "Wizard", level);
      const book = build.spellbook?.[cls.key] ?? [];
      assert.equal(book.length, inBook, `${edition} Wizard ${level}: spells in the book`);
      const need = result.spellNeeds.find((n) => n.classKey === cls.key)!;
      assert.equal(need.book, inBook, `${edition} Wizard ${level}: the book's size is reported`);
      const chosen = (build.spells[cls.key] ?? []).map((k) => data[edition].spells.get(k)!);
      const prepared = chosen.filter((s) => s.level > 0);
      assert.ok(prepared.every((s) => book.includes(s.key)), `${edition} Wizard ${level}: every prepared spell is in the book`);
      assert.ok(chosen.filter((s) => s.level === 0).every((s) => !book.includes(s.key)), "cantrips are not book entries");
      assert.deepEqual(result.todo, [], `${edition} Wizard ${level}`);
      // The class's own entries: a species or feat that grants the same spell keeps its own row.
      const own = (source: string) => source === BUILDER_SPELL_SOURCE || source.startsWith(`${BUILDER_SPELL_SOURCE} · Spellbook`);
      const fromBook = sheet.spells.filter((s) => s.level > 0 && own(s.source) && book.some((k) => data[edition].spells.get(k)!.name === s.name));
      assert.equal(fromBook.length, inBook, `${edition} Wizard ${level}: the sheet lists the whole book`);
      assert.equal(fromBook.filter((s) => s.prepared).length, prepared.length, `${edition} Wizard ${level}: only the prepared ones are marked prepared`);
    }
  // Level 1, INT 16 or 17: four prepared of six (2014: INT modifier + level; 2024: the class table).
  const one = make("2024", "Wizard", 1);
  assert.equal((one.build.spells[one.cls.key] ?? []).filter((k) => data["2024"].spells.get(k)!.level > 0).length, 4);
});

test("a Wizard with too few spells in the book, or a prepared spell outside it, is told so", () => {
  const { build, cls } = make("2024", "Wizard", 1);
  const book = build.spellbook![cls.key]!;
  const short = rebuilt("2024", { ...build, spellbook: { [cls.key]: book.slice(0, 5) } });
  assert.ok(short.todo.some((t) => /5 of 6 spells in the spellbook/.test(t)), short.todo.join(" | "));
  const outside = rebuilt("2024", { ...build, spellbook: { [cls.key]: [] } });
  assert.ok(outside.warnings.some((w) => /isn't in the spellbook/.test(w)), outside.warnings.join(" | "));
});

// Reminders carry ids: the step and the field that settle them (review: all three of the
// species, class and background reminders opened Options). The ids are asserted, not the text.
test("every reminder names its step and field; an empty build's go to Species, Class, Background and the name", () => {
  const empty = buildSheet({ ...blankBuild(), edition: "2024" }, buildDataFor({ ...blankBuild(), edition: "2024" }, data["2024"]));
  const where = (field: string) => empty.issues.find((i) => i.field === field)?.step;
  assert.equal(where("species"), "species");
  assert.equal(where("class"), "class");
  assert.equal(where("background"), "background");
  assert.equal(where("name"), "review");
  for (const edition of EDITIONS)
    for (const name of CLASSES)
      for (const level of [1, 5, 12, 20]) {
        // Strip a finished build back so every kind of reminder appears.
        const { build } = make(edition, name, level);
        const bare = rebuilt(edition, { ...build, name: "", improvements: [], spells: {}, spellbook: {}, choices: {}, classSkills: [], classes: build.classes.map((c) => ({ ...c, subclass: undefined })) });
        assert.deepEqual(bare.issues.map((i) => i.text), bare.todo, `${edition} ${name} ${level}: one issue per reminder, in order`);
        for (const i of bare.issues) {
          assert.ok(i.step && i.field, `${edition} ${name} ${level}: ${i.text}`);
          if (/improvement|Epic Boon/i.test(i.field)) assert.equal(i.step, "improvements");
          if (i.field.startsWith("spells:")) assert.equal(i.step, "spells");
          if (i.field.startsWith("subclass:") || i.field === "class-skills") assert.equal(i.step, "class");
        }
      }
});

// ── The save is protected ─────────────────────────────────────────────────────────────────
// Measured before the fix (2026-12-28): 44 of 240 sampled sheets had their features text cut at
// 12,000 characters mid-sentence, losing the source credits at its end; a 2014 Druid 20 runs to
// 25,483 characters.
test("a long character's features are shortened feature by feature, say so, and keep every name and the credits", () => {
  const credit = "Tome of Examples, Example Press, Open Game License v1.0a.";
  let shortened = 0;
  for (const edition of EDITIONS)
    for (const name of CLASSES)
      for (const level of [1, 10, 20]) {
        const { build, result, cls, d } = make(edition, name, level);
        const sheet = toPlaySheet(build, result, { cls, background: d.backgrounds.find((b) => b.key === build.background), credits: [credit] });
        const where = `${edition} ${name} ${level}`;
        assert.ok(sheet.features.length <= SHEET_TEXT_LIMIT, where);
        assert.ok(sheet.features.endsWith(`Sources: ${credit}`), `${where}: the credits close the text`);
        for (const part of result.sheet.featureParts) assert.ok(sheet.features.includes(part.head), `${where}: ${part.head}`);
        const full = [result.sheet.features, result.sheet.proficiencies, `Sources: ${credit}`].join("\n\n").length;
        if (full > 9000) {
          shortened++;
          assert.match(sheet.features, /shortened to fit the sheet/, where);
          assert.ok(!/[a-z,]\s*$/.test(sheet.features.split("\n\nFeature text above")[0]!), `${where}: no feature ends mid-sentence`);
        } else assert.ok(!/shortened to fit/.test(sheet.features), `${where}: short enough to be whole`);
        assert.deepEqual(plain(readBuild(sheet.source)), plain(build), `${where}: the build reads back whole`);
      }
  assert.ok(shortened > 5, "the sample includes long characters");
});

/** As JSON carries it (a build's unset optional fields are simply absent). */
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

/** A sheet the player has lived with: damage, an item bought in play, coins, an own attack, own notes. */
function played(sheet: ReturnType<typeof toPlaySheet>) {
  return sheetSchema.parse({
    ...sheet,
    hp: sheet.maxHp - 5,
    coins: { ...sheet.coins, gp: 77, sp: 3 },
    equipment: [...sheet.equipment, { name: "Rope of the Regression Test", quantity: 1, notes: "found in play", weight: 2, equipped: false }],
    attacks: [...sheet.attacks, { name: "Lucky Sling", bonus: 9, damage: "1d4 + 9 bludgeoning", notes: "own row" }],
    notes: "Private: owes the ferryman a favour.",
    features: `${sheet.features}\n\nMy own note: fights better near water.`,
    resources: sheet.resources.map((r, i) => (i === 0 ? { ...r, current: Math.max(0, r.max - 1) } : r)),
  });
}

test("levelling up keeps what the player owns and updates what the builder wrote (2014 Monk 4 to 5)", () => {
  const four = make("2014", "Monk", 4, { speciesName: "Human" });
  const before = played(four.sheet);
  const build: CharacterBuild = { ...four.build, classes: four.build.classes.map((c) => ({ ...c, levels: 5 })) };
  const after = rebuilt("2014", build);
  const merged = applyBuild(before, build, after, { cls: four.cls }, { result: four.result });
  assert.equal(merged.level, 5);
  assert.equal(merged.speed, "40 ft");
  assert.equal(merged.maxHp - merged.hp, 5, "damage taken is kept");
  assert.deepEqual(merged.coins, before.coins);
  assert.ok(merged.equipment.some((e) => e.name === "Rope of the Regression Test"));
  assert.deepEqual(merged.attacks.find((a) => a.name === "Lucky Sling"), before.attacks.find((a) => a.name === "Lucky Sling"));
  assert.ok(merged.attacks.find((a) => a.name === "Unarmed Strike")!.damage.startsWith("1d6"), "the builder's own row follows the build");
  assert.equal(merged.notes, before.notes);
  assert.ok(merged.features.endsWith("My own note: fights better near water."));
  assert.equal(merged.features.split("My own note").length, 2, "the player's text is kept once");
  assert.equal(merged.features.split("Unarmored Defense (Monk 1).").length, 2, "the builder's text is written once");
  assert.equal(merged.resources[0]?.current, Math.min(before.resources[0]!.current, merged.resources[0]!.max), "uses already spent stay spent");
  assert.deepEqual(plain(readBuild(merged.source)), plain(build));
});

test("an Armor Class or attack row changed on the sheet is kept and reported; untouched ones follow the build", () => {
  const four = make("2014", "Monk", 4, { speciesName: "Human" });
  const build: CharacterBuild = { ...four.build, classes: four.build.classes.map((c) => ({ ...c, levels: 5 })) };
  const after = rebuilt("2014", build);
  const own = sheetSchema.parse({ ...four.sheet, ac: four.sheet.ac + 3, attacks: four.sheet.attacks.map((a) => (a.name === "Unarmed Strike" ? { ...a, bonus: a.bonus + 1 } : a)) });
  const merged = applyBuild(own, build, after, { cls: four.cls }, { result: four.result });
  assert.equal(merged.ac, four.sheet.ac + 3);
  assert.equal(merged.attacks.find((a) => a.name === "Unarmed Strike")!.bonus, four.sheet.attacks.find((a) => a.name === "Unarmed Strike")!.bonus + 1);
  const { kept } = mergeCombat(own, after, four.result);
  assert.ok(kept.some((k) => /^Armor Class stays/.test(k)), kept.join(" | "));
  assert.ok(kept.some((k) => /^Unarmed Strike keeps the sheet's own numbers/.test(k)), kept.join(" | "));
  // The same sheet without the player's changes: nothing to report, and the build's values apply.
  assert.deepEqual(mergeCombat(four.sheet, after, four.result).kept, []);
  assert.equal(applyBuild(four.sheet, build, after, { cls: four.cls }, { result: four.result }).ac, Number(after.sheet.armorClass));
});

test("a level 20 Druid with long notes of the player's own levels up without losing a character of them", () => {
  const nineteen = make("2014", "Druid", 19);
  const mine = `\n\n${"My circle keeps a ledger of every grove we have walked. ".repeat(40).trim()}`;
  const before = sheetSchema.parse({ ...nineteen.sheet, features: nineteen.sheet.features + mine });
  const build: CharacterBuild = { ...nineteen.build, classes: nineteen.build.classes.map((c) => ({ ...c, levels: 20 })) };
  const after = rebuilt("2014", build);
  const merged = applyBuild(before, build, after, { cls: nineteen.cls }, { result: nineteen.result });
  assert.ok(merged.features.endsWith(mine), "the player's text closes the features, whole");
  assert.ok(merged.features.length <= SHEET_TEXT_LIMIT);
  assert.ok(merged.features.includes("Archdruid (Druid 20)."));
});

test("a sheet whose features an older version cut at the limit merges without doubling the text", () => {
  const nineteen = make("2014", "Druid", 19);
  const legacy = [nineteen.result.sheet.features, nineteen.result.sheet.proficiencies].filter(Boolean).join("\n\n");
  assert.ok(legacy.length > SHEET_TEXT_LIMIT, "long enough to have been cut");
  const old = sheetSchema.parse({ ...nineteen.sheet, features: legacy.slice(0, SHEET_TEXT_LIMIT) });
  const build: CharacterBuild = { ...nineteen.build, classes: nineteen.build.classes.map((c) => ({ ...c, levels: 20 })) };
  const merged = applyBuild(old, build, rebuilt("2014", build), { cls: nineteen.cls }, { result: nineteen.result });
  assert.equal(merged.features.split("Druidic (Druid 1).").length, 2, "once, not twice");
  assert.ok(merged.features.length <= SHEET_TEXT_LIMIT);
});

test("notes of the player's own that cannot fit are refused with the reason, never cut", () => {
  const one = make("2024", "Fighter", 1);
  // A features box the player filled to the brim with text of their own.
  const before = sheetSchema.parse({ ...one.sheet, features: "My own chronicle. ".repeat(700).slice(0, 11990) });
  const build: CharacterBuild = { ...one.build, classes: one.build.classes.map((c) => ({ ...c, levels: 2 })) };
  assert.throws(() => applyBuild(before, build, rebuilt("2024", build), { cls: one.cls }, { result: one.result }), /Your own notes under Features are too long/);
  // With room to spare the builder's text shrinks instead, and the player's stays whole.
  const mine = "My own chronicle. ".repeat(Math.floor((11900 - one.sheet.features.length) / 18)).trimEnd();
  const roomy = sheetSchema.parse({ ...one.sheet, features: `${one.sheet.features}\n\n${mine}` });
  const merged = applyBuild(roomy, build, rebuilt("2024", build), { cls: one.cls }, { result: one.result });
  assert.ok(merged.features.endsWith(mine));
  assert.match(merged.features, /shortened to fit the sheet/);
  assert.ok(merged.features.includes("Action Surge (Fighter 2)."), "the new feature is still named");
});

// 2014 PHB p. 164 and the 2024 multiclass rules: each class's spells use that class's ability.
test("a multiclass caster shows every class's own ability, save DC and attack bonus", () => {
  const wizard = make("2024", "Wizard", 1);
  const cleric = classOf("2024", "Cleric");
  const result = rebuilt("2024", { ...wizard.build, classes: [...wizard.build.classes, { key: cleric.key, levels: 2 }] });
  assert.deepEqual(result.casting.map((c) => [c.className, c.ability]), [["Wizard", "int"], ["Cleric", "wis"]]);
  for (const c of result.casting) {
    const score = Number(result.sheet.abilities[c.ability].score);
    assert.equal(c.dc, 8 + prof(3) + mod(score), c.className);
    assert.equal(c.attack, prof(3) + mod(score), c.className);
  }
  assert.match(result.sheet.features, /Spellcasting \(Cleric\): Wisdom, spell save DC \d+, spell attack [+-]\d+\./);
  assert.match(result.sheet.features, /Spellcasting \(Wizard\): Intelligence, spell save DC/);
  assert.ok(!/Spellcasting \(Wizard\)/.test(wizard.result.sheet.features), "a single class has the sheet's own spell numbers");
});

test("one question decides whether the gold covers a purchase, to the copper", () => {
  const budget = { copper: 1000, spent: 990 };
  assert.equal(affordable(budget, 10), true, "exactly what is left");
  assert.equal(affordable(budget, 11), false);
  assert.equal(affordable(budget, 5, 2), true);
  assert.equal(affordable(budget, 5, 3), false);
  assert.equal(affordable({ copper: 0, spent: 0 }, 1), false, "a kit leaves nothing to spend");
});

// ── Honest validation ─────────────────────────────────────────────────────────────────────
test("the status is Draft, then Rules conflict, then Manual review, and Rules checked only with none of them", () => {
  const { build, result } = make("2024", "Fighter", 5);
  assert.equal(buildStatus(result).status, "checked", "a finished SRD character with the standard array");
  const unnamed = rebuilt("2024", { ...build, name: "" });
  assert.equal(buildStatus(unnamed).status, "draft");
  // A broken rule: a point-buy score of 16.
  const broken = rebuilt("2024", { ...build, scores: { method: "point-buy", base: { ...build.scores.base, str: 16 } } });
  const b = buildStatus(broken);
  assert.equal(b.status, "conflict");
  assert.ok(b.conflicts.every((f) => f.rule && f.step && f.field), "each conflict names its rule and where to fix it");
  // A draft with a conflict is still a draft: the missing choice comes first.
  assert.equal(buildStatus(rebuilt("2024", { ...build, name: "", scores: { method: "point-buy", base: { ...build.scores.base, str: 16 } } })).status, "draft");
  // Rolled scores can't be confirmed: Manual review, never Rules checked.
  const rolled = rebuilt("2024", { ...build, scores: { ...build.scores, method: "rolled" } });
  assert.equal(buildStatus(rolled).status, "manual");
  assert.deepEqual(rolled.warnings, result.warnings, "a manual-review note is not a warning");
});

test("a DM exception is recorded against its finding, which stays listed; it never checks an unchecked rule", () => {
  const { build } = make("2024", "Fighter", 5);
  const broken = rebuilt("2024", { ...build, scores: { method: "point-buy", base: { ...build.scores.base, str: 16 } } });
  const finding = buildStatus(broken).conflicts[0]!;
  const exception = { finding: finding.text, reason: "Rolled high at session zero; the table agreed.", by: "DM", at: "2026-12-28" };
  const waived = buildStatus(broken, buildStatus(broken).conflicts.map((f) => ({ ...exception, finding: f.text })));
  assert.equal(waived.status, "exception");
  assert.ok(waived.waived.some((f) => f.text === finding.text), "the original finding is kept");
  assert.equal(broken.findings.some((f) => f.text === finding.text), true);
  // An exception for one finding doesn't cover another.
  assert.equal(buildStatus(broken, [{ ...exception, finding: "something else" }]).status, "conflict");
  // With something unchecked as well, the exception can't lift it to checked or exception.
  const both = rebuilt("2024", { ...build, scores: { method: "rolled", base: { ...build.scores.base, str: 19 } } });
  const all = buildStatus(both).conflicts.map((f) => ({ ...exception, finding: f.text }));
  assert.equal(buildStatus(both, all).status, "manual");
  // When the build changes so the finding reads differently, the old exception no longer applies.
  const worse = rebuilt("2024", { ...build, scores: { method: "point-buy", base: { ...build.scores.base, str: 17 } } });
  assert.equal(buildStatus(worse, [exception]).status === "exception" && worse.findings.every((f) => f.text !== finding.text), false);
});

// 2014 PHB p. 163 (the review's X04): Wizard 1 with INT 10 and STR 14 adds Fighter. Fighter's
// Strength qualifies; leaving Wizard needs Intelligence 13.
test("multiclass prerequisites apply to the class left as well as the class entered, in both editions", () => {
  for (const edition of EDITIONS) {
    const wizard = make(edition, "Wizard", 1, { speciesName: "Human" });
    const fighter = classOf(edition, "Fighter");
    const low: CharacterBuild = { ...wizard.build, bonuses: {}, scores: { method: "manual", base: { str: 14, dex: 10, con: 12, int: 10, wis: 10, cha: 10 } }, classes: [...wizard.build.classes, { key: fighter.key, levels: 1 }] };
    const r = rebuilt(edition, low);
    const finalInt = Number(r.sheet.abilities.int.score);
    if (finalInt < 13) {
      const found = r.findings.find((f) => f.kind === "conflict" && /Multiclassing into or out of Wizard needs Intelligence 13/.test(f.text));
      assert.ok(found, `${edition}: ${r.findings.map((f) => f.text).join(" | ")}`);
      assert.ok(!r.findings.some((f) => /out of Fighter/.test(f.text)), `${edition}: Fighter's own requirement is met by Strength 14`);
    }
    // With Intelligence 13 it is allowed.
    const ok = rebuilt(edition, { ...low, scores: { method: "manual", base: { ...low.scores.base, int: 13 } } });
    assert.ok(!ok.findings.some((f) => f.kind === "conflict" && /Multiclassing/.test(f.text)), edition);
  }
});

test("every finding carries a rule sentence, a step and a field; advice never blocks", () => {
  const seen = new Set<string>();
  for (const edition of EDITIONS)
    for (const name of CLASSES) {
      const { build } = make(edition, name, 8, { gold: true });
      // Provoke a spread of findings on a finished build.
      const odd = rebuilt(edition, {
        ...build,
        classSkills: ["Arcana", "Arcana", "Not A Skill"],
        purchases: [...(build.purchases ?? []), { name: "Plate Armor", quantity: 1 }, { name: "Plate", quantity: 1 }],
        spells: Object.fromEntries(Object.entries(build.spells).map(([k, v]) => [k, [...v, ...[...data[edition].spells.values()].filter((s) => s.level === 9).slice(0, 1).map((s) => s.key)]])),
      });
      for (const f of odd.findings) {
        assert.ok(f.rule.length > 10 && f.step && f.field, `${edition} ${name}: ${f.text}`);
        seen.add(f.kind);
      }
      const advisory = odd.findings.filter((f) => f.kind === "advisory");
      const { conflicts } = buildStatus(odd);
      for (const a of advisory) assert.ok(!conflicts.includes(a));
    }
  assert.deepEqual([...seen].sort(), ["advisory", "conflict"], "this spread raises conflicts and advice");
});

test("numbers explain themselves: AC, hit points, speed and spell DC, part by part", () => {
  const monk = make("2014", "Monk", 5, { speciesName: "Human" });
  assert.match(monk.result.explain.ac, /^10 \+ \d+ \(Dexterity\) \+ \d+ \(Wisdom, Unarmored Defense\)$/);
  assert.match(monk.result.explain.speed, /^30 ft \(Human\) \+10 ft \(Unarmored Movement\)$/);
  assert.match(monk.result.explain.hp, /^8 \(the whole d8 at level 1\) 20 \(the average of each Hit Die for 4 more levels\)/);
  const cleric = make("2014", "Cleric", 1);
  const wis = Number(cleric.result.sheet.abilities.wis.score);
  assert.deepEqual(cleric.result.explain.spells, [`Cleric: spell save DC ${8 + 2 + mod(wis)} = 8 + 2 proficiency ${mod(wis) >= 0 ? "+" : ""}${mod(wis)} Wisdom; spell attack +${2 + mod(wis)}.`]);
  // The parts of AC add up to the AC, for every class.
  for (const edition of EDITIONS)
    for (const name of CLASSES) {
      const { result } = make(edition, name, 3);
      const sum = [...result.explain.ac.matchAll(/(^|[+−] )(\d+)/g)].reduce((n, m) => n + (m[1]!.startsWith("−") ? -1 : 1) * Number(m[2]), 0);
      assert.equal(sum, Number(result.sheet.armorClass), `${edition} ${name}: ${result.explain.ac}`);
    }
});

test("a sheet carrying the builder's own build is told apart from another build (a refused save keeps the player's step)", () => {
  const { build: made, cls, d } = make("2024", "Wizard", 3, { seed: 41 });
  const build = { ...made, name: "Save Example II" };
  const result = buildSheet(build, buildDataFor(build, d));
  const sheet = toPlaySheet(build, result, { cls });
  // The saved sheet's build is this build, with or without a DM's approval stamp.
  assert.equal(isSameBuild(readBuild(sheet.source), build), true);
  const stamped = toPlaySheet({ ...build, approval: { by: "DM Example", at: "2026-12-28" } }, result, { cls });
  assert.equal(isSameBuild(readBuild(stamped.source), build), true);
  // Another name, another level, or no build at all is a different character.
  assert.equal(isSameBuild(readBuild(sheet.source), { ...build, name: "Someone Else" }), false);
  assert.equal(isSameBuild(readBuild(sheet.source), { ...build, classes: [{ ...build.classes[0], levels: 4 }] }), false);
  assert.equal(isSameBuild(null, build), false);
  // The story is the sheet's own Personality & background text, not part of its build. The
  // builder puts that text beside the sheet's build when it edits one, and the personal details
  // typed on Review change it: neither makes the build another character's.
  const told = { ...build, story: "Trait: Counts everything.\nHook: A letter arrived." };
  const kept = toPlaySheet(told, result, { cls });
  assert.equal(kept.description, told.story);
  assert.ok(!kept.source.includes("Counts everything"), "the story is in the sheet's text, not in its build");
  assert.equal(readBuild(kept.source)?.story, undefined);
  const opened = { ...readBuild(kept.source)!, story: kept.description };
  assert.equal(isSameBuild(opened, told), true);
  assert.equal(isSameBuild(opened, { ...told, story: `Player: Sam\n${told.story}` }), true);
  assert.equal(isSameBuild(opened, build), true);
  assert.equal(isSameBuild(opened, { ...told, name: "Someone Else" }), false);
});

test("a build too large for the sheet is refused, never cut; the story does not count against it", () => {
  const { build: made, cls, d } = make("2024", "Wizard", 3, { seed: 41 });
  const result = buildSheet(made, buildDataFor(made, d));
  // A story as long as the sheet's box holds is the sheet's text: the build beside it still fits.
  const long = toPlaySheet({ ...made, story: "x".repeat(SHEET_TEXT_LIMIT) }, result, { cls });
  assert.equal(long.description.length, SHEET_TEXT_LIMIT);
  assert.ok(long.source.length < SHEET_TEXT_LIMIT / 2 && readBuild(long.source));
  // Choices that would not read back are refused with the reason.
  const huge = { ...made, choices: { ...made.choices, filler: Array.from({ length: 1300 }, (_, i) => `choice-${i}`) } };
  assert.throws(() => toPlaySheet(huge, result, { cls }), /This build is too large to keep in the sheet \([\d,]+ of 12,000 characters\)\. Remove some choices, then save again\./);
});

test("spell slots: one spellcasting class uses its own table; two share the multiclass table, half casters rounded by edition", () => {
  const slotsOf = (edition: Edition, parts: [string, number][]) => spellSlots(parts.map(([name, levels]) => ({ cls: classOf(edition, name), levels }))).slots.map((x) => x.max).join("/");
  // 2014 PHB p. 164: "If you multiclass but have the Spellcasting feature from only one class, you follow the rules as described in that class."
  assert.equal(slotsOf("2014", [["Paladin", 5], ["Fighter", 1]]), "4/2");
  assert.equal(slotsOf("2014", [["Fighter", 1], ["Paladin", 5]]), "4/2");
  assert.equal(slotsOf("2014", [["Ranger", 9], ["Rogue", 3]]), "4/3/2");
  assert.equal(slotsOf("2014", [["Wizard", 3], ["Barbarian", 2]]), "4/2");
  // A 2014 Paladin 1 has no Spellcasting yet: the Wizard is the only caster.
  assert.equal(slotsOf("2014", [["Wizard", 3], ["Paladin", 1]]), "4/2");
  // Two casters: Paladin 3 (half of 3, down to 1) + Wizard 1 = 2 in the 2014 rules; half of 3 up to 2, + 1 = 3 in the 2024 rules.
  assert.equal(slotsOf("2014", [["Paladin", 3], ["Wizard", 1]]), "3");
  assert.equal(slotsOf("2024", [["Paladin", 3], ["Wizard", 1]]), "4/2");
  // Alone, each edition's Paladin follows its own table.
  assert.equal(slotsOf("2014", [["Paladin", 1]]), "");
  assert.equal(slotsOf("2024", [["Paladin", 1]]), "2");
  assert.equal(slotsOf("2024", [["Paladin", 5], ["Fighter", 1]]), "4/2");
  // A Warlock's Pact Magic is not Spellcasting: it never joins the shared table.
  assert.equal(slotsOf("2014", [["Warlock", 5], ["Paladin", 4]]), "3");
});

test("a 2014 dwarf, elf, gnome or halfling must be one of its subraces; the reminder points at the lineage", () => {
  const d = data["2014"];
  for (const name of ["Dwarf", "Elf", "Gnome", "Halfling"]) {
    const species = d.species.find((s) => s.name === name && !s.parent)!;
    const made = quickCharacter(d, { edition: "2014", level: 1, classKey: classOf("2014", "Fighter").key, speciesKey: species.key }, seeded(3));
    assert.ok(made.build.lineage, `${name}: the generator chooses one`);
    assert.deepEqual(made.result.todo, []);
    const without = rebuilt("2014", { ...made.build, lineage: undefined });
    const issue = without.issues.find((i) => i.field === "lineage");
    assert.deepEqual([issue?.text, issue?.step], [`Choose a lineage or subrace (${name}).`, "species"]);
    assert.equal(buildStatus(without).status, "draft");
  }
  // A species its book does not divide needs none.
  const human = make("2014", "Fighter", 1);
  assert.equal(human.build.lineage, undefined);
  assert.deepEqual(human.result.issues.filter((i) => i.field === "lineage"), []);
});

test("a level never adds less than 1 hit point; the floor is shown apart", () => {
  // A d6 class with Constitution 6 (−2) that rolled 1 at every level after the first: 6 − 2, then 1 a level.
  const c = make("2014", "Sorcerer", 5);
  const base = { ...c.build.scores.base, con: c.build.scores.base.con - (c.result.scores.con - 6) };
  const build: CharacterBuild = { ...c.build, scores: { method: "manual", base }, hp: { method: "rolled", rolls: [1, 1, 1, 1] } };
  const r = rebuilt("2014", build);
  assert.equal(r.scores.con, 6);
  const draconic = /Draconic/.test(r.sheet.classLevel) ? 5 : 0;
  assert.equal(Number(r.sheet.hitPoints), 4 + 4 * 1 + draconic);
  assert.match(r.explain.hp, /\+8 \(a level adds at least 1 hit point\)/);
  // With an ordinary Constitution nothing is added.
  assert.doesNotMatch(c.result.explain.hp, /at least 1 hit point/);
});

test("Channel Divinity and Extra Attack from two classes do not add up", () => {
  const cleric = classOf("2014", "Cleric"), paladin = classOf("2014", "Paladin");
  const c = make("2014", "Cleric", 6);
  const both = rebuilt("2014", { ...c.build, classes: [...c.build.classes, { key: paladin.key, levels: 5 }] });
  assert.deepEqual(both.resources.filter((x) => x.name === "Channel Divinity").map((x) => x.max), [2], "the Cleric's two uses; the Paladin's adds none");
  void cleric;
  const fighter = make("2014", "Fighter", 11);
  const multi = rebuilt("2014", { ...fighter.build, classes: [...fighter.build.classes, { key: paladin.key, levels: 5 }] });
  assert.deepEqual(multi.sheet.featureParts.map((p) => p.head).filter((h) => h.startsWith("Attack action")), ["Attack action: 3 attacks."]);
});

test("initiative is a Dexterity check: a 2014 Bard's Jack of All Trades and a Champion's Remarkable Athlete add to it; the 2024 Bard's does not", () => {
  // SRD 5.1: "every participant makes a Dexterity check to determine their place in the
  // initiative order"; Jack of All Trades adds half the proficiency bonus, rounded down, to any
  // ability check without it (Bard 2); Remarkable Athlete half, rounded up, to Strength, Dexterity
  // and Constitution checks (Champion 7). SRD 5.2.1's Jack of All Trades is for checks that use
  // a skill, so initiative gains nothing from it.
  const dex = (r: ReturnType<typeof rebuilt>) => Math.floor((r.scores.dex - 10) / 2);
  const init = (r: ReturnType<typeof rebuilt>) => Number(r.sheet.initiative);
  const bard1 = make("2014", "Bard", 1).result, bard2 = make("2014", "Bard", 2).result, bard9 = make("2014", "Bard", 9).result;
  assert.equal(init(bard1) - dex(bard1), 0, "Bard 1 has no Jack of All Trades yet");
  assert.equal(init(bard2) - dex(bard2), 1, "Bard 2: half of +2");
  assert.equal(init(bard9) - dex(bard9), 2, "Bard 9: half of +4");
  assert.match(bard9.explain.initiative, /\+2 \(Jack of All Trades\)/);
  const champion6 = make("2014", "Fighter", 6).result, champion7 = make("2014", "Fighter", 7).result, champion13 = make("2014", "Fighter", 13).result;
  assert.equal(init(champion6) - dex(champion6), 0, "Champion 6 has no Remarkable Athlete yet");
  assert.equal(init(champion7) - dex(champion7), 2, "Champion 7: half of +3, rounded up");
  assert.equal(init(champion13) - dex(champion13), 3, "Champion 13: half of +5, rounded up");
  assert.match(champion7.explain.initiative, /\+2 \(Remarkable Athlete\)/);
  // 2024: Jack of All Trades is for checks that use a skill (an Alert feat may still add to initiative).
  assert.doesNotMatch(make("2024", "Bard", 9).result.explain.initiative, /Jack of All Trades/);
});

test("a Half-Elf's chosen increases go to abilities other than Charisma", () => {
  const d = data["2014"];
  const halfElf = d.species.find((s) => s.name === "Half-Elf" && !s.parent)!;
  const made = quickCharacter(d, { edition: "2014", level: 1, classKey: classOf("2014", "Bard").key, speciesKey: halfElf.key }, seeded(2));
  assert.deepEqual(made.result.findings.filter((f) => f.kind === "conflict"), []);
  assert.ok(!made.build.bonuses.cha, "the generator leaves Charisma alone");
  const wrong = rebuilt("2014", { ...made.build, bonuses: { cha: 1, str: 1 } });
  assert.deepEqual(wrong.findings.filter((f) => f.kind === "conflict").map((f) => f.text), ["Charisma already rises with Half-Elf; choose another ability."]);
});

test("the subclass arrives at the class's own level: 2014 Cleric, Sorcerer and Warlock 1, Druid and Wizard 2, the rest 3; 2024 always 3", () => {
  // 2014 PHB class tables; SRD 5.2.1 class tables.
  const at2014: Record<string, number> = { Barbarian: 3, Bard: 3, Cleric: 1, Druid: 2, Fighter: 3, Monk: 3, Paladin: 3, Ranger: 3, Rogue: 3, Sorcerer: 1, Warlock: 1, Wizard: 2 };
  for (const [name, level] of Object.entries(at2014)) {
    assert.equal(classOf("2014", name).subclassLevel, level, `2014 ${name}`);
    assert.equal(classOf("2024", name).subclassLevel, 3, `2024 ${name}`);
    // One level earlier no subclass is asked for; at that level it is.
    const cls = classOf("2014", name);
    const asked = (levels: number) => rebuilt("2014", { ...make("2014", name, levels).build, classes: [{ key: cls.key, levels }] }).issues.some((i) => i.field === `subclass:${cls.key}`);
    if (level > 1) assert.equal(asked(level - 1), false, `2014 ${name} ${level - 1}`);
    assert.equal(asked(level), true, `2014 ${name} ${level}`);
  }
});
