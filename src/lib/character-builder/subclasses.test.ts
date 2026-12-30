// More than one subclass a class (owner, 2026-12-29: "Only 1 subclass is available for each
// class."): the third-party books' subclasses with the 2024 classes too, and a subclass the
// player names and writes. The System Reference Documents hold one subclass a class; that count
// is written out here, not read back from the engine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { changeClass, changeEdition } from "./changes.ts";
import { buildDataFor, quickCharacter, seeded } from "./generator.ts";
import { builderDataFrom } from "./load.ts";
import { readBuild, toPlaySheet } from "./play-sheet.ts";
import { OWN_SUBCLASS_NAME_MAX, OWN_SUBCLASS_TEXT_MAX, buildSheet, buildStatus, ownSubclassKey, upgradeBuild, type CharacterBuild } from "./rules.ts";

type Edition = "2024" | "2014";
type Row = Record<string, unknown>;
const rows = (file: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${file}.json`, import.meta.url), "utf8")) as { rows: Row[] }).rows;
const load = (edition: Edition, thirdParty: boolean) => {
  const of = (k: string) => [...rows(`${k}-srd-${edition}`), ...(thirdParty ? rows(`${k}-third-party`) : [])];
  return builderDataFrom({ classes: of("classes"), species: of("species"), backgrounds: of("backgrounds"), feats: of("feats"), spells: of("spells"), items: rows(`items-srd-${edition}`) });
};
const srdOnly = { "2024": load("2024", false), "2014": load("2014", false) };
const withBooks = { "2024": load("2024", true), "2014": load("2014", true) };
const CLASSES = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"];
const classOf = (data: typeof srdOnly["2024"], name: string) => [...data.classes.values()].find((c) => c.name === name && !c.book)!;
const subsOf = (data: typeof srdOnly["2024"], classKey: string) => [...data.subclasses.values()].filter((s) => s.classKey === classKey);
/** A legal SRD character of that class and level, to change the subclass of. */
const made = (edition: Edition, name: string, level: number) => {
  const d = srdOnly[edition];
  return quickCharacter(d, { edition, level, classKey: classOf(d, name).key }, seeded(7)).build;
};
const sheetOf = (build: CharacterBuild, data: typeof srdOnly["2024"]) => buildSheet(build, buildDataFor(build, data));

test("the SRDs alone give each class one subclass; the third-party books add to all twelve under either rules", () => {
  for (const edition of ["2024", "2014"] as const)
    for (const name of CLASSES) {
      assert.equal(subsOf(srdOnly[edition], classOf(srdOnly[edition], name).key).length, 1, `${edition} ${name}, SRD only`);
      const more = subsOf(withBooks[edition], classOf(withBooks[edition], name).key);
      assert.ok(more.length >= 6, `${edition} ${name} with the books: ${more.length}`);
      // The class's own SRD subclass is still there, first-party and unmarked.
      assert.equal(more.filter((s) => !s.book).length, 1, `${edition} ${name}: the SRD's own subclass`);
    }
});

test("a book's subclass written for a 2014 class joins the 2024 class of that name and says so; under the 2014 rules it is as its book gave it", () => {
  // The same 96 subclasses (the third-party file, counted from its rows), under both rules.
  const written = rows("classes-third-party").filter((r) => String((r.subclass_of as { key?: string } | undefined)?.key ?? "").startsWith("srd_"));
  assert.equal(written.length, 96);
  for (const row of written) {
    const parent = String((row.subclass_of as { key: string }).key);
    const older = withBooks["2014"].subclasses.get(String(row.key))!;
    assert.equal(older.classKey, parent, `${row.name} under the 2014 rules`);
    assert.equal(older.writtenFor, undefined);
    const newer = withBooks["2024"].subclasses.get(String(row.key))!;
    assert.equal(newer.classKey, parent.replace(/^srd_/, "srd-2024_"), `${row.name} under the 2024 rules`);
    assert.equal(newer.writtenFor, "2014");
    assert.ok(newer.book, `${row.name} names its book`);
  }
  // A subclass whose class is loaded is never moved: the 2024 SRD's own, and a Black Flag class's.
  for (const s of withBooks["2024"].subclasses.values()) if (!s.writtenFor) assert.ok(withBooks["2024"].classes.has(s.classKey) || !s.classKey.startsWith("srd_"), s.name);
});

test("a 2014 domain with a 2024 Cleric: taken at level 3 with its level 1 feature, sent to Manual review with the reason", () => {
  const data = withBooks["2024"];
  const cleric = classOf(data, "Cleric");
  assert.equal(cleric.subclassLevel, 3);
  const domain = subsOf(data, cleric.key).find((s) => s.writtenFor && s.features.some((f) => f.level === 1))!;
  assert.ok(domain, "a third-party domain with a level 1 feature");
  const early = domain.features.filter((f) => f.level && f.level <= 3);
  const build: CharacterBuild = { ...made("2024", "Cleric", 3), sources: { thirdParty: true } };
  build.classes = [{ key: cleric.key, levels: 3, subclass: domain.key }];
  const result = sheetOf(build, data);
  assert.equal(result.sheet.classLevel, `Cleric (${domain.name}) 3`);
  // Everything the subclass gives up to level 3 is on the sheet, each shown at the level it arrives here.
  for (const f of early) assert.ok(result.sheet.features.includes(`${f.name} (${domain.name} 3).`), f.name);
  assert.ok(!result.sheet.features.includes(`(${domain.name} 1).`));
  const finding = result.findings.find((f) => f.kind === "manual" && f.field === `subclass:${cleric.key}`);
  assert.equal(finding?.text, `${domain.name} was written for the 2014 rules' Cleric. Here it is taken at level 3, with everything it gives before then; where it repeats something this Cleric already has, the DM decides.`);
  assert.equal(buildStatus(result).status, "manual");
  // Below level 3 there is no subclass to choose, as for any 2024 class.
  const young = sheetOf({ ...build, classes: [{ key: cleric.key, levels: 2, subclass: domain.key }] }, data);
  assert.equal(young.sheet.classLevel, "Cleric 2");
  assert.ok(!young.sheet.features.includes(domain.name));
});

test("your own subclass: its name on the sheet, its text under Features as written, Manual review, and nothing asked for twice", () => {
  const data = srdOnly["2024"];
  const fighter = classOf(data, "Fighter");
  const base = made("2024", "Fighter", 3);
  const text = "Level 3, Rhythm: add your Charisma modifier to initiative.\nLevel 7, Encore: once a rest, repeat a missed attack.";
  const build: CharacterBuild = { ...base, classes: [{ key: fighter.key, levels: 3, own: { name: "  Battle Dancer ", text } }] };
  const result = sheetOf(build, data);
  assert.equal(result.sheet.classLevel, "Fighter (Battle Dancer) 3");
  assert.ok(result.sheet.features.includes(`Battle Dancer (Fighter subclass, written by the player).\n${text}`) || result.sheet.features.includes(`Battle Dancer (Fighter subclass, written by the player). ${text}`), result.sheet.features.slice(0, 400));
  assert.ok(!result.todo.some((t) => /subclass/i.test(t)), result.todo.join(" | "));
  const finding = result.findings.find((f) => f.field === `subclass:${fighter.key}`);
  assert.deepEqual([finding?.kind, finding?.text], ["manual", "Battle Dancer is the player's own Fighter subclass: the builder can't check it."]);
  assert.equal(buildStatus(result).status, "manual");

  // Without a name it is not a subclass yet; without its text it asks for that.
  const unnamed = sheetOf({ ...build, classes: [{ key: fighter.key, levels: 3, own: { name: " ", text } }] }, data);
  assert.ok(unnamed.todo.includes("Name your own Fighter subclass."), unnamed.todo.join(" | "));
  assert.equal(unnamed.sheet.classLevel, "Fighter 3");
  const empty = sheetOf({ ...build, classes: [{ key: fighter.key, levels: 3, own: { name: "Battle Dancer", text: "" } }] }, data);
  assert.ok(empty.todo.includes("Write what Battle Dancer gives."), empty.todo.join(" | "));

  // Limits: a name and a text longer than allowed are cut where the fields stop.
  const long = sheetOf({ ...build, classes: [{ key: fighter.key, levels: 3, own: { name: "N".repeat(OWN_SUBCLASS_NAME_MAX + 9), text: "t".repeat(OWN_SUBCLASS_TEXT_MAX + 9) } }] }, data);
  assert.equal(long.sheet.classLevel, `Fighter (${"N".repeat(OWN_SUBCLASS_NAME_MAX)}) 3`);
  assert.ok(!long.sheet.features.includes("t".repeat(OWN_SUBCLASS_TEXT_MAX + 1)));
  assert.equal(ownSubclassKey(fighter.key), `own:${fighter.key}`);
});

test("your own subclass is kept in the saved build, follows the class to the other rules, and goes when the class changes", () => {
  const data = srdOnly["2024"];
  const fighter = classOf(data, "Fighter");
  const own = { name: "Battle Dancer", text: "Level 3, Rhythm: add your Charisma modifier to initiative." };
  const build: CharacterBuild = { ...made("2024", "Fighter", 3), name: "Own Example", classes: [{ key: fighter.key, levels: 3, own }] };
  const result = sheetOf(build, data);
  const sheet = toPlaySheet(build, result, { cls: fighter, background: data.backgrounds.find((b) => b.key === build.background) });
  assert.deepEqual(readBuild(sheet.source)?.classes, [{ key: fighter.key, levels: 3, own }]);
  assert.ok(sheet.classes.includes("Battle Dancer"), sheet.classes);

  const older = changeEdition(build, "2014", data, srdOnly["2014"]);
  assert.deepEqual(older.next.classes[0], { key: classOf(srdOnly["2014"], "Fighter").key, levels: 3, own });

  const wizard = classOf(data, "Wizard");
  const changed = changeClass(build, 0, wizard.key, data);
  assert.deepEqual(changed.next.classes[0], { key: wizard.key, levels: 3 });
  assert.ok(changed.cleared.includes("Subclass: Battle Dancer"), JSON.stringify(changed.cleared));
});

test("an own subclass read from a file is a name and a text, cut to their limits; anything else is dropped", () => {
  const data = srdOnly["2024"];
  const fighter = classOf(data, "Fighter");
  const base = made("2024", "Fighter", 3);
  const saved = (own: unknown) => upgradeBuild({ ...base, classes: [{ key: fighter.key, levels: 3, own }] } as unknown as CharacterBuild);
  assert.deepEqual(saved({ name: "Battle Dancer", text: "Rhythm." }).classes[0], { key: fighter.key, levels: 3, own: { name: "Battle Dancer", text: "Rhythm." } });
  assert.deepEqual(saved({ name: 7, text: ["x"] }).classes[0], { key: fighter.key, levels: 3, own: { name: "", text: "" } });
  assert.deepEqual(saved({ name: "N".repeat(500), text: "t".repeat(9000) }).classes[0].own, { name: "N".repeat(OWN_SUBCLASS_NAME_MAX), text: "t".repeat(OWN_SUBCLASS_TEXT_MAX) });
  for (const broken of [true, "Battle Dancer", null, 3]) assert.deepEqual(saved(broken).classes[0], { key: fighter.key, levels: 3 }, String(broken));
  // A class without one is untouched, and the engine reads every one of these without failing.
  assert.deepEqual(upgradeBuild(base).classes, base.classes);
  for (const own of [{ name: 7, text: ["x"] }, true, null]) assert.doesNotThrow(() => sheetOf(saved(own), data));
});
