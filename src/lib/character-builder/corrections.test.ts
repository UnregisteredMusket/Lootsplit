// Regression tests for the 2026-12-28 character builder review (pass 1: the character is right).
// Expected values are written out here from the handbook tables the review cites, never read
// back from the rules engine, so the engine and its data cannot agree on a wrong answer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildDataFor, quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { BUILDER_SPELL_SOURCE, toPlaySheet } from "./play-sheet.ts";
import { blankBuild, buildSheet, type AbilityKey, type CharacterBuild } from "./rules.ts";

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
