import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildDataFor, quickCharacter, quickFromSeed, rollDice, seeded } from "./generator.ts";
import { initiativeChange, levelUpSummary, replacementRules } from "./level-up.ts";
import { builderDataFrom } from "./load.ts";
import { CALC_VERSION, buildSheet, buildStatus, rolledTotals } from "./rules.ts";

type Edition = "2024" | "2014";
const load = (edition: Edition) => {
  const rows = (k: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-${edition}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
  return builderDataFrom({ classes: rows("classes"), species: rows("species"), backgrounds: rows("backgrounds"), feats: rows("feats"), spells: rows("spells"), items: rows("items") });
};
const data = { "2024": load("2024"), "2014": load("2014") };
const cls = (edition: Edition, name: string) => [...data[edition].classes.values()].find((c) => c.name === name && !c.book)!;

test("a level-up is sorted into what happens, what must be chosen and what may be swapped", () => {
  const four = quickCharacter(data["2014"], { edition: "2014", level: 4, classKey: cls("2014", "Bard").key }, seeded(3));
  const build = { ...four.build, classes: four.build.classes.map((c) => ({ ...c, levels: 5 })) };
  const after = buildSheet(build, buildDataFor(build, data["2014"]));
  const s = levelUpSummary(four.result, after, [{ cls: cls("2014", "Bard"), levels: 5 }]);
  assert.ok(s.gains.includes("Level 4 → 5"));
  assert.ok(s.gains.some((g) => /^Hit point maximum \d+ → \d+$/.test(g)));
  assert.ok(s.gains.includes("Proficiency bonus +2 → +3"));
  assert.ok(s.gains.includes("Spell slots 4/3 → 4/3/2"), s.gains.join(" | "));
  assert.ok(s.gains.some((g) => /^New feature: Font of Inspiration \(Bard 5\)$/.test(g)), s.gains.join(" | "));
  // Bard 5 knows more spells than Bard 4 chose: a required choice, not a gain.
  assert.ok(s.choices.some((c) => /^Bard: \d+ of \d+ /.test(c)), s.choices.join(" | "));
  // The class's own text says what may be swapped on a level.
  assert.ok(s.optional.some((o) => /^Bard, Spellcasting: .*replace/.test(o)), s.optional.join(" | "));
  // An edit that doesn't raise the level offers no level-up swaps.
  assert.deepEqual(levelUpSummary(four.result, four.result, [{ cls: cls("2014", "Bard"), levels: 4 }]), { gains: [], choices: [], optional: [] });
});

test("replacement rules quote the class's features; a class with none has none", () => {
  for (const edition of ["2014", "2024"] as const) {
    for (const c of data[edition].classes.values()) for (const r of replacementRules(c, 20)) assert.match(r, /replace/i);
    assert.deepEqual(replacementRules(cls(edition, "Barbarian"), 20).filter((r) => /spell/i.test(r)), []);
  }
});

test("a quick character from a seed is the same every time and records what was fixed", () => {
  const opts = { edition: "2024" as const, level: 5, classKey: cls("2024", "Wizard").key };
  const a = quickFromSeed(data["2024"], opts, 424242);
  const b = quickFromSeed(data["2024"], opts, 424242);
  assert.deepEqual(a.build, b.build);
  // The seed, what was fixed, and the builder rules it was drawn under (the same seed gives the same suggestion only under the same rules).
  assert.deepEqual(a.build.quick, { seed: 424242, rev: CALC_VERSION, locked: ["Wizard", "level 5"], options: { level: 5, classKey: opts.classKey } });
  assert.ok(a.build.story?.startsWith("Trait: "));
  assert.ok(a.notes.some((n) => /^Ability scores: the standard array, highest in Intelligence/.test(n)), a.notes.join(" | "));
  const other = quickFromSeed(data["2024"], opts, 424243);
  assert.notDeepEqual(other.build.name + other.build.species + JSON.stringify(other.build.spells), a.build.name + a.build.species + JSON.stringify(a.build.spells));
  assert.equal(other.build.classes[0]!.key, opts.classKey, "a reroll keeps the fixed class");
  assert.equal(other.build.classes[0]!.levels, 5);
});

test("scores the builder rolled carry their dice and are checked; typed-in scores go to a person", () => {
  const dice = rollDice(seeded(8));
  assert.equal(dice.length, 6);
  for (const d of dice) assert.deepEqual([...d].sort((x, y) => x - y), d, "lowest die first: the dropped one");
  const rolled = quickFromSeed(data["2024"], { edition: "2024", level: 1, classKey: cls("2024", "Fighter").key, scores: "rolled" }, 77);
  assert.deepEqual(rolledTotals(rolled.build.scores.rolls)!.sort(), Object.values(rolled.build.scores.base).sort());
  assert.equal(buildStatus(rolled.result).status, "checked");
  // Changing a rolled score by hand breaks the record: a conflict, with the rule.
  const edited = { ...rolled.build, scores: { ...rolled.build.scores, base: { ...rolled.build.scores.base, str: 18 } } };
  const r = buildSheet(edited, buildDataFor(edited, data["2024"]));
  if (rolled.build.scores.base.str !== 18) assert.ok(r.findings.some((f) => f.kind === "conflict" && /six rolled totals/.test(f.text)));
  // The same scores with no dice on record can't be confirmed.
  const typed = { ...rolled.build, scores: { method: "rolled" as const, base: rolled.build.scores.base } };
  assert.equal(buildStatus(buildSheet(typed, buildDataFor(typed, data["2024"]))).status, "manual");
  assert.equal(rolledTotals([[1, 2, 3]]), null);
  assert.equal(rolledTotals(undefined), null);
});

test("a save that changes the sheet's initiative says so; a sheet an earlier builder wrote with Dexterity twice says why", () => {
  const scores = { str: 10, dex: 16, con: 12, int: 10, wis: 10, cha: 10 };
  // An earlier builder wrote the whole +3 into the value the sheet adds to Dexterity: the sheet showed +6.
  assert.equal(
    initiativeChange({ scores, initiative: 3 }, { scores, initiative: 0 }, true),
    "Initiative on the sheet +6 → +3: an earlier version of the builder counted Dexterity twice.",
  );
  // Nothing to say when the sheet shows the same before and after.
  assert.equal(initiativeChange({ scores, initiative: 0 }, { scores, initiative: 0 }, false), undefined);
  assert.equal(initiativeChange({ scores: { ...scores, dex: 10 }, initiative: 2 }, { scores: { ...scores, dex: 10 }, initiative: 2 }, true), undefined);
  // An ordinary change (Dexterity rose at a level-up) is listed plainly.
  assert.equal(initiativeChange({ scores, initiative: 0 }, { scores: { ...scores, dex: 18 }, initiative: 0 }, false), "Initiative on the sheet +3 → +4");
  assert.equal(initiativeChange({ scores: { ...scores, dex: 8 }, initiative: 0 }, { scores: { ...scores, dex: 10 }, initiative: 0 }, false), "Initiative on the sheet -1 → +0");
});
