// The 480-cell baseline (two editions × twelve core classes × levels 1–20) for seeded Quick
// characters, checked against tables written out here from the handbooks (2014 PHB class
// tables; SRD 5.2.1 pp. 28–80), not against the rules engine's own data. It covers what a class
// table fixes for every character of that class and level: proficiency bonus, Hit Dice,
// improvements earned, spell slots, Pact Magic, the casting ability, the Martial Arts die and
// the class's speed bonus. Subclass, feat and equipment choices are outside this baseline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { toPlaySheet } from "./play-sheet.ts";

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
