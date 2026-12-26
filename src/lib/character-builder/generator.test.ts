import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { findItem, weaponProficient } from "./game-ready.ts";
import { quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { characterName, cultureOf, nameBatch, storySeed } from "./names.ts";
import { buildSheet } from "./rules.ts";
import { buildDataFor } from "./generator.ts";
import { toPlaySheet } from "./play-sheet.ts";
import { sheetSchema } from "../characters/model.mjs";

const load = (edition: "2024" | "2014") => {
  const rows = (k: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-${edition}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
  return builderDataFrom({ classes: rows("classes"), species: rows("species"), backgrounds: rows("backgrounds"), feats: rows("feats"), spells: rows("spells"), items: rows("items") });
};
const data = { "2024": load("2024"), "2014": load("2014") };

test("quick mode makes a legal, game-ready character of every class, level and edition", () => {
  for (const edition of ["2024", "2014"] as const)
    for (const cls of data[edition].classes.values())
      for (const level of [1, 4, 9, 20])
        for (const gold of [false, true]) {
          const { build, result } = quickCharacter(data[edition], { edition, level, classKey: cls.key, gold }, seeded(level * 31 + cls.name.length));
          const where = `${edition} ${cls.name} ${level}${gold ? " (gold)" : ""}`;
          assert.deepEqual([...result.todo, ...result.warnings], [], where);
          assert.ok(build.name, `${where}: a name`);
          assert.equal(result.level, level);
          assert.ok(result.attacks.length >= 1, `${where}: at least an unarmed strike`);
          assert.ok(Number(result.sheet.armorClass) >= 10, where);
          assert.ok(result.budget.spent <= result.budget.copper, `${where}: within budget`);
          const sheet = toPlaySheet(build, result, { cls, background: data[edition].backgrounds.find((b) => b.key === build.background) });
          assert.equal(sheetSchema.safeParse(sheet).success, true, `${where}: a valid sheet`);
        }
});

test("the same seed makes the same character; fixed choices are kept", () => {
  const d = data["2024"];
  const wizard = [...d.classes.values()].find((c) => c.name === "Wizard")!;
  const dwarf = d.species.find((s) => s.name === "Dwarf")!;
  const a = quickCharacter(d, { edition: "2024", level: 3, classKey: wizard.key, speciesKey: dwarf.key, name: "Hilde" }, seeded(7));
  const b = quickCharacter(d, { edition: "2024", level: 3, classKey: wizard.key, speciesKey: dwarf.key, name: "Hilde" }, seeded(7));
  assert.deepEqual(a.build, b.build);
  assert.equal(a.build.name, "Hilde");
  assert.equal(a.build.species, dwarf.key);
  assert.ok(a.build.classes[0]!.subclass, "a level 3 wizard has a subclass");
  // Intelligence first for a wizard: the standard array's 15 and the background's +2 go there.
  assert.ok(a.result.scores.int >= 15);
});

test("2014 Paladins have their SRD spell list", () => {
  const d = data["2014"];
  const bless = [...d.spells.values()].find((s) => s.name === "Bless")!;
  assert.ok(bless.classes.includes("Paladin"));
  assert.ok(!([...d.spells.values()].find((s) => s.name === "Fireball")!.classes.includes("Paladin")));
});

test("kit names find their SRD items; species training counts", () => {
  const items = data["2014"].items;
  assert.equal(findItem(items, "a light crossbow")?.name, "Crossbow, Light");
  assert.equal(findItem(items, "20 bolts".replace(/^\d+\s+/, ""))?.name, "Crossbow Bolt");
  assert.equal(findItem(items, "a set of common clothes".replace(/^a set of /, ""))?.name, "Clothes, Common");
  const warhammer = findItem(items, "warhammer")!;
  assert.equal(weaponProficient("You have proficiency with the battleaxe, handaxe, light hammer, and warhammer.", warhammer), true);
  assert.equal(weaponProficient("Simple weapons", warhammer), false);
  assert.equal(weaponProficient("Simple and Martial weapons", warhammer), true);
  assert.equal(findItem(data["2024"].items, "Calligrapher's Supplies")?.name, "Calligrapher's Supplies");
});

test("2024 Human Fighter: AC, attacks and mastery from the kit", () => {
  const d = data["2024"];
  const fighter = [...d.classes.values()].find((c) => c.name === "Fighter")!;
  const human = d.species.find((s) => s.name === "Human")!;
  const { build, result } = quickCharacter(d, { edition: "2024", level: 1, classKey: fighter.key, speciesKey: human.key }, seeded(11));
  const again = buildSheet(build, buildDataFor(build, d));
  assert.deepEqual(again.todo, []);
  // Every kit weapon is a proficient attack (a Fighter trains with all of them).
  assert.ok(result.attacks.filter((a) => a.name !== "Unarmed Strike").every((a) => !/not proficient/.test(a.notes)));
  assert.match(result.sheet.proficiencies, /Weapon Mastery/);
});

test("names: original syllables per species, and story seeds", () => {
  assert.equal(cultureOf("Hill Dwarf"), "dwarf");
  assert.equal(cultureOf("Half-Orc"), "orc");
  assert.equal(cultureOf("Somebody's homebrew"), "human");
  const rng = seeded(3);
  for (const species of ["Human", "Elf", "Dwarf", "Halfling", "Gnome", "Dragonborn", "Orc", "Tiefling", "Goliath"]) {
    const name = characterName(species, rng);
    assert.match(name, /^[\p{Lu}][\p{L}' -]+$/u, `${species}: ${name}`);
  }
  assert.equal(new Set(nameBatch("Elf", 6, seeded(1))).size, 6);
  const seed = storySeed("Mira Ashford", seeded(2));
  assert.match(seed.hook, /^Mira /);
});
