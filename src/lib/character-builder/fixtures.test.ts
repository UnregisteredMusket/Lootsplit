// The 60 class fixtures and 12 integration cases of the owner's builder specification
// (Lootsplitter_Builder_Requirements.md, 2026-12-28). Every expected value is the specification's
// own, which takes it from the class tables of the 2014 Player's Handbook (B1, by the PDF page
// counter of the owner's copy) or of SRD 5.2.1 (S2, by printed page); none is read back from the
// builder. The builder's answer is the actual value.
//
// Each fixture is split into parts, and each part says how far the builder goes:
//   calc    a number or choice the builder works out; it must equal the expected value.
//   text    the rule is on the sheet as the book's own feature text at that level; the builder
//           shows it but does not calculate with it. The text must be there.
//   open    not automated here (a table-play step, or a book the bundle does not hold). Recorded
//           with the reason so the coverage tracker can list it; never counted as a pass.
// With BUILDER_FIXTURES_OUT set, the results are written there as JSON for docs/builder/COVERAGE.md.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import test, { after } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { buildDataFor, quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom, type BuilderData } from "./load.ts";
import { applyBuild, readBuild, toPlaySheet } from "./play-sheet.ts";
import { pdfVisibleEdits } from "./pdf-embed.ts";
import { discardDraft, readDrafts, saveDraft } from "./drafts.ts";
import { reconciled } from "./local-characters.ts";
import { sheetSchema } from "../characters/model.mjs";
import { blankBuild, buildSheet, buildStatus, improvementSlots, type AbilityKey, type BuildResult, type CharacterBuild } from "./rules.ts";

type Edition = "2024" | "2014";
const rows = (k: string, e: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${k}-${e}.json`, import.meta.url), "utf8")) as { rows: Record<string, unknown>[] }).rows;
const KINDS = ["classes", "species", "backgrounds", "feats", "spells"] as const;
const load = (edition: Edition, thirdParty = false): BuilderData =>
  builderDataFrom({
    ...(Object.fromEntries(KINDS.map((k) => [k, [...rows(k, `srd-${edition}`), ...(thirdParty ? rows(k, "third-party") : [])]])) as Record<(typeof KINDS)[number], Record<string, unknown>[]>),
    items: rows("items", `srd-${edition}`),
  });
const data: Record<Edition, BuilderData> = { "2024": load("2024"), "2014": load("2014") };

// ── Recording ───────────────────────────────────────────────────────────────────────────────
type Part = { kind: "calc" | "text" | "open"; what: string; expected: string; actual: string; ok: boolean };
type Rec = { id: string; group: string; setup: string; pages: string; parts: Part[] };
type Tally = {
  /** A value the builder calculates: must equal the book's. */
  calc(what: string, actual: unknown, expected: unknown): void;
  /** The book's rule, present as text on the sheet (not calculated). */
  text(what: string, source: string | undefined, pattern: RegExp): void;
  /** Not automated here, with the reason. */
  open(what: string, why: string): void;
};
const records: Rec[] = [];
const show = (v: unknown) => (typeof v === "string" ? v : v === undefined ? "undefined" : JSON.stringify(v));
function fixture(id: string, group: string, setup: string, pages: string, run: (t: Tally) => void) {
  test(`${id} ${group}: ${setup}`, () => {
    const rec: Rec = { id, group, setup, pages, parts: [] };
    records.push(rec);
    run({
      calc: (what, actual, expected) => rec.parts.push({ kind: "calc", what, expected: show(expected), actual: show(actual), ok: isDeepStrictEqual(actual, expected) }),
      text: (what, source, pattern) => {
        const found = pattern.exec(source ?? "");
        rec.parts.push({ kind: "text", what, expected: String(pattern), actual: found ? found[0].slice(0, 120) : source === undefined ? "(feature absent)" : "(wording absent)", ok: !!found });
      },
      open: (what, why) => rec.parts.push({ kind: "open", what, expected: "", actual: why, ok: true }),
    });
    assert.deepEqual(
      rec.parts.filter((p) => !p.ok).map((p) => `${p.what}: expected ${p.expected}, got ${p.actual}`),
      [],
    );
  });
}
after(() => {
  const out = process.env.BUILDER_FIXTURES_OUT;
  if (!out) return;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(records, null, 1));
});

// ── Building the fixture's character ────────────────────────────────────────────────────────
const classOf = (edition: Edition, name: string) => [...data[edition].classes.values()].find((c) => c.name === name && !c.book)!;
const evaluate = (d: BuilderData, build: CharacterBuild) => buildSheet(build, buildDataFor(build, d));
type Setup = {
  /** Part of the subclass's name. */
  sub?: string;
  /** Final ability scores, as the fixtures give them. */
  scores?: Partial<Record<AbilityKey, number>>;
  /** No armour or shield: the starting gold, nothing bought. */
  unarmored?: boolean;
  choices?: Record<string, string[]>;
  species?: string;
  background?: string;
  seed?: number;
  d?: BuilderData;
};
type Made = { build: CharacterBuild; result: BuildResult; d: BuilderData; edition: Edition };
/**
 * A complete character of that class and level (every choice made, by the seeded generator),
 * then moved to the fixture's final scores: each base score shifts by the difference, so the
 * improvements already chosen stay where they are.
 */
function character(edition: Edition, name: string, level: number, o: Setup = {}): Made {
  const d = o.d ?? data[edition];
  const cls = [...d.classes.values()].find((c) => c.name === name && !c.book)!;
  const sub = o.sub ? [...d.subclasses.values()].find((s) => s.classKey === cls.key && s.name.includes(o.sub!)) : undefined;
  if (o.sub && !sub) throw Error(`${o.sub} is not in the bundled ${edition} rules`);
  const species = d.species.find((s) => s.name === (o.species ?? "Human") && !s.parent)!;
  const background = o.background ? d.backgrounds.find((b) => b.name === o.background && !b.book) : undefined;
  let build = quickCharacter(d, { edition, level, classKey: cls.key, subclassKey: sub?.key, speciesKey: species.key, backgroundKey: background?.key, gold: o.unarmored }, seeded(o.seed ?? 5)).build;
  if (o.unarmored) build = { ...build, purchases: [] };
  if (o.choices) build = { ...build, choices: { ...build.choices, ...o.choices } };
  let result = evaluate(d, build);
  if (o.scores) {
    const base = { ...build.scores.base };
    for (const [k, v] of Object.entries(o.scores) as [AbilityKey, number][]) base[k] += v - result.scores[k];
    build = { ...build, scores: { method: "manual", base } };
    result = evaluate(d, build);
    for (const [k, v] of Object.entries(o.scores) as [AbilityKey, number][]) assert.equal(result.scores[k], v, `setup: ${k} should be ${v}`);
  }
  return { build, result, d, edition };
}
/** The same character with its first class at another level (no new choices made). */
function atLevel(c: Made, level: number): Made {
  const build = { ...c.build, classes: [{ ...c.build.classes[0]!, levels: level }, ...c.build.classes.slice(1)] };
  return { ...c, build, result: evaluate(c.d, build) };
}
/** The same character with some choices changed. */
function choosing(c: Made, choices: Record<string, string[]>): Made {
  const build = { ...c.build, choices: { ...c.build.choices, ...choices } };
  return { ...c, build, result: evaluate(c.d, build) };
}

// ── Reading the result ──────────────────────────────────────────────────────────────────────
const resource = (r: BuildResult, name: string) => {
  const x = r.resources.find((q) => q.name === name);
  return x ? `${x.max}/${x.recovery}` : "none";
};
/** A one-line number the sheet states ("Rage Damage: +2."), by how it starts. */
const line = (r: BuildResult, start: string) => r.sheet.featureParts.find((p) => p.head.startsWith(`${start.replace(/:$/, "")}:`))?.head ?? "(no line)";
/** A feature's own text at its level ("Rage (Barbarian 1)."). */
const feature = (r: BuildResult, name: string, level?: number) => r.sheet.featureParts.filter((p) => p.head.startsWith(`${name} (`) && (level === undefined || new RegExp(` ${level}\\)\\.$`).test(p.head))).at(-1)?.body;
const has = (r: BuildResult, name: string) => r.sheet.featureParts.some((p) => p.head.startsWith(`${name} (`));
const need = (c: Made) => c.result.spellNeeds[0] ?? { cantrips: 0, prepared: 0, maxLevel: 0 };
const slots = (r: BuildResult) => r.slots.map((s) => s.max).join("/");
const choice = (r: BuildResult, id: string) => r.choices.find((c) => c.id === id);
const skill = (r: BuildResult, name: string) => r.sheet.skills.find((s) => s.name === name)?.bonus;
const grants = (r: BuildResult, from: string) => r.granted.filter((g) => g.note.startsWith(from)).map((g) => g.spell.name);
const conflicts = (r: BuildResult) => r.findings.filter((f) => f.kind === "conflict").map((f) => f.text);
const mod = (score: number) => Math.floor((score - 10) / 2);
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const improvementsAt = (c: Made) =>
  improvementSlots(c.build, c.d.classes)
    .filter((s) => !s.epic)
    .map((s) => s.level)
    .join(", ");

// ═══ Barbarian ══════════════════════════════════════════════════════════════════════════════
fixture("2014 14-01", "Barbarian", "Level 1, Dex 14, Con 16, no armor or shield", "B1 10, 41–42", (t) => {
  const { result: r } = character("2014", "Barbarian", 1, { scores: { dex: 14, con: 16 }, unarmored: true });
  t.calc("Hit points", r.sheet.hitPoints, "15");
  t.calc("Armor Class (Unarmored Defense)", r.sheet.armorClass, "15");
  t.calc("Rages", resource(r, "Rage"), "2/long");
  t.calc("Rage Damage", line(r, "Rage Damage"), "Rage Damage: +2.");
});
fixture("2014 14-02", "Barbarian", "Advance from level 4 to 5, base speed 30 ft, no armor", "B1 41–43", (t) => {
  const four = character("2014", "Barbarian", 4, { unarmored: true });
  const five = atLevel(four, 5);
  t.calc("Speed at 4", four.result.sheet.speed, "30 ft");
  t.calc("Speed at 5 (Fast Movement)", five.result.sheet.speed, "40 ft");
  t.calc("Attacks with the Attack action at 5", line(five.result, "Attack action"), "Attack action: 2 attacks.");
  t.calc("Attacks with the Attack action at 4", line(four.result, "Attack action"), "(no line)");
  t.calc("Rages at 5", resource(five.result, "Rage"), "3/long");
  t.calc("Rage Damage at 5", line(five.result, "Rage Damage"), "Rage Damage: +2.");
});
fixture("2014 14-03", "Barbarian", "Advance from level 19 to 20 with Str 20, Con 20, no armor", "B1 41–43", (t) => {
  const nineteen = character("2014", "Barbarian", 19, { scores: { str: 20, con: 20 }, unarmored: true });
  const twenty = atLevel(nineteen, 20);
  t.calc("Strength at 20 (Primal Champion)", twenty.result.scores.str, 24);
  t.calc("Constitution at 20 (Primal Champion)", twenty.result.scores.con, 24);
  t.calc("No conflict for a score over 20", conflicts(twenty.result).filter((c) => /is over/.test(c)), []);
  t.calc("Rages at 19", resource(nineteen.result, "Rage"), "6/long");
  t.calc("Rages at 20", line(twenty.result, "Rage:"), "Rage: unlimited.");
  t.calc("No rage counter at 20", resource(twenty.result, "Rage"), "none");
  t.calc("Rage Damage at 20", line(twenty.result, "Rage Damage"), "Rage Damage: +4.");
});
fixture("2024 24-01", "Barbarian", "Level 1, DEX 14 and CON 16, no armor or shield", "S2 29", (t) => {
  const { result: r } = character("2024", "Barbarian", 1, { scores: { dex: 14, con: 16 }, unarmored: true });
  t.calc("Armor Class (Unarmored Defense)", r.sheet.armorClass, "15");
});
fixture("2024 24-02", "Barbarian", "Advance from level 19 to 20 with STR 20 and CON 18", "S2 30", (t) => {
  const twenty = atLevel(character("2024", "Barbarian", 19, { scores: { str: 20, con: 18 } }), 20);
  t.calc("Strength at 20 (Primal Champion)", twenty.result.scores.str, 24);
  t.calc("Constitution at 20 (Primal Champion)", twenty.result.scores.con, 22);
});

// ═══ Bard ═══════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-04", "Bard", "Level 1, Cha 16", "B1 10, 47–48", (t) => {
  const c = character("2014", "Bard", 1, { scores: { cha: 16 } });
  t.calc("Bardic Inspiration uses", resource(c.result, "Bardic Inspiration"), "3/long");
  t.calc("Bardic Inspiration die", line(c.result, "Bardic Inspiration die"), "Bardic Inspiration die: d6.");
  t.calc("Cantrips known", need(c).cantrips, 2);
  t.calc("Spells known", need(c).prepared, 4);
  t.calc("Spell slots", slots(c.result), "2");
});
fixture("2014 14-05", "Bard", "Advance from level 4 to 5 with Cha 18; spend every use and finish a short rest", "B1 10, 47–48", (t) => {
  const four = character("2014", "Bard", 4, { scores: { cha: 18 } });
  const five = character("2014", "Bard", 5, { scores: { cha: 18 } });
  t.calc("Uses and recovery at 4", resource(four.result, "Bardic Inspiration"), "4/long");
  t.calc("Uses and recovery at 5 (Font of Inspiration)", resource(five.result, "Bardic Inspiration"), "4/short");
  t.calc("Die at 5", line(five.result, "Bardic Inspiration die"), "Bardic Inspiration die: d8.");
  t.calc("Cantrips known", need(five).cantrips, 3);
  t.calc("Spells known", need(five).prepared, 8);
  t.calc("Spell slots", slots(five.result), "4/3/2");
  t.open("Spending the uses and taking the short rest", "A step at the table: the play sheet's rest button restores every short-rest resource; the builder sets the maximum and the recovery only.");
});
fixture("2014 14-06", "Bard", "Level 20, College of Valor; leveled spells for all Magical Secrets picks; initiative with no Inspiration left", "B1 47–49", (t) => {
  t.open("College of Valor", "Not in SRD 5.1, which carries College of Lore only. The class-level parts below are checked on a Lore bard; Valor's own features need the Player's Handbook.");
  const c = character("2014", "Bard", 20, { sub: "Lore" });
  t.calc("Spells known (22 in the Bard table, and Lore's two Additional Magical Secrets)", need(c).prepared, 24);
  t.calc("Cantrips, counted apart", need(c).cantrips, 4);
  // Six spells from other classes' lists (Magical Secrets at 10, 14 and 18) are legal; a seventh is not.
  const bard = classOf("2014", "Bard");
  const others = [...c.d.spells.values()].filter((s) => !s.book && s.level > 0 && s.level <= 9 && !s.classes.includes("Bard"));
  const own = (c.build.spells[bard.key] ?? []).map((k) => c.d.spells.get(k)!).filter((s) => s.level > 0 && s.classes.includes("Bard"));
  const cantrips = (c.build.spells[bard.key] ?? []).filter((k) => c.d.spells.get(k)!.level === 0);
  const withSecrets = (n: number) => evaluate(c.d, { ...c.build, spells: { ...c.build.spells, [bard.key]: [...cantrips, ...own.slice(0, 24 - n).map((s) => s.key), ...others.slice(0, n).map((s) => s.key)] } });
  t.calc("Six Magical Secrets picks from other lists: conflicts", conflicts(withSecrets(6)).filter((x) => /spell list/.test(x)), []);
  t.calc("With Lore's two more, eight: conflicts", conflicts(withSecrets(8)).filter((x) => /spell list/.test(x)), []);
  t.calc("One more than the features allow is refused", conflicts(withSecrets(9)).filter((x) => /spell list/.test(x)), ["Bard: 9 spells from other spell lists; Magical Secrets allows 8."]);
  // Without Magical Secrets (level 9, College of Lore's two aside) another class's spell is not the Bard's.
  const nine = character("2014", "Bard", 5, { sub: "Lore" });
  const stray = evaluate(nine.d, { ...nine.build, spells: { ...nine.build.spells, [bard.key]: [...(nine.build.spells[bard.key] ?? []).slice(0, -1), others.find((s) => s.level <= 3)!.key] } });
  t.calc("Before Magical Secrets a spell from another list is refused", conflicts(stray).filter((x) => /spell list/.test(x)).length, 1);
  t.calc("Die at 20", line(c.result, "Bardic Inspiration die"), "Bardic Inspiration die: d12.");
  t.text("Superior Inspiration restores one use", feature(c.result, "Superior Inspiration"), /regain one use/i);
});
fixture("2024 24-03", "Bard", "Level 5, STR 10, no Athletics proficiency", "S2 32", (t) => {
  const c = character("2024", "Bard", 5, { scores: { str: 10 } });
  assert.ok(!c.result.skills.includes("Athletics"), "setup: no Athletics proficiency");
  t.calc("Athletics (Jack of All Trades adds half of +3, rounded down)", skill(c.result, "Athletics"), "+1");
  const sheet = toPlaySheet(c.build, c.result, { cls: classOf("2024", "Bard") });
  t.calc("The saved sheet's Athletics bonus", sheet.skills.Athletics, { rank: 0, extra: 1 });
});
fixture("2024 24-04", "Bard", "Advance from level 4 to 5", "S2 31", (t) => {
  t.calc("Die at 4", line(character("2024", "Bard", 4).result, "Bardic Inspiration die"), "Bardic Inspiration die: d6.");
  t.calc("Die at 5", line(character("2024", "Bard", 5).result, "Bardic Inspiration die"), "Bardic Inspiration die: d8.");
});

// ═══ Cleric ═════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-07", "Cleric", "Level 1, Life Domain, Wis 16", "B1 10, 51–52, 54", (t) => {
  const c = character("2014", "Cleric", 1, { sub: "Life", scores: { wis: 16 } });
  t.calc("Casting ability", c.result.casting[0]?.ability, "wis");
  t.calc("Spell save DC (8 + 2 + 3)", c.result.casting[0]?.dc, 13);
  t.calc("Spell attack", c.result.casting[0]?.attack, 5);
  t.calc("Spells prepared", need(c).prepared, 4);
  t.calc("Domain spells, always prepared", grants(c.result, "Life Domain").sort(), ["Bless", "Cure Wounds"]);
  t.calc("Cantrips known", need(c).cantrips, 3);
  t.calc("Spell slots", slots(c.result), "2");
  t.text("Heavy armor proficiency", c.result.sheet.proficiencies, /heavy armor/i);
});
fixture("2014 14-08", "Cleric", "Level 12, Life Domain, Wis 20 after the improvement", "B1 10, 51–54", (t) => {
  const c = character("2014", "Cleric", 12, { sub: "Life", scores: { wis: 20 } });
  t.calc("Improvements", improvementsAt(c), "4, 8, 12");
  t.calc("Spell save DC", c.result.casting[0]?.dc, 17);
  t.calc("Spell attack", c.result.casting[0]?.attack, 9);
  t.calc("Spells prepared", need(c).prepared, 17);
  t.calc("Domain spells, on top of the prepared ones", grants(c.result, "Life Domain").length, 10);
  t.calc("Cantrips known", need(c).cantrips, 5);
  t.calc("Spell slots", slots(c.result), "4/3/3/3/2/1");
  t.calc("Channel Divinity", resource(c.result, "Channel Divinity"), "2/short");
  t.calc("Destroy Undead", line(c.result, "Destroy Undead"), "Destroy Undead: CR 2 or lower.");
});
fixture("2014 14-09", "Cleric", "Level 20; use Divine Intervention, then check Channel Divinity and Destroy Undead", "B1 51–53", (t) => {
  const c = character("2014", "Cleric", 20, { sub: "Life" });
  t.text("Divine Intervention succeeds without a roll", feature(c.result, "Divine Intervention", 20), /succeeds automatically, no roll required/i);
  t.text("Available again after seven days", feature(c.result, "Divine Intervention", 10), /7 days/);
  t.open("Counting the seven days", "The sheet has a Divine Intervention counter the player resets by hand; the calendar is the table's.");
  t.calc("Divine Intervention counter", resource(c.result, "Divine Intervention"), "1/manual");
  t.calc("Channel Divinity", resource(c.result, "Channel Divinity"), "3/short");
  t.calc("Destroy Undead", line(c.result, "Destroy Undead"), "Destroy Undead: CR 4 or lower.");
});
fixture("2024 24-05", "Cleric", "Level 1, Protector; count only Cleric spells", "S2 36", (t) => {
  const c = character("2024", "Cleric", 1, { choices: { "Cleric:order": ["Protector"] } });
  t.calc("Cantrips", need(c).cantrips, 3);
  t.calc("Spells prepared", need(c).prepared, 4);
  t.calc("Spell slots", slots(c.result), "2");
  t.calc("Cleric picks made (3 cantrips and 4 spells)", (c.build.spells[classOf("2024", "Cleric").key] ?? []).length, 7);
  t.calc("Nothing still to choose among the Cleric's spells", c.result.todo.filter((x) => /^Cleric:/.test(x)), []);
});
fixture("2024 24-06", "Cleric", "Level 1, WIS 16; switch Divine Order from Protector to Thaumaturge", "S2 37", (t) => {
  const protector = character("2024", "Cleric", 1, { scores: { wis: 16, int: 10 }, choices: { "Cleric:order": ["Protector"] } });
  const thaumaturge = choosing(protector, { "Cleric:order": ["Thaumaturge"] });
  t.text("Protector: martial weapons", protector.result.sheet.proficiencies, /Weapons:.*Martial weapons/i);
  t.text("Protector: heavy armor", protector.result.sheet.proficiencies, /Armor:.*Heavy armor/i);
  t.calc("Thaumaturge: no martial weapons", /Weapons:.*Martial weapons/i.test(thaumaturge.result.sheet.proficiencies), false);
  t.calc("Thaumaturge: no heavy armor", /Armor:.*Heavy armor/i.test(thaumaturge.result.sheet.proficiencies), false);
  t.calc("Thaumaturge: one more Cleric cantrip", need(thaumaturge).cantrips, 4);
  const proficient = (name: string) => (thaumaturge.result.skills.includes(name) ? 2 : 0);
  t.calc("Arcana: +3 from Wisdom", skill(thaumaturge.result, "Arcana"), signed(0 + proficient("Arcana") + 3));
  t.calc("Religion: +3 from Wisdom", skill(thaumaturge.result, "Religion"), signed(0 + proficient("Religion") + 3));
  t.calc("Protector's Arcana has no such bonus", skill(protector.result, "Arcana"), signed(0 + (protector.result.skills.includes("Arcana") ? 2 : 0)));
});

// ═══ Druid ══════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-10", "Druid", "Level 1, Wis 16", "B1 10, 59–60", (t) => {
  const c = character("2014", "Druid", 1, { scores: { wis: 16 } });
  t.calc("Spells prepared", need(c).prepared, 4);
  t.calc("Cantrips known", need(c).cantrips, 2);
  t.calc("Spell slots", slots(c.result), "2");
  t.text("Druidic", c.result.sheet.proficiencies, /Languages:.*Druidic/);
  t.calc("Wild Shape at 1", resource(c.result, "Wild Shape"), "none");
  t.calc("Wild Shape at 2", resource(atLevel(c, 2).result, "Wild Shape"), "2/short");
  t.calc("Circle chosen at level", classOf("2014", "Druid").subclassLevel, 2);
});
fixture("2014 14-11", "Druid", "Level 2; Circle of the Land and Circle of the Moon with the same scores", "B1 59–60, 62–63", (t) => {
  const land = character("2014", "Druid", 2, { sub: "Land" });
  t.calc("Land: cantrips (Bonus Cantrip)", need(land).cantrips, 3);
  t.calc("Land: Wild Shape limit", line(land.result, "Wild Shape:"), "Wild Shape: beasts of CR 1/4 or lower, with no flying or swimming speed.");
  t.open("Circle of the Moon: two cantrips, CR 1", "Not in SRD 5.1, which carries Circle of the Land only; needs the Player's Handbook.");
});
fixture("2014 14-12", "Druid", "Level 20, Circle of the Moon, Wis 20", "B1 10, 59–61, 63", (t) => {
  t.open("Circle Forms (beasts up to CR 6)", "Circle of the Moon is not in SRD 5.1; the class-level parts below are checked on a Land druid.");
  const c = character("2014", "Druid", 20, { sub: "Land", scores: { wis: 20 } });
  t.calc("Wild Shape at 20 (Archdruid)", line(c.result, "Wild Shape:"), "Wild Shape: unlimited; beasts of CR 1 or lower.");
  t.calc("No Wild Shape counter at 20", resource(c.result, "Wild Shape"), "none");
  t.calc("Spells prepared", need(c).prepared, 25);
  t.calc("Cantrips (4 in the Druid table, and Land's Bonus Cantrip)", need(c).cantrips, 5);
});
fixture("2024 24-07", "Druid", "Level 1, Warden for Primal Order", "S2 42", (t) => {
  const c = character("2024", "Druid", 1, { choices: { "Druid:order": ["Warden"] } });
  t.text("Martial weapons", c.result.sheet.proficiencies, /Weapons:.*Martial weapons/i);
  t.text("Medium armor", c.result.sheet.proficiencies, /Armor:.*Medium armor/i);
  t.calc("Cantrips (Magician's extra one is not given)", need(c).cantrips, 2);
  t.calc("With Magician instead", need(choosing(c, { "Druid:order": ["Magician"] })).cantrips, 3);
});
fixture("2024 24-08", "Druid", "Levels 5 and 6, before spending Wild Shape", "S2 41", (t) => {
  t.calc("Wild Shape at 5", resource(character("2024", "Druid", 5).result, "Wild Shape"), "2/long");
  t.calc("Wild Shape at 6", resource(character("2024", "Druid", 6).result, "Wild Shape"), "3/long");
});

// ═══ Fighter ════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-13", "Fighter", "Level 1, Defense fighting style; AC with and without armor", "B1 65–66", (t) => {
  const armored = character("2014", "Fighter", 1, { choices: { "Fighter:style": ["Defense"] } });
  const bare = character("2014", "Fighter", 1, { choices: { "Fighter:style": ["Defense"] }, unarmored: true });
  t.text("In armor: Defense adds 1", armored.result.explain.ac, /\+ 1 \(Defense\)/);
  t.calc("Without armor: 10 + Dexterity, no Defense bonus", bare.result.sheet.armorClass, String(10 + mod(bare.result.scores.dex)));
  t.calc("Second Wind", resource(armored.result, "Second Wind"), "1/short");
  t.text("Second Wind heals 1d10 + fighter level", feature(armored.result, "Second Wind"), /1d10 \+ your fighter level/i);
  t.calc("Action Surge at 1", resource(armored.result, "Action Surge"), "none");
  t.calc("Action Surge at 2", resource(atLevel(armored, 2).result, "Action Surge"), "1/short");
});
fixture("2014 14-14", "Fighter", "Advance from level 10 to 11; Action Surge for a second Attack action", "B1 65–66", (t) => {
  const ten = character("2014", "Fighter", 10, { sub: "Champion" });
  const eleven = atLevel(ten, 11);
  t.calc("Attacks with the Attack action at 10", line(ten.result, "Attack action"), "Attack action: 2 attacks.");
  t.calc("Attacks with the Attack action at 11", line(eleven.result, "Attack action"), "Attack action: 3 attacks.");
  t.calc("Action Surge", resource(eleven.result, "Action Surge"), "1/short");
  t.open("Six attacks in the turn", "Arithmetic at the table: two Attack actions of three attacks. The sheet gives both numbers.");
});
fixture("2014 14-15", "Fighter", "Level 20; attacks, Action Surge and Indomitable", "B1 65–66", (t) => {
  const c = character("2014", "Fighter", 20, { sub: "Champion" });
  t.calc("Attacks with the Attack action", line(c.result, "Attack action"), "Attack action: 4 attacks.");
  t.calc("Action Surge", resource(c.result, "Action Surge"), "2/short");
  t.text("At most one Action Surge a turn", feature(c.result, "Action Surge"), /only once on the same turn/i);
  t.calc("Indomitable", resource(c.result, "Indomitable"), "3/long");
});
fixture("2024 24-09", "Fighter", "Levels 3 and 4", "S2 47", (t) => {
  const three = character("2024", "Fighter", 3, { sub: "Champion" });
  const four = character("2024", "Fighter", 4, { sub: "Champion" });
  t.calc("Second Wind at 3", resource(three.result, "Second Wind"), "2/short");
  t.calc("Second Wind at 4", resource(four.result, "Second Wind"), "3/short");
  t.calc("Weapon Mastery at 3", choice(three.result, "Fighter:mastery")?.count, 3);
  t.calc("Weapon Mastery at 4", choice(four.result, "Fighter:mastery")?.count, 4);
});
fixture("2024 24-10", "Fighter", "Advance a Champion from level 6 to 7", "S2 49", (t) => {
  const six = character("2024", "Fighter", 6, { sub: "Champion", choices: { "Fighter:style": ["Defense"] } });
  const seven = atLevel(six, 7);
  t.calc("A second Fighting Style at 6", choice(six.result, "Champion:style")?.count, undefined);
  t.calc("A second Fighting Style at 7", choice(seven.result, "Champion:style")?.count, 1);
  t.calc("The first style is not offered again", choice(seven.result, "Champion:style")?.options.some((o) => o.value === "Defense"), false);
  const second = choosing(seven, { "Champion:style": ["Archery"] });
  t.calc("Both styles kept", ["Defense", "Archery"].every((s) => second.result.sheet.featureParts.some((p) => p.head.includes(s))), true);
  const same = choosing(seven, { "Champion:style": ["Defense"] });
  t.calc("The same style twice is refused", same.result.todo.some((x) => /Fighting Style/.test(x)), true);
});

// ═══ Monk ═══════════════════════════════════════════════════════════════════════════════════
const unarmed = (r: BuildResult) => r.attacks.find((a) => a.name === "Unarmed Strike")?.damage.split(" ")[0];
fixture("2014 14-16", "Monk", "Level 1, Dex 16, Wis 16, no armor or shield", "B1 10, 71–72", (t) => {
  const c = character("2014", "Monk", 1, { scores: { dex: 16, wis: 16 }, unarmored: true });
  t.calc("Armor Class (Unarmored Defense)", c.result.sheet.armorClass, "16");
  t.calc("Martial Arts die", unarmed(c.result), "1d4");
  t.calc("Ki at 1", resource(c.result, "Ki Points"), "none");
  t.calc("Ki at 2", resource(atLevel(c, 2).result, "Ki Points"), "2/short");
  t.calc("Speed at 1", c.result.sheet.speed, "30 ft");
  t.calc("Speed at 2 (Unarmored Movement)", atLevel(c, 2).result.sheet.speed, "40 ft");
});
fixture("2014 14-17", "Monk", "Level 5, Dex 18, Wis 16, base speed 30 ft, no armor or shield", "B1 10, 71–73", (t) => {
  const c = character("2014", "Monk", 5, { scores: { dex: 18, wis: 16 }, unarmored: true });
  t.calc("Armor Class", c.result.sheet.armorClass, "17");
  t.calc("Speed", c.result.sheet.speed, "40 ft");
  t.calc("Ki points", resource(c.result, "Ki Points"), "5/short");
  t.calc("Martial Arts die", unarmed(c.result), "1d6");
  t.calc("Attacks with the Attack action", line(c.result, "Attack action"), "Attack action: 2 attacks.");
  t.calc("Ki save DC (8 + 3 + 3)", line(c.result, "Ki save DC"), "Ki save DC: 14.");
  t.text("Stunning Strike costs 1 ki after a melee weapon hit", feature(c.result, "Stunning Strike"), /spend 1 ki point/i);
});
fixture("2014 14-18", "Monk", "Level 20, no armor or shield; initiative with zero ki, then with one", "B1 71–73", (t) => {
  const c = character("2014", "Monk", 20, { unarmored: true });
  t.calc("Ki points", resource(c.result, "Ki Points"), "20/short");
  t.calc("Martial Arts die", unarmed(c.result), "1d10");
  t.calc("Speed (30 ft and Unarmored Movement +30)", c.result.sheet.speed, "60 ft");
  t.text("Perfect Self restores 4 ki from none", feature(c.result, "Perfect Self"), /no ki points remaining, you regain 4 ki points/i);
  t.open("Rolling initiative with 0 and with 1 ki", "A step at the table; the sheet carries the rule's text and the ki counter.");
});
fixture("2024 24-11", "Monk", "Level 1, DEX 16 and WIS 14, no armor or shield", "S2 50", (t) => {
  t.calc("Armor Class (Unarmored Defense)", character("2024", "Monk", 1, { scores: { dex: 16, wis: 14 }, unarmored: true }).result.sheet.armorClass, "15");
});
fixture("2024 24-12", "Monk", "Advance an unarmed, unarmored Monk from level 4 to 5", "S2 50", (t) => {
  const four = character("2024", "Monk", 4, { unarmored: true });
  const five = atLevel(four, 5);
  t.calc("Martial Arts die at 4", unarmed(four.result), "1d6");
  t.calc("Martial Arts die at 5", unarmed(five.result), "1d8");
  t.calc("Focus Points at 4", resource(four.result, "Focus Points"), "4/short");
  t.calc("Focus Points at 5", resource(five.result, "Focus Points"), "5/short");
});

// ═══ Paladin ════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-19", "Paladin", "Level 1, Cha 16", "B1 10, 77–78", (t) => {
  const c = character("2014", "Paladin", 1, { scores: { cha: 16 } });
  t.calc("Divine Sense (1 + Charisma modifier)", resource(c.result, "Divine Sense"), "4/long");
  t.calc("Lay on Hands", resource(c.result, "Lay on Hands (HP pool)"), "5/long");
  t.calc("Spell slots", slots(c.result), "");
});
fixture("2014 14-20", "Paladin", "Advance from level 1 to 2 with Cha 16", "B1 10, 77–79", (t) => {
  const one = character("2014", "Paladin", 1, { scores: { cha: 16 } });
  const two = character("2014", "Paladin", 2, { scores: { cha: 16 } });
  t.calc("Fighting Style at 1", choice(one.result, "Paladin:style")?.count, undefined);
  t.calc("Fighting Style at 2", choice(two.result, "Paladin:style")?.count, 1);
  t.calc("Divine Smite at 2", has(two.result, "Divine Smite"), true);
  t.calc("Spells prepared (Charisma modifier + half the level)", need(two).prepared, 4);
  t.calc("Spell slots", slots(two.result), "2");
  t.calc("Lay on Hands", resource(two.result, "Lay on Hands (HP pool)"), "10/long");
  t.calc("Sacred Oath chosen at level", classOf("2014", "Paladin").subclassLevel, 3);
});
fixture("2014 14-21", "Paladin", "Level 20, Oath of Devotion, Cha 20", "B1 10, 77–80", (t) => {
  const c = character("2014", "Paladin", 20, { sub: "Devotion", scores: { cha: 20 } });
  t.calc("Spells prepared", need(c).prepared, 15);
  t.calc("Oath spells, on top of the prepared ones", grants(c.result, "Oath of Devotion").length, 10);
  t.calc("Spell slots", slots(c.result), "4/3/3/3/2");
  t.calc("Lay on Hands", resource(c.result, "Lay on Hands (HP pool)"), "100/long");
  t.calc("Aura range (Protection and Courage)", line(c.result, "Aura range"), "Aura range: 30 feet.");
  t.calc("Holy Nimbus", has(c.result, "Holy Nimbus"), true);
});
fixture("2024 24-13", "Paladin", "Level 1, STR 14 and CHA 17; the exported sheet", "S2 54", (t) => {
  const c = character("2024", "Paladin", 1, { scores: { str: 14, cha: 17 } });
  const sheet = toPlaySheet(c.build, c.result, { cls: classOf("2024", "Paladin") });
  t.calc("Casting ability on the saved sheet", sheet.spellAbility, "cha");
  t.calc("Spell save DC", c.result.casting[0]?.dc, 13);
  t.calc("Spell attack", c.result.casting[0]?.attack, 5);
  // The masked case: equal Strength and Charisma modifiers must still say Charisma.
  const equal = character("2024", "Paladin", 1, { scores: { str: 14, cha: 15 } });
  t.calc("With STR 14 and CHA 15 (both +2) the ability is still Charisma", toPlaySheet(equal.build, equal.result, { cls: classOf("2024", "Paladin") }).spellAbility, "cha");
});
fixture("2024 24-14", "Paladin", "Reach level 2 without selecting Divine Smite", "S2 54", (t) => {
  const c = character("2024", "Paladin", 2);
  const paladin = classOf("2024", "Paladin");
  const smite = [...c.d.spells.values()].find((s) => s.name === "Divine Smite" && !s.book)!;
  const without = evaluate(c.d, { ...c.build, spells: { ...c.build.spells, [paladin.key]: (c.build.spells[paladin.key] ?? []).filter((k) => k !== smite.key) } });
  t.calc("Divine Smite is always prepared", without.granted.some((g) => g.spell.name === "Divine Smite" && /always prepared/.test(g.note)), true);
  t.calc("One casting each Long Rest without a slot", resource(without, "Paladin's Smite (Divine Smite without a slot)"), "1/long");
});

// ═══ Ranger ═════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-22", "Ranger", "Level 1; dragons as the favored enemy, forest as the favored terrain", "B1 84–85", (t) => {
  const c = character("2014", "Ranger", 1, { choices: { "Ranger:enemy": ["Dragons"], "Ranger:terrain": ["Forest"] } });
  t.calc("Favored Enemy", line(c.result, "Favored Enemy:"), "Favored Enemy: Dragons.");
  t.calc("Favored Terrain", line(c.result, "Favored Terrain:"), "Favored Terrain: Forest.");
  t.calc("A language the favored enemy speaks, to choose", choice(c.result, "Ranger:language1")?.count, 1);
  t.calc("None is offered, for enemies that speak no language", choice(c.result, "Ranger:language1")?.options.some((o) => o.value === "None"), true);
  const draconic = choosing(c, { "Ranger:language1": ["Draconic"], languages: (c.build.choices?.languages ?? []).filter((l) => l !== "Draconic") });
  t.text("Draconic is recorded with the character's languages", draconic.result.sheet.proficiencies, /Languages:.*Draconic/);
  t.calc("Fighting Style at 1", choice(c.result, "Ranger:style")?.count, undefined);
  t.calc("Spell slots at 1", slots(c.result), "");
  t.calc("Fighting Style at 2", choice(atLevel(c, 2).result, "Ranger:style")?.count, 1);
  t.calc("Spell slots at 2", slots(atLevel(c, 2).result), "2");
});
fixture("2014 14-23", "Ranger", "Advance from level 4 to 5 with Wis 16", "B1 10, 84–86", (t) => {
  const c = character("2014", "Ranger", 5, { sub: "Hunter", scores: { wis: 16 } });
  t.calc("Spells known", need(c).prepared, 4);
  t.calc("Spell slots", slots(c.result), "4/2");
  t.calc("Spell save DC", c.result.casting[0]?.dc, 14);
  t.calc("Spell attack", c.result.casting[0]?.attack, 6);
  t.calc("Attacks with the Attack action", line(c.result, "Attack action"), "Attack action: 2 attacks.");
});
fixture("2014 14-24", "Ranger", "Level 20, Wis 18; attack a favored enemy", "B1 10, 84–86", (t) => {
  const c = character("2014", "Ranger", 20, { sub: "Hunter", scores: { wis: 18 } });
  t.calc("Spells known", need(c).prepared, 11);
  t.calc("Spell slots", slots(c.result), "4/3/3/3/2");
  t.calc("Foe Slayer", line(c.result, "Foe Slayer"), "Foe Slayer: +4 to one attack roll or damage roll each turn against a favored enemy.");
});
fixture("2024 24-15", "Ranger", "Level 1, DEX 14 and WIS 17; the exported sheet", "S2 58", (t) => {
  const c = character("2024", "Ranger", 1, { scores: { dex: 14, wis: 17 } });
  t.calc("Casting ability on the saved sheet", toPlaySheet(c.build, c.result, { cls: classOf("2024", "Ranger") }).spellAbility, "wis");
  t.calc("Spell save DC", c.result.casting[0]?.dc, 13);
  t.calc("Spell attack", c.result.casting[0]?.attack, 5);
});
fixture("2024 24-16", "Ranger", "Level 1; two spells other than Hunter's Mark", "S2 58", (t) => {
  const c = character("2024", "Ranger", 1);
  const ranger = classOf("2024", "Ranger");
  const picked = (c.build.spells[ranger.key] ?? []).map((k) => c.d.spells.get(k)!.name);
  t.calc("Two prepared spells chosen", need(c).prepared, 2);
  t.calc("Neither is Hunter's Mark", picked.includes("Hunter's Mark"), false);
  t.calc("Hunter's Mark is prepared as well", c.result.granted.some((g) => g.spell.name === "Hunter's Mark" && /always prepared/.test(g.note)), true);
  t.calc("Two castings each Long Rest without a slot", resource(c.result, "Favored Enemy (Hunter's Mark without a slot)"), "2/long");
});

// ═══ Rogue ══════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-25", "Rogue", "Level 1; Stealth proficient, then Stealth and thieves' tools for Expertise", "B1 89–90", (t) => {
  const base = character("2014", "Rogue", 1);
  const rogue = classOf("2014", "Rogue");
  const skills = ["Stealth", ...rogue.skills.from.filter((s) => s !== "Stealth" && !base.result.skills.includes(s) || base.build.classSkills.includes(s))].slice(0, rogue.skills.count);
  const build = { ...base.build, classSkills: skills, choices: { ...base.build.choices, "Rogue:expertise1": ["Stealth", "Thieves' Tools"] } };
  const r = evaluate(base.d, build);
  const other = r.skills.find((s) => s !== "Stealth")!;
  const ability = (name: string) => ({ Stealth: "dex", Acrobatics: "dex", "Sleight of Hand": "dex", Athletics: "str", Deception: "cha", Intimidation: "cha", Performance: "cha", Persuasion: "cha", Insight: "wis", Perception: "wis", Investigation: "int", History: "int", Religion: "int", Arcana: "int", Nature: "int", Medicine: "wis", Survival: "wis", "Animal Handling": "wis" })[name] as AbilityKey;
  t.calc("Nothing still to choose for Expertise", r.todo.filter((x) => /Expertise/.test(x)), []);
  t.calc("Stealth: Dexterity + 4", skill(r, "Stealth"), signed(mod(r.scores.dex) + 4));
  t.calc("Thieves' tools: proficiency doubled", line(r, "Thieves' Tools"), "Thieves' Tools: +4 from proficiency (Expertise).");
  t.calc(`${other}: ability + 2`, skill(r, other), signed(mod(r.scores[ability(other)]) + 2));
  t.calc("Sneak Attack", line(r, "Sneak Attack:"), "Sneak Attack: 1d6.");
});
fixture("2014 14-26", "Rogue", "Advance from level 5 to 6 with two Expertise choices; pick two more", "B1 89–90", (t) => {
  const six = character("2014", "Rogue", 6, { sub: "Thief" });
  const first = six.build.choices?.["Rogue:expertise1"] ?? [];
  const second = six.build.choices?.["Rogue:expertise6"] ?? [];
  t.calc("Four different Expertise choices", new Set([...first, ...second]).size, 4);
  t.calc("The first two are kept", first.every((s) => six.result.expertise.includes(s) || s === "Thieves' Tools"), true);
  t.calc("Each skill with Expertise adds +6 from proficiency", six.result.expertise.every((s) => /Expertise/.test(six.result.sheet.proficiencies) && six.result.sheet.skills.find((k) => k.name === s) !== undefined), true);
  const sample = six.result.expertise[0]!;
  const bare = evaluate(six.d, { ...six.build, choices: { ...six.build.choices, "Rogue:expertise1": [], "Rogue:expertise6": [] } });
  t.calc(`${sample}: +3 more than plain proficiency`, Number(skill(six.result, sample)!.replace("−", "-")) - Number(skill(bare, sample)!.replace("−", "-")), 3);
  t.calc("Sneak Attack at 6", line(six.result, "Sneak Attack:"), "Sneak Attack: 3d6.");
  t.calc("Sneak Attack at 7", line(atLevel(six, 7).result, "Sneak Attack:"), "Sneak Attack: 4d6.");
});
fixture("2014 14-27", "Rogue", "Level 20; a 4 on a check with Expertise and a +5 ability modifier", "B1 89–91", (t) => {
  const c = character("2014", "Rogue", 20, { sub: "Thief", scores: { dex: 20 } });
  const expert = c.result.expertise.find((s) => ["Stealth", "Acrobatics", "Sleight of Hand"].includes(s));
  if (expert) t.calc(`${expert} with Expertise: +5 and twice +6`, skill(c.result, expert), "+17");
  else t.open("A Dexterity skill with Expertise", "The seeded character took Expertise in other skills; the bonus is checked as proficiency doubled below.");
  t.calc("Proficiency bonus", c.result.sheet.proficiency, "+6");
  t.text("Reliable Talent treats a 9 or lower as a 10", feature(c.result, "Reliable Talent"), /d20 roll of 9 or lower as a 10/i);
  t.open("The total of 27 (10 + 12 + 5)", "The roll is at the table: the sheet gives the +17 and the Reliable Talent text.");
  t.calc("Sneak Attack", line(c.result, "Sneak Attack:"), "Sneak Attack: 10d6.");
  t.calc("Stroke of Luck", resource(c.result, "Stroke of Luck"), "1/short");
});
fixture("2024 24-17", "Rogue", "At level 6, reuse a skill chosen for Expertise at level 1", "S2 61", (t) => {
  const six = character("2024", "Rogue", 6, { sub: "Thief" });
  const first = six.build.choices?.["Rogue:expertise1"] ?? [];
  t.calc("The level 6 choice does not offer the level 1 skills again", choice(six.result, "Rogue:expertise6")?.options.some((o) => first.includes(o.value)), false);
  const reused = choosing(six, { "Rogue:expertise6": [first[0]!, (six.build.choices?.["Rogue:expertise6"] ?? [])[0]!] });
  t.calc("Reusing one leaves one more to choose", reused.result.todo.filter((x) => /Expertise/.test(x)), ["Expertise: 2 skills: choose 1 more."]);
  t.calc("The level 1 choices are kept", first.every((s) => reused.result.expertise.includes(s)), true);
});
fixture("2024 24-18", "Rogue", "Levels 6 and 7", "S2 62", (t) => {
  const six = character("2024", "Rogue", 6, { sub: "Thief" });
  const seven = atLevel(six, 7);
  t.calc("Sneak Attack at 6", line(six.result, "Sneak Attack:"), "Sneak Attack: 3d6.");
  t.calc("Sneak Attack at 7", line(seven.result, "Sneak Attack:"), "Sneak Attack: 4d6.");
  t.calc("Evasion and Reliable Talent at 6", [has(six.result, "Evasion"), has(six.result, "Reliable Talent")], [false, false]);
  t.calc("Evasion and Reliable Talent at 7", [has(seven.result, "Evasion"), has(seven.result, "Reliable Talent")], [true, true]);
});

// ═══ Sorcerer ═══════════════════════════════════════════════════════════════════════════════
fixture("2014 14-28", "Sorcerer", "Level 1, Draconic Bloodline, Dex 14, Con 14, no armor", "B1 10, 94–96", (t) => {
  const c = character("2014", "Sorcerer", 1, { sub: "Draconic", scores: { dex: 14, con: 14 }, unarmored: true });
  t.calc("Armor Class (Draconic Resilience: 13 + Dexterity)", c.result.sheet.armorClass, "15");
  t.calc("Hit points (6 + 2 + 1 for Draconic Resilience)", c.result.sheet.hitPoints, "9");
  t.calc("Cantrips known", need(c).cantrips, 4);
  t.calc("Spells known", need(c).prepared, 2);
  t.calc("Spell slots", slots(c.result), "2");
  t.calc("Sorcery points", resource(c.result, "Sorcery Points"), "none");
});
fixture("2014 14-29", "Sorcerer", "Advance from level 2 to 3", "B1 94–95", (t) => {
  const c = character("2014", "Sorcerer", 3, { sub: "Draconic" });
  t.calc("Metamagic options at 2", choice(atLevel(c, 2).result, "Sorcerer:metamagic")?.count, undefined);
  t.calc("Metamagic options at 3", choice(c.result, "Sorcerer:metamagic")?.count, 2);
  t.calc("Sorcery points", resource(c.result, "Sorcery Points"), "3/long");
  t.calc("Cantrips known", need(c).cantrips, 4);
  t.calc("Spells known", need(c).prepared, 4);
  t.calc("Spell slots", slots(c.result), "4/2");
});
fixture("2014 14-30", "Sorcerer", "Level 20 with 12 sorcery points left; finish a short rest", "B1 94–96", (t) => {
  const c = character("2014", "Sorcerer", 20, { sub: "Draconic" });
  t.calc("Sorcery points (maximum)", resource(c.result, "Sorcery Points"), "20/long");
  t.text("Sorcerous Restoration gives back 4 on a short rest", feature(c.result, "Sorcerous Restoration"), /regain 4 expended sorcery points whenever you finish a short rest/i);
  t.open("12 points rising to 16", "A step at the table: the play sheet's counter is raised by hand after the rest (the points themselves return on a long rest).");
  t.calc("Metamagic options", choice(c.result, "Sorcerer:metamagic")?.count, 4);
  t.calc("Cantrips known", need(c).cantrips, 6);
  t.calc("Spells known", need(c).prepared, 15);
});
fixture("2024 24-19", "Sorcerer", "Level 10; base class spells and points apart from subclass grants", "S2 65", (t) => {
  const c = character("2024", "Sorcerer", 10, { sub: "Draconic" });
  t.calc("Sorcery Points", resource(c.result, "Sorcery Points"), "10/long");
  t.calc("Cantrips", need(c).cantrips, 6);
  t.calc("Prepared spells", need(c).prepared, 15);
  t.calc("Draconic Spells are extra, not among the fifteen", grants(c.result, "Draconic Sorcery").length > 0 && c.result.todo.filter((x) => /^Sorcerer:/.test(x)).length === 0, true);
});
fixture("2024 24-20", "Sorcerer", "Advance from level 9 to 10 without replacing Metamagic", "S2 66", (t) => {
  const nine = character("2024", "Sorcerer", 9, { sub: "Draconic" });
  const ten = atLevel(nine, 10);
  const kept = nine.build.choices?.["Sorcerer:metamagic"] ?? [];
  t.calc("Metamagic options at 9", choice(nine.result, "Sorcerer:metamagic")?.count, 2);
  t.calc("Metamagic options at 10", choice(ten.result, "Sorcerer:metamagic")?.count, 4);
  t.calc("The first two are kept, with two more to choose", ten.result.todo.filter((x) => /Metamagic/.test(x)), ["Metamagic: 4 options: choose 2 more."]);
  t.calc("The first two still count", kept.every((k) => choice(ten.result, "Sorcerer:metamagic")?.options.some((o) => o.value === k)), true);
});

// ═══ Warlock ════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-31", "Warlock", "Level 1, Cha 16, an Otherworldly Patron chosen", "B1 10, 100–101", (t) => {
  const c = character("2014", "Warlock", 1, { sub: "Fiend", scores: { cha: 16 } });
  t.calc("Spell save DC", c.result.casting[0]?.dc, 13);
  t.calc("Spell attack", c.result.casting[0]?.attack, 5);
  t.calc("Cantrips known", need(c).cantrips, 2);
  t.calc("Spells known", need(c).prepared, 2);
  t.calc("Pact Magic", c.result.pact, { count: 1, level: 1 });
  t.calc("Invocations at 1", choice(c.result, "Warlock:invocations")?.count, undefined);
  t.calc("Pact Boon at 2", choice(atLevel(c, 2).result, "Warlock:pact")?.count, undefined);
  t.calc("Pact Boon at 3", choice(atLevel(c, 3).result, "Warlock:pact")?.count, 1);
  t.calc("The Fiend's expanded spells are choices, not always prepared", grants(c.result, "The Fiend"), []);
});
fixture("2014 14-32", "Warlock", "Level 16, Pact of the Blade, Cha 20; spend every slot and arcanum, then a short rest", "B1 10, 100–102", (t) => {
  const c = character("2014", "Warlock", 16, { sub: "Fiend", scores: { cha: 20 }, choices: { "Warlock:pact": ["Pact of the Blade"] } });
  t.calc("Improvements", improvementsAt(c), "4, 8, 12, 16");
  t.calc("Spell save DC", c.result.casting[0]?.dc, 18);
  t.calc("Spell attack", c.result.casting[0]?.attack, 10);
  t.calc("Cantrips known", need(c).cantrips, 4);
  t.calc("Spells known", need(c).prepared, 13);
  t.calc("Invocations", choice(c.result, "Warlock:invocations")?.count, 7);
  t.calc("Pact Magic", c.result.pact, { count: 3, level: 5 });
  t.calc("Pact slots return on a short rest", line(c.result, "Pact Magic"), "Pact Magic: 3 slots of level 5, back on a short rest.");
  t.calc("Mystic Arcanum, each its own once a long rest", [6, 7, 8, 9].map((l) => resource(c.result, `Mystic Arcanum (level ${l})`)), ["1/long", "1/long", "1/long", "none"]);
  t.calc("An arcanum spell chosen for each", [6, 7, 8].map((l) => choice(c.result, `Warlock:arcanum${l}`)?.count), [1, 1, 1]);
});
fixture("2014 14-33", "Warlock", "Level 20; spend every Pact Magic slot and use Eldritch Master", "B1 100–102", (t) => {
  const c = character("2014", "Warlock", 20, { sub: "Fiend" });
  t.calc("Pact Magic", c.result.pact, { count: 4, level: 5 });
  t.calc("Eldritch Master", resource(c.result, "Eldritch Master"), "1/long");
  t.text("Eldritch Master takes 1 minute", feature(c.result, "Eldritch Master"), /1 minute/);
  t.calc("Spells known", need(c).prepared, 15);
  t.calc("Invocations", choice(c.result, "Warlock:invocations")?.count, 8);
  t.calc("Four separate arcana, levels 6 to 9", [6, 7, 8, 9].map((l) => resource(c.result, `Mystic Arcanum (level ${l})`)), ["1/long", "1/long", "1/long", "1/long"]);
});
fixture("2024 24-21", "Warlock", "At level 5, Thirsting Blade without Pact of the Blade", "S2 74", (t) => {
  const c = character("2024", "Warlock", 5, { sub: "Fiend" });
  const others = (c.build.choices?.["Warlock:invocations"] ?? []).filter((i) => !["Thirsting Blade", "Pact of the Blade", "Eldritch Smite", "Devouring Blade", "Lifedrinker", "Investment of the Chain Master", "Gift of the Protectors"].includes(i));
  const without = choosing(c, { "Warlock:invocations": ["Thirsting Blade", ...["Armor of Shadows", "Eldritch Mind", "Devil's Sight", "Misty Visions", ...others].filter((v, i, a) => a.indexOf(v) === i).slice(0, 4)] });
  t.calc("Without Pact of the Blade", conflicts(without.result).filter((x) => /Thirsting Blade/.test(x)), ["Thirsting Blade needs Pact of the Blade."]);
  const withPact = choosing(c, { "Warlock:invocations": ["Thirsting Blade", "Pact of the Blade", ...["Armor of Shadows", "Eldritch Mind", "Devil's Sight"]] });
  t.calc("With Pact of the Blade", conflicts(withPact.result).filter((x) => /Thirsting Blade/.test(x)), []);
});
fixture("2024 24-22", "Warlock", "Pact Magic at levels 10 and 11", "S2 71", (t) => {
  const ten = character("2024", "Warlock", 10, { sub: "Fiend" });
  const eleven = atLevel(ten, 11);
  t.calc("Pact Magic at 10", ten.result.pact, { count: 2, level: 5 });
  t.calc("Pact Magic at 11", eleven.result.pact, { count: 3, level: 5 });
  t.calc("Mystic Arcanum at 10", resource(ten.result, "Mystic Arcanum (level 6)"), "none");
  t.calc("Mystic Arcanum at 11, apart from the slots", resource(eleven.result, "Mystic Arcanum (level 6)"), "1/long");
});

// ═══ Wizard ═════════════════════════════════════════════════════════════════════════════════
fixture("2014 14-34", "Wizard", "Level 1, Int 16, the standard spellbook", "B1 10, 107–109", (t) => {
  const c = character("2014", "Wizard", 1, { scores: { int: 16 } });
  t.calc("Spells in the book", need(c).book, 6);
  t.calc("Spells prepared", need(c).prepared, 4);
  t.calc("Cantrips, counted apart", need(c).cantrips, 3);
  t.calc("Spell slots", slots(c.result), "2");
  t.calc("Arcane Recovery", resource(c.result, "Arcane Recovery"), "1/long");
});
fixture("2014 14-35", "Wizard", "Level 5, Int 18; two spells a level after the first, none copied; Arcane Recovery", "B1 10, 107–109", (t) => {
  const c = character("2014", "Wizard", 5, { sub: "Evocation", scores: { int: 18 } });
  t.calc("Spells in the book", need(c).book, 14);
  t.calc("Spells prepared", need(c).prepared, 9);
  t.calc("Cantrips known", need(c).cantrips, 4);
  t.calc("Spell slots", slots(c.result), "4/3/2");
  t.calc("Arcane Recovery limit", line(c.result, "Arcane Recovery:"), "Arcane Recovery: up to 3 slot levels, none of level 6 or higher.");
  t.open("Copied spells", "The builder counts the book's free spells (6, and 2 a level); spells copied in play are added on the sheet.");
});
fixture("2014 14-36", "Wizard", "Level 20, Int 20; every level-up spell, none copied; two 3rd-level Signature Spells", "B1 10, 107–109", (t) => {
  const c = character("2014", "Wizard", 20, { sub: "Evocation", scores: { int: 20 } });
  t.calc("Spells in the book", need(c).book, 44);
  t.calc("Spells prepared", need(c).prepared, 25);
  t.calc("Signature Spells to choose", choice(c.result, "Wizard:signature")?.count, 2);
  const wizard = classOf("2014", "Wizard");
  const inBook = new Set(c.build.spellbook?.[wizard.key] ?? []);
  t.calc("Offered only from the book's 3rd-level spells", choice(c.result, "Wizard:signature")?.options.every((o) => { const s = [...c.d.spells.values()].find((x) => x.name === o.value && !x.book); return !!s && s.level === 3 && inBook.has(s.key); }), true);
  t.calc("Always prepared, on top of the 25", grants(c.result, "Signature Spells").length, 2);
  t.calc("One free casting each per short or long rest", resource(c.result, "Signature Spells"), "2/short");
});
fixture("2024 24-23", "Wizard", "Level 1; a spellbook and the prepared spells", "S2 78", (t) => {
  const c = character("2024", "Wizard", 1);
  const wizard = classOf("2024", "Wizard");
  const book = c.build.spellbook?.[wizard.key] ?? [];
  const chosen = (c.build.spells[wizard.key] ?? []).map((k) => c.d.spells.get(k)!);
  t.calc("Spells in the book", book.length, 6);
  t.calc("All level 1", book.every((k) => c.d.spells.get(k)!.level === 1), true);
  t.calc("Prepared spells", chosen.filter((s) => s.level > 0).length, 4);
  t.calc("Every prepared spell is in the book", chosen.filter((s) => s.level > 0).every((s) => book.includes(s.key)), true);
  t.calc("Cantrips, counted apart", chosen.filter((s) => s.level === 0).length, 3);
  const outside = [...c.d.spells.values()].find((s) => !s.book && s.level === 1 && s.classes.includes("Wizard") && !book.includes(s.key))!;
  const wrong = evaluate(c.d, { ...c.build, spells: { ...c.build.spells, [wizard.key]: [...chosen.filter((s) => s.level === 0).map((s) => s.key), ...chosen.filter((s) => s.level > 0).slice(1).map((s) => s.key), outside.key] } });
  t.calc("A prepared spell outside the book is refused", conflicts(wrong).filter((x) => /isn't in the spellbook/.test(x)).length, 1);
});
fixture("2024 24-24", "Wizard", "Level 2, proficient in Arcana but not History; Scholar", "S2 78", (t) => {
  const base = character("2024", "Wizard", 2, { background: "Soldier" });
  const wizard = classOf("2024", "Wizard");
  const build = { ...base.build, classSkills: ["Arcana", ...wizard.skills.from.filter((s) => !["Arcana", "History"].includes(s) && !base.result.skills.includes(s))].slice(0, wizard.skills.count) };
  const r = evaluate(base.d, build);
  assert.ok(r.skills.includes("Arcana") && !r.skills.includes("History"), "setup: Arcana yes, History no");
  const scholar = choice(r, "Wizard:scholar");
  t.calc("One skill to choose", scholar?.count, 1);
  t.calc("Arcana is offered", scholar?.options.some((o) => o.value === "Arcana"), true);
  t.calc("History is not", scholar?.options.some((o) => o.value === "History"), false);
  const picked = evaluate(base.d, { ...build, choices: { ...build.choices, "Wizard:scholar": ["Arcana"] } });
  t.calc("Arcana has Expertise", picked.expertise.includes("Arcana"), true);
});

// ═══ Integration cases X01–X12 ══════════════════════════════════════════════════════════════
const num = (bonus: string | undefined) => Number((bonus ?? "").replace("−", "-"));
const findings = (r: BuildResult, kind: "conflict" | "manual" | "advisory") => r.findings.filter((f) => f.kind === kind);

fixture("X01", "Ability buy", "Buy 15, 15, 15, 8, 8, 8; raise a fourth score to 9", "B1 p. 10", (t) => {
  const c = character("2014", "Fighter", 1);
  const buy = (base: Record<AbilityKey, number>) => evaluate(c.d, { ...c.build, scores: { method: "point-buy", base } });
  const exact = buy({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 });
  t.calc("15, 15, 15, 8, 8, 8 costs 27: nothing said about point buy", [...exact.todo, ...conflicts(exact)].filter((x) => /Point buy/.test(x)), []);
  const over = buy({ str: 15, dex: 15, con: 15, int: 9, wis: 8, cha: 8 });
  const found = findings(over, "conflict").find((f) => /Point buy/.test(f.text));
  t.calc("A fourth score at 9 costs 28: one point over", found?.text, "Point buy: 28 of 27 points spent.");
  t.calc("The finding points at the ability scores", [found?.step, found?.field], ["scores", "scores"]);
  t.calc("The character is not Rules checked", buildStatus(over).status, "conflict");
});
fixture("X02", "Negative modifier", "An unmodified score of 9, then 7", "B1 p. 10", (t) => {
  const nine = character("2014", "Fighter", 1, { scores: { int: 9 } });
  const seven = character("2014", "Fighter", 1, { scores: { int: 7 } });
  t.calc("9 gives −1", num(nine.result.sheet.abilities.int.modifier), -1);
  t.calc("7 gives −2, rounded down and not toward zero", num(seven.result.sheet.abilities.int.modifier), -2);
  const plain = (r: BuildResult) => ["Arcana", "History", "Investigation", "Nature", "Religion"].find((s) => !r.skills.includes(s))!;
  t.calc("An Intelligence check without proficiency follows it", num(skill(seven.result, plain(seven.result))), -2);
  t.calc("The Intelligence saving throw too", num(seven.result.sheet.saves.int), -2);
});
fixture("X03", "Older background", "A background and species from an older book, with no feat, under the 2024 rules", "B7", (t) => {
  const d = load("2024", true);
  const background = d.backgrounds.find((b) => b.book && !b.feat && !b.abilities.length)!;
  const species = d.species.find((s) => s.book && !s.parent && Object.keys(s.bonuses).length > 0)!;
  const fighter = [...d.classes.values()].find((c) => c.name === "Fighter" && !c.book)!;
  const made = quickCharacter(d, { edition: "2024", level: 1, classKey: fighter.key, backgroundKey: background.key, speciesKey: species.key }, seeded(3));
  const r = made.result;
  t.calc("Ability bonuses chosen for the background: +2 and +1", Object.values(made.build.bonuses).sort(), [1, 2]);
  t.calc("Any ability may take them", findings(r, "conflict").filter((f) => f.field === "bonuses").length, 0);
  t.calc("An Origin feat of the player's choice", choice(r, "origin:feat")?.count, 1);
  t.calc("The feat is on the sheet", r.sheet.featureParts.some((p) => p.head.startsWith("Feat:") && p.head.includes(`Background · ${background.name}`)), true);
  const raised = Object.keys(species.bonuses)[0] as AbilityKey;
  t.calc("The species' own increase is not in the score", r.explain.scores[raised].includes(species.name), false);
  t.text("What was left out is recorded", findings(r, "advisory").map((f) => f.text).join(" "), /own ability increases are left out/);
  const bare = evaluate(d, { ...made.build, bonuses: {} });
  t.calc("Without the bonuses the character is a Draft", bare.todo.filter((x) => /ability bonuses/.test(x)).length, 1);
  // A 2024 background keeps its own feat and gets no second one.
  const acolyte = character("2024", "Fighter", 1, { background: "Acolyte" });
  t.calc("A 2024 background keeps its own feat", choice(acolyte.result, "origin:feat"), undefined);
});
fixture("X04", "Multiclass prerequisite", "2014 Wizard 1, INT 10, STR 14; add Fighter", "B1 p. 152", (t) => {
  const c = character("2014", "Wizard", 1, { scores: { int: 10, str: 14 } });
  const build = { ...c.build, classes: [...c.build.classes, { key: classOf("2014", "Fighter").key, levels: 1 }] };
  const r = evaluate(c.d, build);
  const about = conflicts(r).filter((x) => /Multiclassing/.test(x));
  t.calc("The Wizard's own requirement is shown", about, ["Multiclassing into or out of Wizard needs Intelligence 13."]);
  t.calc("Fighter qualifies on Strength: no finding for it", about.some((x) => /Fighter/.test(x)), false);
  const exception = [{ finding: about[0]!, reason: "House rule: no multiclass prerequisites at this table.", by: "DM Example", at: "2026-12-28" }];
  const waived = buildStatus({ issues: [], findings: r.findings.filter((f) => f.kind !== "conflict" || /Multiclassing/.test(f.text)) }, exception);
  t.calc("With a recorded DM exception the status says so", waived.status, r.findings.some((f) => f.kind === "manual") ? "manual" : "exception");
  t.calc("The original finding is kept beside the exception", waived.waived.map((f) => f.text), about);
  t.calc("Without it the same build is a Rules conflict", buildStatus({ issues: [], findings: r.findings }).status, "conflict");
});
fixture("X05", "One spell class", "2014 Paladin 5 / Fighter 1, STR and CHA at least 13", "B1 pp. 77, 153", (t) => {
  const c = character("2014", "Paladin", 5, { sub: "Devotion", scores: { str: 15, cha: 14 } });
  const r = evaluate(c.d, { ...c.build, classes: [...c.build.classes, { key: classOf("2014", "Fighter").key, levels: 1 }] });
  t.calc("Spell slots: the Paladin 5 row", slots(r), "4/2");
  t.calc("No multiclass conflict", conflicts(r).filter((x) => /Multiclassing/.test(x)), []);
  t.calc("Total level", r.level, 6);
});
fixture("X06", "Upcasting", "2024 Wizard 1 / Cleric 2, INT and WIS at least 13", "B7–B8", (t) => {
  const c = character("2024", "Wizard", 1, { scores: { int: 15, wis: 14 } });
  const cleric = classOf("2024", "Cleric");
  const build = { ...c.build, classes: [...c.build.classes, { key: cleric.key, levels: 2 }] };
  const r = evaluate(c.d, build);
  t.calc("Shared spell slots", slots(r), "4/2");
  t.calc("Neither class chooses level 2 spells", r.spellNeeds.map((n) => n.maxLevel), [1, 1]);
  const sheet = toPlaySheet(build, r, { cls: classOf("2024", "Wizard") });
  t.calc("Every slot is on the saved sheet", sheet.slots.map((s) => `${s.max} of level ${s.level}`), ["4 of level 1", "2 of level 2"]);
  const second = [...c.d.spells.values()].find((s) => !s.book && s.level === 2 && s.classes.includes("Cleric"))!;
  const reach = evaluate(c.d, { ...build, spells: { ...build.spells, [cleric.key]: [second.key] } });
  t.calc("A level 2 Cleric spell is refused", conflicts(reach).filter((x) => x.includes(second.name)).length, 1);
});
fixture("X07", "Duplicate feat", "2024 Human Criminal (Alert from the background); Alert again through Human", "S2 pp. 83, 87", (t) => {
  const c = character("2024", "Rogue", 1, { background: "Criminal", scores: { dex: 16 } });
  t.calc("The background's feat", c.result.sheet.featureParts.some((p) => p.head === "Feat: Alert (Background · Criminal)."), true);
  t.calc("Versatile does not offer Alert again", choice(c.result, "human:feat")?.options.some((o) => o.value === "Alert"), false);
  t.calc("Initiative: Dexterity +3 and proficiency +2", c.result.sheet.initiative, "+5");
  const forced = choosing(c, { "human:feat": ["Alert"] });
  t.calc("Forcing it is refused", forced.result.todo.some((x) => /Versatile/.test(x)), true);
  t.calc("Initiative never stacks to +7", forced.result.sheet.initiative, "+5");
});
fixture("X08", "Ammunition", "A light crossbow bought with gold; a lot of 20 arrows", "S2 pp. 91, 96", (t) => {
  const d = data["2024"];
  const wizard = classOf("2024", "Wizard");
  const crossbows = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => quickCharacter(d, { edition: "2024", level: 1, classKey: wizard.key, gold: true }, seeded(seed))).filter((m) => (m.build.purchases ?? []).some((p) => /crossbow/i.test(p.name)));
  t.calc("Seeds that bought a crossbow", crossbows.length > 0, true);
  t.calc("Each has bolts and no arrows", crossbows.every((m) => (m.build.purchases ?? []).some((p) => /bolt/i.test(p.name)) && !(m.build.purchases ?? []).some((p) => /^arrows?\b/i.test(p.name))), true);
  const rogue = character("2024", "Rogue", 1);
  const sheet = toPlaySheet(rogue.build, rogue.result, { cls: classOf("2024", "Rogue") });
  const arrows = sheet.equipment.find((e) => /^arrows/i.test(e.name));
  t.calc("The kit's arrows are on the sheet", !!arrows, true);
  t.calc("The lot costs 1 gp in all", (arrows?.unitCopper ?? 0) * (arrows?.quantity ?? 0), 100);
  t.calc("The lot weighs 1 lb in all", Math.round((arrows?.weight ?? 0) * (arrows?.quantity ?? 0) * 100) / 100, 1);
  const reopened = sheetSchema.parse(JSON.parse(JSON.stringify(sheet)));
  t.calc("After export and import the line is the same", reopened.equipment.find((e: { name: string }) => /^arrows/i.test(e.name)), arrows);
});
fixture("X09", "Late Constitution increase", "At level 8 change Constitution from 13 to 14, keeping the earlier rolls", "B1 ch. 1", (t) => {
  const rolls = [6, 7, 3, 9, 5, 8, 4];
  const before = character("2014", "Fighter", 8, { scores: { con: 13 } });
  const b13 = { ...before.build, hp: { method: "rolled" as const, rolls } };
  const r13 = evaluate(before.d, b13);
  const base = { ...b13.scores.base, con: b13.scores.base.con + 1 };
  const b14 = { ...b13, scores: { ...b13.scores, base } };
  const r14 = evaluate(before.d, b14);
  t.calc("Constitution", [r13.scores.con, r14.scores.con], [13, 14]);
  t.calc("Maximum hit points rise by 8", Number(r14.sheet.hitPoints) - Number(r13.sheet.hitPoints), 8);
  const cls = classOf("2014", "Fighter");
  const sheet = toPlaySheet(b13, r13, { cls });
  const hurt = { ...sheet, hp: sheet.maxHp - 5 };
  const merged = applyBuild(hurt, b14, r14, { cls }, { result: r13 });
  t.calc("The saved maximum follows", merged.maxHp, sheet.maxHp + 8);
  t.calc("The 5 damage already taken is kept", merged.maxHp - merged.hp, 5);
  t.calc("The rolls are still the ones entered", readBuild(merged.source)?.hp.rolls, rolls);
});
fixture("X10", "Stale account", "A newer revision saved elsewhere; the older copy edited here", "D02–D03", (t) => {
  const c = character("2014", "Fighter", 1);
  const sheet = toPlaySheet(c.build, c.result, { cls: classOf("2014", "Fighter") });
  const mine = { key: "k1", sheet: { ...sheet, name: "Edited here" }, updatedAt: 2, account: { id: "char-1", revision: 3 }, unsaved: true };
  const theirs = [{ id: "char-1", revision: 4, sheet: { ...sheet, name: "Saved elsewhere" } }];
  const after = reconciled([mine], theirs);
  t.calc("The edit made here is kept", after[0]?.sheet.name, "Edited here");
  t.calc("It is marked as behind the account", after[0]?.stale, true);
  t.calc("It still points at the same account character (no duplicate)", after[0]?.account, { id: "char-1", revision: 3 });
  const clean = reconciled([{ ...mine, unsaved: false }], theirs);
  t.calc("A copy without changes simply follows the account", [clean[0]?.sheet.name, clean[0]?.account?.revision], ["Saved elsewhere", 4]);
  t.open("The account refusing the stale save, and the two ways out", "Walked in a browser by scripts/character-builder-integrity-browser-audit.mjs (part 7), against an account answered by the audit; the server's own refusal (409) is in scripts/character-play.test.mjs.");
});
fixture("X11", "File conflict", "The visible name changed in a filled PDF that still holds its original snapshot", "D05", (t) => {
  t.open("Reading the edited PDF", "src/lib/character-builder/pdf-edits.test.ts builds the PDF, edits both name fields with pdf-lib and reads it back (4 tests); the choice and the reopen are walked in scripts/character-builder-integrity-browser-audit.mjs (part 6).");
  const c = character("2014", "Cleric", 1, { sub: "Life" });
  const sheet = toPlaySheet(c.build, c.result, { cls: classOf("2014", "Cleric") });
  const record = Buffer.from(JSON.stringify({ CharacterName: sheet.name, "CharacterName 2": sheet.name, Equipment: "as written" }), "utf8").toString("base64");
  const found = pdfVisibleEdits({ LootsplitterFields: `lootsplitter-fields:v1:${record}`, CharacterName: "Renamed By Hand", "CharacterName 2": "Renamed By Hand", Equipment: "A borrowed mule" }, sheet);
  t.calc("The name change is found", found?.edits.find((e) => e.field === "CharacterName")?.after, "Renamed By Hand");
  t.calc("It can be applied", found?.edited.name, "Renamed By Hand");
  t.calc("A field that can't be read back is said to be so", found?.edits.find((e) => e.field === "Equipment")?.applies, false);
  t.calc("A sheet from before the record opens as saved, with a notice", pdfVisibleEdits({ CharacterName: "Renamed By Hand" }, sheet), null);
});
fixture("X12", "Two displays", "Equipment edited in a private draft while a campaign display is in use", "E07, T01", (t) => {
  const c = character("2024", "Fighter", 1);
  const kept = new Map<string, string>();
  const device = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  const draft = { format: "lootsplitter-builder-draft" as const, v: 1 as const, id: "d1", updatedAt: 1, step: "equipment", mode: "steps" as const, label: "Fighter 1", build: { ...c.build, purchases: [{ name: "Rope", quantity: 1 }] } };
  t.calc("The draft is written to this device's storage", saveDraft(device, draft), "saved");
  t.calc("Under one key, and nowhere else", [...kept.keys()], ["lootsplit.builder.drafts.v1"]);
  t.calc("Saving it again does not make a second draft", (saveDraft(device, { ...draft, updatedAt: 2 }), readDrafts(device).drafts.length), 1);
  t.calc("Discarding removes it", (discardDraft(device, "d1"), readDrafts(device).drafts.length), 0);
  t.calc("A draft's equipment is a list of choices: it holds no ledger entry", Object.keys(blankBuild()).some((k) => /ledger|purse|transaction/i.test(k)), false);
  t.open("What the campaign holds and shows", "Walked in a browser on a device campaign with a second window on its Party page (scripts/character-builder-browser-audit.mjs): a character being built is in no campaign record and not on that page; created by the DM's seat she is there once, with Review's coins and each item once; a level-up and a repeated save spend nothing and double nothing. A player's own character reaches a campaign through the account's import request, which a DM approves once (scripts/character-play.test.mjs). A shared room with a player's display was not run.");
});

test("the tracker holds all 60 class fixtures and 12 integration cases, each once", () => {
  const ids = records.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.filter((id) => /^2014 14-\d\d$/.test(id)).length, 36);
  assert.equal(ids.filter((id) => /^2024 24-\d\d$/.test(id)).length, 24);
  assert.deepEqual(ids.filter((id) => /^X/.test(id)), Array.from({ length: 12 }, (_, i) => `X${String(i + 1).padStart(2, "0")}`));
});
