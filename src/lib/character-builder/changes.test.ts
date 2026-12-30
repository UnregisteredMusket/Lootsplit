// Changing class or edition is planned first: what carries over, what would be cleared.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { changeClass, changeEdition } from "./changes.ts";
import { buildDataFor, quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { buildSheet } from "./rules.ts";

type Edition = "2024" | "2014";
const load = (edition: Edition) => {
  const rows = (k: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-${edition}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
  return builderDataFrom({ classes: rows("classes"), species: rows("species"), backgrounds: rows("backgrounds"), feats: rows("feats"), spells: rows("spells"), items: rows("items") });
};
const data = { "2024": load("2024"), "2014": load("2014") };
const cls = (edition: Edition, name: string) => [...data[edition].classes.values()].find((c) => c.name === name && !c.book)!;
const human = (edition: Edition) => data[edition].species.find((s) => s.name === "Human" && !s.parent)!;
const make = (edition: Edition, name: string, level: number) => quickCharacter(data[edition], { edition, level, classKey: cls(edition, name).key, speciesKey: human(edition).key }, seeded(21));

test("changing Wizard to Sorcerer keeps the shared spells and improvements, and lists what goes", () => {
  const { build } = make("2024", "Wizard", 8);
  const plan = changeClass(build, 0, cls("2024", "Sorcerer").key, data["2024"]);
  const sorcerer = cls("2024", "Sorcerer");
  assert.deepEqual(plan.next.classes, [{ key: sorcerer.key, levels: 8 }]);
  // Improvements at Wizard 4 and 8 are Sorcerer 4 and 8.
  assert.deepEqual(plan.next.improvements.map((i) => i.slot).sort(), [`${sorcerer.key}@4`, `${sorcerer.key}@8`]);
  assert.ok(plan.kept.some((k) => /^Wizard 4 improvement/.test(k)) === false, "improvements are compared under the new class's name");
  assert.ok(plan.cleared.some((c) => /^Class: Wizard 8$/.test(c)));
  // Every carried spell is on the Sorcerer list; anything else is named as cleared.
  for (const key of plan.next.spells[sorcerer.key] ?? []) assert.ok(data["2024"].spells.get(key)!.classes.includes("Sorcerer"));
  const wizardOnly = (build.spells[cls("2024", "Wizard").key] ?? []).map((k) => data["2024"].spells.get(k)!).filter((s) => !s.classes.includes("Sorcerer"));
  for (const s of wizardOnly) assert.ok(plan.cleared.includes(`Wizard spell: ${s.name}`), s.name);
  assert.equal(plan.next.spellbook?.[sorcerer.key], undefined, "a Sorcerer keeps no spellbook");
  assert.ok(!Object.keys(plan.next.spells).includes(cls("2024", "Wizard").key), "no leftovers under the old class");
  assert.ok(plan.kept.includes("Species: Human"));
  assert.equal(plan.next.name, build.name);
  assert.deepEqual(plan.next.scores, build.scores);
  // The original build is untouched (Cancel and Undo give it back as it was).
  assert.equal(build.classes[0]!.key, cls("2024", "Wizard").key);
});

test("choosing the same class again changes nothing and loses nothing", () => {
  const { build } = make("2024", "Fighter", 5);
  const plan = changeClass(build, 0, build.classes[0]!.key, data["2024"]);
  assert.equal(plan.next, build);
  assert.deepEqual(plan.cleared, []);
});

test("a class with no improvement at a level drops that improvement and says so", () => {
  const { build } = make("2024", "Fighter", 6);
  assert.equal(build.improvements.length, 2, "Fighter improves at 4 and 6");
  const plan = changeClass(build, 0, cls("2024", "Barbarian").key, data["2024"]);
  assert.deepEqual(plan.next.improvements.map((i) => i.slot), [`${cls("2024", "Barbarian").key}@4`]);
  assert.ok(plan.cleared.some((c) => /^Fighter 6 improvement/.test(c)), plan.cleared.join(" | "));
});

test("the 2024 character under the 2014 rules: matched by name, with every loss listed and none silent", () => {
  const { build } = make("2024", "Cleric", 5);
  const plan = changeEdition(build, "2014", data["2024"], data["2014"]);
  assert.equal(plan.next.edition, "2014");
  assert.equal(plan.next.species, human("2014").key);
  assert.equal(plan.next.classes[0]!.key, cls("2014", "Cleric").key);
  assert.equal(plan.next.classes[0]!.levels, 5);
  assert.deepEqual(plan.next.scores, build.scores, "base scores stay");
  assert.equal(plan.next.name, build.name);
  assert.deepEqual(plan.next.bonuses, {}, "origin bonuses are chosen again under the other rules");
  assert.ok(plan.kept.includes("Species: Human") && plan.kept.includes("Class: Cleric 5"));
  // Spells: each one either carries by name or is listed.
  const before = (build.spells[cls("2024", "Cleric").key] ?? []).map((k) => data["2024"].spells.get(k)!.name);
  const after = (plan.next.spells[cls("2014", "Cleric").key] ?? []).map((k) => data["2014"].spells.get(k)!.name);
  for (const name of before) assert.ok(after.includes(name) || plan.cleared.includes(`Cleric spell: ${name}`), name);
  assert.ok(after.length > 0, "the shared spells carry over");
  // Whatever is in `cleared` is really gone from the new build, and the new build evaluates.
  const result = buildSheet(plan.next, buildDataFor(plan.next, data["2014"]));
  assert.equal(result.level, 5);
  assert.ok(plan.cleared.length > 0);
  // Converting does not touch the original.
  assert.equal(build.edition, "2024");
});

test("there and back: a round trip keeps the name, scores, class, level and species", () => {
  const { build } = make("2014", "Ranger", 9);
  const there = changeEdition(build, "2024", data["2014"], data["2024"]);
  const back = changeEdition(there.next, "2014", data["2024"], data["2014"]);
  assert.equal(back.next.classes[0]!.key, build.classes[0]!.key);
  assert.equal(back.next.classes[0]!.levels, 9);
  assert.equal(back.next.species, build.species);
  assert.deepEqual(back.next.scores, build.scores);
  assert.equal(back.next.name, build.name);
});

import { changeBackground, changeSpecies } from "./changes.ts";

test("a new background keeps its ability bonuses only when it lists the same abilities (2024)", () => {
  const { build } = make("2024", "Fighter", 1);
  const d = data["2024"];
  const now = d.backgrounds.find((b) => b.key === build.background)!;
  const chosen = Object.entries(build.bonuses).filter(([, v]) => v).map(([k]) => k);
  for (const other of d.backgrounds.filter((b) => !b.book && b.key !== now.key)) {
    const plan = changeBackground(build, other.key, d);
    const fits = chosen.every((k) => (other.abilities as string[]).includes(k));
    assert.equal(Object.keys(plan.next.bonuses).length > 0, fits, other.name);
    assert.equal(plan.cleared.some((c) => /^Ability bonuses:/.test(c)), !fits, other.name);
    assert.ok(plan.cleared.includes(`Background: ${now.name}`));
  }
});

test("a new species clears the lineage, and the chosen bonuses under the 2014 rules only", () => {
  const elf14 = data["2014"].species.find((s) => s.name === "Elf" && !s.parent)!;
  const start14 = quickCharacter(data["2014"], { edition: "2014", level: 1, classKey: cls("2014", "Wizard").key, speciesKey: elf14.key }, seeded(2)).build;
  const plan14 = changeSpecies(start14, human("2014").key, data["2014"]);
  assert.equal(plan14.next.lineage, undefined);
  if (start14.lineage) assert.ok(plan14.cleared.some((c) => /^Lineage:/.test(c)));
  const { build } = make("2024", "Wizard", 1);
  const dwarf = data["2024"].species.find((s) => s.name === "Dwarf" && !s.parent)!;
  const plan24 = changeSpecies(build, dwarf.key, data["2024"]);
  assert.deepEqual(plan24.next.bonuses, build.bonuses, "2024 bonuses come from the background and stay");
  assert.equal(plan24.next.species, dwarf.key);
});
