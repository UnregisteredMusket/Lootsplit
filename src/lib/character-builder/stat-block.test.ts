import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSheet, classRules, spellAllowance, spellRules, subclassRules, modifier } from "./rules.ts";
import { CR_STEPS, challengeRating, creaturePack, diceFor, fromBuild, fromCreatureRow, fromTarget, guideline, hitDiceFor, npcBuild, readBlockText, ROLES, scaleBlock, statBlockText, type Role } from "./stat-block.ts";
import { parseStatblock } from "../encounters/statblock.mjs";
import { referenceFromText } from "../encounters/turn.ts";
import { resourceCombatant } from "../quire/resource-packs.ts";

const rows = (file: string) => (JSON.parse(readFileSync(new URL(`../quire/srd/${file}.json`, import.meta.url), "utf8")) as { rows: Record<string, any>[] }).rows;

test("the guideline rises with the rating, and a target block rates at its target", () => {
  let last = guideline(0);
  for (const cr of CR_STEPS.slice(1)) {
    const g = guideline(cr);
    assert.ok(g.hp > last.hp && g.damage > last.damage && g.attack >= last.attack && g.ac >= last.ac, `CR ${cr}`);
    last = g;
  }
  for (const role of Object.keys(ROLES) as Role[])
    for (const cr of [0.25, 1, 3, 5, 8, 12, 17, 24]) {
      const block = fromTarget({ name: "Thornwatch", cr, role, type: "Humanoid", size: "Medium" });
      const rated = challengeRating(block).cr;
      assert.ok(rated === cr, `${role} CR ${cr} rated ${rated}`);
    }
});

test("dice and hit dice print what they average", () => {
  assert.deepEqual(diceFor(13, 8, 3), { avg: 12, dice: "2d8 + 3" });
  assert.deepEqual(diceFor(3, 6, -1), { avg: 2, dice: "1d6 − 1" });
  const h = hitDiceFor(52, "Medium", 14);
  assert.equal(h.hitDice, "8d8 + 16");
  assert.equal(h.hp, 52);
});

test("a built block prints in the layout the encounter tools read back", () => {
  const block = fromTarget({ name: "Ash Warden", cr: 5, role: "soldier", type: "Humanoid", size: "Medium" });
  const text = statBlockText(block);
  const c = parseStatblock(text);
  assert.equal(c.name, "Ash Warden");
  assert.equal(c.ac, block.ac);
  assert.equal(c.maxHp, block.hp);
  assert.equal(c.cr, challengeRating(block).cr);
  assert.ok(c.xp > 0);
  assert.equal(c.initiativeBonus, modifier(block.scores.dex));
  const again = readBlockText(text)!;
  assert.equal(challengeRating(again).cr, challengeRating(block).cr);
  const ref = referenceFromText(text);
  assert.ok(ref.attacks.some((a) => a.name === "Strike"));
  assert.ok(ref.actions.some((a) => a.name === "Multiattack"));
  assert.ok(ref.actions.some((a) => a.name === "Shield Wall" && a.note === "Reaction"));
});

test("an SRD creature reads into a block, scales, and keeps its credit", () => {
  const goblin = rows("creatures-srd-2014").find((r) => r.name === "Goblin")!;
  const block = fromCreatureRow(goblin, "SRD 5.1, CC BY 4.0");
  assert.equal(block.hp, 7);
  assert.equal(block.ac, 15);
  assert.ok(block.actions.some((a) => a.name === "Scimitar"));
  assert.match(block.source, /Goblin · SRD 5\.1/);
  const big = scaleBlock(block, 5);
  assert.ok(big.hp > 60);
  assert.equal(challengeRating(big).cr, 5);
  assert.ok(big.actions.some((a) => a.name === "Multiattack"));
  assert.ok(challengeRating(big).cr >= 3, `scaled goblin rated ${challengeRating(big).cr}`);
  const scimitar = big.actions.find((a) => a.name === "Scimitar")!.text;
  assert.match(scimitar, /\+\d+ to hit/);
  assert.doesNotMatch(scimitar, /Hit: 5 \(1d6 \+ 2\)/);
  assert.match(big.source, /scaled to challenge 5/);
});

test("an NPC with class levels: a level 5 Fighter attacks twice, a Wizard casts", () => {
  const classRows = rows("classes-srd-2024");
  const classes = new Map(classRows.filter((r) => !r.subclass_of).map((r) => classRules(r)).map((c) => [c.key, c]));
  const subclasses = new Map(classRows.filter((r) => r.subclass_of).map((r) => subclassRules(r)).map((s) => [s.key, s]));
  const spells = new Map(rows("spells-srd-2024").map((r) => spellRules(r)).map((s) => [s.key, s]));
  const fighter = [...classes.values()].find((c) => c.name === "Fighter")!;
  const fb = npcBuild(fighter, 5, { edition: "2024" });
  assert.equal(fb.scores.base.str, 15);
  assert.equal(fb.improvements.length, 1);
  const fr = buildSheet(fb, { classes, subclasses, spells });
  const fblock = fromBuild(fr, [fighter], { name: "Sergeant Vell" });
  assert.equal(fblock.scores.str, 17);
  assert.ok(fblock.actions.some((a) => a.name === "Multiattack" && /two/.test(a.text)));
  assert.ok(fblock.ac >= 16);
  const wizard = [...classes.values()].find((c) => c.name === "Wizard")!;
  const allowance = spellAllowance(wizard, 5, 3);
  const wb = npcBuild(wizard, 5, { edition: "2024", spells, allowance });
  assert.ok((wb.spells[wizard.key] ?? []).length >= allowance.cantrips + 1);
  const wr = buildSheet(wb, { classes, subclasses, spells });
  const wblock = fromBuild(wr, [wizard], { name: "Archivist Sel" });
  const casting = wblock.traits.find((t) => t.name === "Spellcasting")!;
  assert.match(casting.text, /Intelligence \(spell save DC \d+/);
  assert.match(casting.text, /Level 3 \(2 slots\)/);
  const text = statBlockText(wblock);
  assert.equal(parseStatblock(text).maxHp, wblock.hp);
});

test("saving to campaign creatures makes a creature pack the encounter builder can add", () => {
  const block = fromTarget({ name: "Gloom Stalker Wolf", cr: 2, role: "skirmisher", type: "Beast", size: "Large" });
  let n = 0;
  const pack = creaturePack([{ block, text: statBlockText(block) }], () => `built-${++n}`);
  assert.equal(pack.entries.length, 1);
  const entry = pack.entries[0];
  assert.equal(entry.kind, "creature");
  const c = resourceCombatant(pack, entry as never);
  assert.equal(c.maxHp, block.hp);
  assert.equal(c.ac, block.ac);
  assert.match(c.notes, /Slip Away/);
  // Same content, same revision: saving twice is a reuse, not a second pack.
  assert.equal(creaturePack([{ block, text: statBlockText(block) }], () => "other-id").revision, pack.revision);
  // An edited printed text is what is saved, numbers included.
  const edited = statBlockText(block).replace(/^Hit Points \d+/m, "Hit Points 99");
  const e2 = creaturePack([{ block, text: edited }], () => "e").entries[0];
  assert.equal(e2.kind === "creature" && e2.stats.hp, 99);
});
