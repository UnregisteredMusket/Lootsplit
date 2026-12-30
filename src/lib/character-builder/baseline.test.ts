// The 480-cell baseline (two editions × twelve core classes × levels 1–20) for seeded Quick
// characters, checked against tables written out here from the handbooks (2014 PHB class
// tables; SRD 5.2.1 pp. 28–80), not against the rules engine's own data. It covers what a class
// table fixes for every character of that class and level: proficiency bonus, Hit Dice,
// improvements earned, hit points, cantrips, spells known or prepared, the spellbook, spell
// slots, Pact Magic, the casting ability, the Martial Arts die and the class's speed bonus, and
// that the builder itself finds nothing left to choose, no rule broken and nothing it could not
// check. Feat and equipment choices are outside this baseline; the subclass counts only where it
// changes one of those numbers (Draconic hit points, Land's cantrip, Lore's two spells).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { toPlaySheet } from "./play-sheet.ts";
import { buildStatus } from "./rules.ts";

type Edition = "2024" | "2014";
const load = (edition: Edition) => {
  const rows = (k: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-${edition}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
  return builderDataFrom({ classes: rows("classes"), species: rows("species"), backgrounds: rows("backgrounds"), feats: rows("feats"), spells: rows("spells"), items: rows("items") });
};
const data = { "2024": load("2024"), "2014": load("2014") };

const HIT_DIE: Record<string, number> = { Barbarian: 12, Bard: 8, Cleric: 8, Druid: 8, Fighter: 10, Monk: 8, Paladin: 10, Ranger: 10, Rogue: 8, Sorcerer: 6, Warlock: 8, Wizard: 6 };
const CASTS_WITH: Record<string, string> = { Bard: "cha", Cleric: "wis", Druid: "wis", Paladin: "cha", Ranger: "wis", Sorcerer: "cha", Warlock: "cha", Wizard: "int" };
const FULL = ["Bard", "Cleric", "Druid", "Sorcerer", "Wizard"], HALF = ["Paladin", "Ranger"];
const FULL_SLOTS: number[][] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
// Paladin and Ranger. 2014 has no slots at level 1; 2024 has two.
const HALF_SLOTS: number[][] = [
  [], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2],
  [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2],
];
const pact = (level: number) => ({ slots: level >= 17 ? 4 : level >= 11 ? 3 : level >= 2 ? 2 : 1, level: Math.min(5, Math.ceil(level / 2)) });
const improvements = (name: string, level: number) => (name === "Fighter" ? [4, 6, 8, 12, 14, 16, 19] : name === "Rogue" ? [4, 8, 10, 12, 16, 19] : [4, 8, 12, 16, 19]).filter((l) => l <= level).length;
const martialArts = (edition: Edition, level: number) => (edition === "2024" ? ["1d6", "1d8", "1d10", "1d12"] : ["1d4", "1d6", "1d8", "1d10"])[level >= 17 ? 3 : level >= 11 ? 2 : level >= 5 ? 1 : 0]!;

// Cantrips and spells from the class tables, typed from the books and not read from the bundled
// data (2014 PHB class tables; SRD 5.2.1 pp. 31–77). A class that prepares from a formula in the
// 2014 rules (ability modifier + level, or + half the level for a Paladin) has no column here.
const steps = (table: [number, number][], level: number) => table.reduce((n, [from, value]) => (level >= from ? value : n), 0);
const CANTRIPS: Record<string, [number, number][]> = {
  Bard: [[1, 2], [4, 3], [10, 4]], Cleric: [[1, 3], [4, 4], [10, 5]], Druid: [[1, 2], [4, 3], [10, 4]],
  Sorcerer: [[1, 4], [4, 5], [10, 6]], Warlock: [[1, 2], [4, 3], [10, 4]], Wizard: [[1, 3], [4, 4], [10, 5]],
};
const KNOWN_2014: Record<string, number[]> = {
  Bard: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
  Ranger: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
  Sorcerer: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
  Warlock: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
};
const FULL_PREPARED_2024 = [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22];
const HALF_PREPARED_2024 = [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15];
const PREPARED_2024: Record<string, number[]> = {
  Bard: FULL_PREPARED_2024, Cleric: FULL_PREPARED_2024, Druid: FULL_PREPARED_2024, Paladin: HALF_PREPARED_2024, Ranger: HALF_PREPARED_2024,
  Sorcerer: [2, 4, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  Warlock: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
  Wizard: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25],
};
const mod = (score: number) => Math.floor((score - 10) / 2);

test("baseline: 480 class-level cells, seeded Quick characters against the class tables", () => {
  let cells = 0;
  const wrong: string[] = [];
  const check = (where: string, what: string, actual: unknown, expected: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) wrong.push(`${where}: ${what} is ${JSON.stringify(actual)}, the table says ${JSON.stringify(expected)}`);
  };
  for (const edition of ["2014", "2024"] as const)
    for (const name of Object.keys(HIT_DIE))
      for (let level = 1; level <= 20; level++) {
        cells++;
        const d = data[edition];
        const cls = [...d.classes.values()].find((c) => c.name === name && !c.book)!;
        const human = d.species.find((s) => s.name === "Human" && !s.parent)!;
        const { build, result } = quickCharacter(d, { edition, level, classKey: cls.key, speciesKey: human.key }, seeded(level * 97 + name.length * 13 + (edition === "2014" ? 1 : 2)));
        const sheet = toPlaySheet(build, result, { cls, background: d.backgrounds.find((b) => b.key === build.background) });
        const where = `${edition} ${name} ${level}`;
        check(where, "unfinished choices", result.todo, []);
        check(where, "rules conflicts", result.findings.filter((f) => f.kind === "conflict").map((f) => f.text), []);
        check(where, "status", buildStatus(result, build.exceptions).status, "checked");
        // Hit points: the whole die at level 1, the average of each die after, Constitution every
        // level. A Draconic sorcerer adds one a level (2014 from level 1; 2024 from level 3).
        const subclass = d.subclasses.get(build.classes[0]!.subclass ?? "")?.name ?? "";
        const draconic = /Draconic/.test(subclass) && (edition === "2014" || level >= 3) ? level : 0;
        check(where, "hit points", sheet.maxHp, HIT_DIE[name]! + (level - 1) * (HIT_DIE[name]! / 2 + 1) + mod(sheet.scores.con) * level + draconic);
        // Cantrips and spells: the class table, and what a choice or subclass adds to it.
        const need = result.spellNeeds.find((n) => n.classKey === cls.key);
        const order = (build.choices?.["Cleric:order"] ?? build.choices?.["Druid:order"] ?? [])[0];
        const landCantrip = edition === "2014" && subclass === "Circle of the Land" ? 1 : 0;
        if (CANTRIPS[name]) check(where, "cantrips", need?.cantrips, steps(CANTRIPS[name]!, level) + (order === "Thaumaturge" || order === "Magician" ? 1 : 0) + landCantrip);
        const lore = subclass === "College of Lore" && level >= 6 ? 2 : 0;
        const casting = CASTS_WITH[name] as keyof typeof sheet.scores | undefined;
        const formula = name === "Paladin" ? Math.floor(level / 2) : level;
        const expected =
          edition === "2024"
            ? PREPARED_2024[name]?.[level - 1]
            : (KNOWN_2014[name]?.[level - 1] ?? (casting && ["Cleric", "Druid", "Wizard", "Paladin"].includes(name) && (name !== "Paladin" || level >= 2) ? Math.max(1, mod(sheet.scores[casting]) + formula) : undefined));
        if (expected) check(where, "spells known or prepared", need?.prepared, expected + lore);
        else check(where, "spells known or prepared", need?.prepared ?? 0, 0);
        if (name === "Wizard") check(where, "spells in the spellbook", need?.book, 6 + 2 * (level - 1));
        check(where, "proficiency bonus", sheet.proficiency, 2 + Math.floor((level - 1) / 4));
        check(where, "Hit Dice", sheet.hitDice, `${level}d${HIT_DIE[name]}`);
        check(where, "improvements and boons chosen", build.improvements.length, improvements(name, level));
        const slots = [...sheet.slots].sort((a, b) => a.level - b.level).map((s) => s.max);
        if (FULL.includes(name)) check(where, "spell slots", slots, FULL_SLOTS[level - 1]);
        else if (HALF.includes(name)) check(where, "spell slots", slots, edition === "2024" && level === 1 ? [2] : HALF_SLOTS[level - 1]);
        else if (name === "Warlock") {
          check(where, "Pact Magic slots", result.pact?.count, pact(level).slots);
          check(where, "Pact Magic slot level", result.pact?.level, pact(level).level);
        } else check(where, "spell slots", slots, []);
        if (CASTS_WITH[name]) check(where, "spellcasting ability", sheet.spellAbility, CASTS_WITH[name]);
        if (name === "Monk") {
          check(where, "Martial Arts die", result.attacks.find((a) => /unarmed/i.test(a.name))?.damage.slice(0, martialArts(edition, level).length), martialArts(edition, level));
          // The generated Monk carries no armor or shield: Unarmored Movement applies.
          check(where, "speed", sheet.speed, `${30 + (level >= 18 ? 30 : level >= 14 ? 25 : level >= 10 ? 20 : level >= 6 ? 15 : level >= 2 ? 10 : 0)} ft`);
        }
      }
  assert.equal(cells, 480);
  assert.deepEqual(wrong, [], `${wrong.length} discrepancies in ${cells} cells`);
});
