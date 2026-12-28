// The guided path for the 480-cell baseline (two editions × twelve core classes × levels 1–20).
// No generator here: each character starts from a blank build with its class and level, and is
// finished the way a player finishes one in the builder: take the first reminder, go to the
// field it names, and take the first thing that field offers; repeat until no reminder is left.
// That proves three things the seeded Quick path cannot: every reminder carries a field id that
// leads somewhere, every field's first offer settles its reminder, and a character completed
// purely by following reminders is legal. The finished character is then checked against the
// same handbook tables as the Quick path (baseline.test.ts), typed out here again on purpose.
// The clicks themselves (that each field id reaches a real control) are walked in a browser by
// scripts/character-builder-integrity-browser-audit.mjs and the two builder audits, for a sample.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildDataFor } from "./generator.ts";
import { builderDataFrom, type BuilderData } from "./load.ts";
import { toPlaySheet } from "./play-sheet.ts";
import { ABILITIES, blankBuild, buildSheet, buildStatus, choosable, type AbilityKey, type BuildIssue, type BuildResult, type CharacterBuild, type SpellRules } from "./rules.ts";

type Edition = "2024" | "2014";
const rows = (k: string, e: Edition) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-srd-${e}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
const load = (e: Edition): BuilderData => builderDataFrom({ classes: rows("classes", e), species: rows("species", e), backgrounds: rows("backgrounds", e), feats: rows("feats", e), spells: rows("spells", e), items: rows("items", e) });
const data = { "2024": load("2024"), "2014": load("2014") };
const evaluate = (d: BuilderData, build: CharacterBuild) => buildSheet(build, buildDataFor(build, d));

/** What a player does at the field a reminder names: the first thing it offers. */
function settle(build: CharacterBuild, result: BuildResult, issue: BuildIssue, d: BuilderData, origin = "Human"): CharacterBuild {
  const field = issue.field;
  const first = d.classes.get(build.classes[0]!.key)!;
  if (field === "name") return { ...build, name: `${first.name} ${build.classes[0]!.levels}` };
  if (field === "species") return { ...build, species: d.species.find((s) => s.name === origin && !s.parent)!.key };
  if (field === "lineage") return { ...build, lineage: d.species.find((s) => s.parent === build.species && !s.book)!.key };
  if (field === "background") return { ...build, background: d.backgrounds.find((b) => !b.book)!.key };
  if (field === "bonuses") {
    const background = d.backgrounds.find((b) => b.key === build.background)!;
    const [two, one] = background.abilities.length ? background.abilities : ABILITIES.map((a) => a.key);
    return { ...build, bonuses: { [two!]: 2, [one!]: 1 } };
  }
  if (field === "species-bonuses") {
    const species = d.species.find((s) => s.key === (build.lineage ?? build.species))!;
    const choice = species.bonusChoice ?? d.species.find((s) => s.key === build.species)!.bonusChoice!;
    const open = ABILITIES.map((a) => a.key).filter((k) => !species.bonuses[k]);
    return { ...build, bonuses: Object.fromEntries(open.slice(0, choice.count).map((k) => [k, choice.amount])) };
  }
  if (field === "class-skills") {
    const background = d.backgrounds.find((b) => b.key === build.background);
    const next = first.skills.from.find((s) => !build.classSkills.includes(s) && !background?.skills.includes(s));
    return next ? { ...build, classSkills: [...build.classSkills, next] } : build;
  }
  if (field.startsWith("subclass:")) {
    const key = field.slice("subclass:".length);
    const sub = [...d.subclasses.values()].find((s) => s.classKey === d.classes.get(key)!.key && !s.book)!;
    return { ...build, classes: build.classes.map((c) => (c.key === key ? { ...c, subclass: sub.key } : c)) };
  }
  if (field.startsWith("choice:")) {
    const id = field.slice("choice:".length);
    const choice = result.choices.find((c) => c.id === id);
    if (!choice) return build;
    const have = (build.choices?.[id] ?? []).filter((v) => choice.options.some((o) => o.value === v));
    const next = choice.options.find((o) => !have.includes(o.value) && !o.blocked);
    return next ? { ...build, choices: { ...build.choices, [id]: [...have, next.value] } } : build;
  }
  if (field.startsWith("improvement:")) {
    const slot = field.slice("improvement:".length);
    const others = build.improvements.filter((i) => i.slot !== slot);
    if (/Epic Boon/.test(issue.text)) {
      const boon = [...d.feats.values()].find((f) => f.type === "Epic Boon" && !f.book)!;
      return { ...build, improvements: [...others, { slot, kind: "feat", feat: boon.key, ...(boon.abilityChoice.length > 1 ? { featAbility: boon.abilityChoice.find((k) => result.scores[k] < 30) } : {}) }] };
    }
    // +2 where it still fits under 20, else +1 to two that have room.
    const room = (k: AbilityKey) => 20 - result.scores[k];
    const two = ABILITIES.map((a) => a.key).find((k) => room(k) >= 2);
    const ones = ABILITIES.map((a) => a.key).filter((k) => room(k) >= 1).slice(0, 2);
    return { ...build, improvements: [...others, { slot, kind: "asi", asi: two ? { [two]: 2 } : Object.fromEntries(ones.map((k) => [k, 1])) }] };
  }
  if (field.startsWith("spells:")) {
    const key = field.slice("spells:".length);
    const cls = d.classes.get(key)!;
    const need = result.spellNeeds.find((n) => n.classKey === key)!;
    const chosen = build.spells[key] ?? [];
    const level = (k: string) => d.spells.get(k)?.level ?? 0;
    const free = (s: SpellRules) => !s.book && choosable(s, cls, { expanded: result.spellLists[key]?.expanded ?? [] }) && !chosen.includes(s.key) && !result.granted.some((g) => g.spell.key === s.key);
    const all = [...d.spells.values()];
    if (chosen.filter((k) => level(k) === 0).length < need.cantrips) {
      const cantrip = all.find((s) => s.level === 0 && free(s));
      return cantrip ? { ...build, spells: { ...build.spells, [key]: [...chosen, cantrip.key] } } : build;
    }
    // Levelled spells: one of each level the class can cast, in turn, so every level is represented.
    const spread = (pool: SpellRules[], taken: string[]) => {
      const counts = new Map<number, number>();
      for (const k of taken) counts.set(level(k), (counts.get(level(k)) ?? 0) + 1);
      const levels = Array.from({ length: need.maxLevel }, (_, i) => i + 1).filter((l) => pool.some((s) => s.level === l));
      const least = levels.sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0) || a - b)[0];
      return pool.find((s) => s.level === least);
    };
    if (need.book) {
      const book = build.spellbook?.[key] ?? [];
      if (book.length < need.book) {
        const next = spread(all.filter((s) => s.level > 0 && s.level <= need.maxLevel && !s.book && s.classes.includes(cls.name) && !book.includes(s.key)), book);
        return next ? { ...build, spellbook: { ...build.spellbook, [key]: [...book, next.key] } } : build;
      }
      const prepared = chosen.filter((k) => level(k) > 0);
      if (prepared.length < need.prepared) {
        const next = spread(book.map((k) => d.spells.get(k)!).filter((s) => !chosen.includes(s.key) && !result.granted.some((g) => g.spell.key === s.key)), prepared);
        return next ? { ...build, spells: { ...build.spells, [key]: [...chosen, next.key] } } : build;
      }
      return build;
    }
    const next = spread(all.filter((s) => s.level > 0 && s.level <= need.maxLevel && free(s)), chosen.filter((k) => level(k) > 0));
    return next ? { ...build, spells: { ...build.spells, [key]: [...chosen, next.key] } } : build;
  }
  return build;
}

/** A character finished by following its reminders, one at a time. */
function follow(edition: Edition, name: string, level: number, origin = "Human") {
  const d = data[edition];
  const cls = [...d.classes.values()].find((c) => c.name === name && !c.book)!;
  let build: CharacterBuild = { ...blankBuild(), edition, classes: [{ key: cls.key, levels: level }] };
  const visited = new Set<string>();
  for (let step = 0; step < 600; step++) {
    const result = evaluate(d, build);
    const issue = result.issues[0];
    if (!issue) return { build, result, cls, d, steps: step, fields: visited };
    visited.add(`${issue.step}/${issue.field.replace(/[:@].*$/, "")}`);
    const next = settle(build, result, issue, d, origin);
    assert.notDeepEqual(next, build, `${edition} ${name} ${level}: nothing at "${issue.step} / ${issue.field}" settles "${issue.text}"`);
    build = next;
  }
  throw new Error(`${edition} ${name} ${level}: still choosing after 600 steps`);
}

// The handbook tables again (2014 PHB class tables; SRD 5.2.1 pp. 28–80), typed here and not imported.
const HIT_DIE: Record<string, number> = { Barbarian: 12, Bard: 8, Cleric: 8, Druid: 8, Fighter: 10, Monk: 8, Paladin: 10, Ranger: 10, Rogue: 8, Sorcerer: 6, Warlock: 8, Wizard: 6 };
const FULL = ["Bard", "Cleric", "Druid", "Sorcerer", "Wizard"], HALF = ["Paladin", "Ranger"];
const FULL_SLOTS = ["2", "3", "4/2", "4/3", "4/3/2", "4/3/3", "4/3/3/1", "4/3/3/2", "4/3/3/3/1", "4/3/3/3/2", "4/3/3/3/2/1", "4/3/3/3/2/1", "4/3/3/3/2/1/1", "4/3/3/3/2/1/1", "4/3/3/3/2/1/1/1", "4/3/3/3/2/1/1/1", "4/3/3/3/2/1/1/1/1", "4/3/3/3/3/1/1/1/1", "4/3/3/3/3/2/1/1/1", "4/3/3/3/3/2/2/1/1"];
const HALF_SLOTS = ["", "2", "3", "3", "4/2", "4/2", "4/3", "4/3", "4/3/2", "4/3/2", "4/3/3", "4/3/3", "4/3/3/1", "4/3/3/1", "4/3/3/2", "4/3/3/2", "4/3/3/3/1", "4/3/3/3/1", "4/3/3/3/2", "4/3/3/3/2"];
const improvements = (name: string, level: number) => (name === "Fighter" ? [4, 6, 8, 12, 14, 16, 19] : name === "Rogue" ? [4, 8, 10, 12, 16, 19] : [4, 8, 12, 16, 19]).filter((l) => l <= level).length;
const mod = (score: number) => Math.floor((score - 10) / 2);

test("guided path: 480 class-level cells finished by following the builder's reminders, against the class tables", () => {
  let cells = 0, steps = 0;
  const wrong: string[] = [];
  const fields = new Set<string>();
  const check = (where: string, what: string, actual: unknown, expected: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) wrong.push(`${where}: ${what} is ${JSON.stringify(actual)}, the table says ${JSON.stringify(expected)}`);
  };
  for (const edition of ["2014", "2024"] as const)
    for (const name of Object.keys(HIT_DIE))
      for (let level = 1; level <= 20; level++) {
        cells++;
        const where = `${edition} ${name} ${level}`;
        const made = follow(edition, name, level);
        steps += made.steps;
        for (const f of made.fields) fields.add(f);
        const { build, result, cls, d } = made;
        const sheet = toPlaySheet(build, result, { cls, background: d.backgrounds.find((b) => b.key === build.background) });
        check(where, "rules conflicts", result.findings.filter((f) => f.kind === "conflict").map((f) => f.text), []);
        check(where, "status", buildStatus(result, build.exceptions).status, "checked");
        check(where, "proficiency bonus", sheet.proficiency, 2 + Math.floor((level - 1) / 4));
        check(where, "Hit Dice", sheet.hitDice, `${level}d${HIT_DIE[name]}`);
        check(where, "improvements and boons chosen", build.improvements.length, improvements(name, level));
        const subclass = d.subclasses.get(build.classes[0]!.subclass ?? "")?.name ?? "";
        const draconic = /Draconic/.test(subclass) && (edition === "2014" || level >= 3) ? level : 0;
        check(where, "hit points", sheet.maxHp, HIT_DIE[name]! + (level - 1) * (HIT_DIE[name]! / 2 + 1) + mod(sheet.scores.con) * level + draconic);
        const slots = [...sheet.slots].sort((a, b) => a.level - b.level).map((s) => s.max).join("/");
        if (FULL.includes(name)) check(where, "spell slots", slots, FULL_SLOTS[level - 1]);
        else if (HALF.includes(name)) check(where, "spell slots", slots, edition === "2024" && level === 1 ? "2" : HALF_SLOTS[level - 1]);
        else if (name === "Warlock") check(where, "Pact Magic", [result.pact.count, result.pact.level], [level >= 17 ? 4 : level >= 11 ? 3 : level >= 2 ? 2 : 1, Math.min(5, Math.ceil(level / 2))]);
        else check(where, "spell slots", slots, "");
        // Every spell the class asked for was chosen, and none it didn't.
        for (const need of result.spellNeeds) {
          const chosen = (build.spells[need.classKey] ?? []).map((k) => d.spells.get(k)!);
          check(where, "cantrips chosen", chosen.filter((s) => s.level === 0).length, need.cantrips);
          check(where, "spells chosen", chosen.filter((s) => s.level > 0).length, need.prepared);
          if (need.book) check(where, "spellbook", (build.spellbook?.[need.classKey] ?? []).length, need.book);
        }
        if (name === "Wizard") check(where, "spells in the spellbook", result.spellNeeds[0]?.book, 6 + 2 * (level - 1));
      }
  assert.equal(cells, 480);
  assert.deepEqual(wrong, [], `${wrong.length} discrepancies in ${cells} cells`);
  // The reminders that were followed, by step and kind of field: all of them led somewhere.
  assert.deepEqual([...fields].sort(), ["background/background", "choices/choice", "class/class-skills", "class/subclass", "equipment/choice", "improvements/improvement", "review/name", "scores/bonuses", "species/species", "spells/spells"].sort());
  assert.ok(steps > 480 * 8, `${steps} reminders followed`);
  console.log(`guided path: ${cells} cells, ${steps} reminders followed, ${wrong.length} discrepancies`);
});

test("guided path, other origins: every core species of both editions reaches a legal character by its reminders", () => {
  const visited = new Set<string>();
  let made = 0;
  for (const edition of ["2014", "2024"] as const) {
    const d = data[edition];
    for (const species of d.species.filter((s) => !s.book && !s.parent))
      for (const [name, level] of [["Fighter", 1], ["Wizard", 3], ["Bard", 5]] as const) {
        const c = follow(edition, name, level, species.name);
        made++;
        for (const f of c.fields) visited.add(f);
        const where = `${edition} ${species.name} ${name} ${level}`;
        assert.deepEqual(c.result.findings.filter((f) => f.kind === "conflict").map((f) => f.text), [], where);
        assert.equal(buildStatus(c.result).status, "checked", where);
        // A species with subraces of its own ends up as one of them.
        if (d.species.some((s) => s.parent === species.key && !s.book)) assert.ok(c.build.lineage, `${where}: a lineage was chosen`);
      }
  }
  // A 2014 subrace and a Half-Elf's chosen increases are reminders of their own.
  assert.ok(visited.has("species/lineage") && visited.has("species/species-bonuses"), [...visited].join(", "));
  console.log(`guided path, other origins: ${made} characters`);
});
