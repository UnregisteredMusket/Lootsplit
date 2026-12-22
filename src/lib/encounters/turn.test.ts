import assert from "node:assert/strict";
import test from "node:test";
import {
  attackPenalty,
  attacksFromSheet,
  attacksFromText,
  EMPTY_TURN,
  changeSlot,
  resolveAttack,
  slotsFromText,
  scoresFromText,
  sheetDetails,
  spend,
  togglePoint,
  turnPoints,
  type TurnState,
} from "./turn.ts";

test("each set of rules has its action points", () => {
  assert.deepEqual(turnPoints("5e").map((p) => p.label), ["Action", "Bonus action", "Movement", "Reaction"]);
  assert.deepEqual(turnPoints("pathfinder").map((p) => p.label), ["Action", "Action", "Action", "Reaction"]);
  // The owner's system: four in all, one the dedicated movement action.
  assert.deepEqual(turnPoints("custom").map((p) => p.label), ["Movement", "Action", "Action", "Action"]);
});

test("the multi-attack penalty: none in 5e, -0/-5/-10 otherwise, extra attack features remove it in order", () => {
  assert.deepEqual([0, 1, 2, 3].map((n) => attackPenalty("5e", n)), [0, 0, 0, 0]);
  assert.deepEqual([0, 1, 2, 3].map((n) => attackPenalty("pathfinder", n)), [0, -5, -10, -10]);
  assert.deepEqual([0, 1, 2].map((n) => attackPenalty("custom", n)), [0, -5, -10]);
  assert.deepEqual([0, 1, 2].map((n) => attackPenalty("custom", n, 1)), [0, 0, -10]);
  assert.deepEqual([0, 1, 2].map((n) => attackPenalty("custom", n, 2)), [0, 0, 0]);
  // Extra attack features belong to Custom only.
  assert.equal(attackPenalty("pathfinder", 1, 2), -5);
});

test("Custom: movement uses its own point first, then any action point; attacks never use the movement point", () => {
  let s: TurnState = EMPTY_TURN;
  let r = spend("custom", s, "move");
  assert.equal(r.point, "move");
  r = spend("custom", r.state, "move");
  assert.equal(r.point, "a1");
  s = r.state;
  r = spend("custom", s, "attack");
  assert.equal(r.point, "a2");
  r = spend("custom", r.state, "attack");
  assert.equal(r.point, "a3");
  assert.equal(r.note, "");
  r = spend("custom", r.state, "attack");
  assert.equal(r.point, null);
  assert.match(r.note, /No action points are left/);
  assert.equal(r.state.attacks, 3);
  // Three attacks with the movement point still free: the fourth is noted, never refused.
  let t: TurnState = EMPTY_TURN;
  for (let i = 0; i < 3; i++) t = spend("custom", t, "attack").state;
  assert.deepEqual(t.spent, ["a1", "a2", "a3"]);
  const fourth = spend("custom", t, "attack");
  assert.equal(fourth.state.attacks, 4);
  assert.match(fourth.note, /attack 4 this turn; Custom allows 3/);
  assert.ok(!fourth.state.spent.includes("move"));
});

test("5e: the first attack uses the Action, later attacks are part of it; Pathfinder: one action each", () => {
  let r = spend("5e", EMPTY_TURN, "attack");
  assert.equal(r.point, "action");
  r = spend("5e", r.state, "attack");
  assert.equal(r.point, null);
  assert.equal(r.note, "");
  assert.equal(r.state.attacks, 2);
  assert.match(spend("5e", r.state, "item").note, /Action is already used/);
  assert.equal(spend("5e", r.state, "move").point, "move");
  let p = spend("pathfinder", EMPTY_TURN, "move");
  assert.equal(p.point, "a1");
  p = spend("pathfinder", p.state, "attack");
  p = spend("pathfinder", p.state, "item");
  assert.deepEqual(p.state.spent, ["a1", "a2", "a3"]);
  assert.match(spend("pathfinder", p.state, "action").note, /No action points/);
});

test("the DM can mark any point by hand", () => {
  const on = togglePoint(EMPTY_TURN, "reaction");
  assert.deepEqual(on.spent, ["reaction"]);
  assert.deepEqual(togglePoint(on, "reaction").spent, []);
});

test("attacks are read from SRD 5.1 and 5.2 stat block text", () => {
  const goblin =
    "Nimble Escape: The goblin can take the Disengage or Hide action as a bonus action on each of its turns.\n\n" +
    "Scimitar: Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.\n\n" +
    "Shortbow: Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.";
  assert.deepEqual(attacksFromText(goblin), [
    { name: "Scimitar", toHit: 4, damage: [{ dice: "1d6+2", type: "slashing" }] },
    { name: "Shortbow", toHit: 4, damage: [{ dice: "1d6+2", type: "piercing" }] },
  ]);
  const bite =
    "Bite: Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage plus 3 (1d6) Poison damage.\n\nTiny Bite: Melee Weapon Attack: +0 to hit. Hit: 1 piercing damage.";
  assert.deepEqual(attacksFromText(bite), [
    { name: "Bite", toHit: 5, damage: [{ dice: "1d8+3", type: "piercing" }, { dice: "1d6", type: "poison" }] },
    { name: "Tiny Bite", toHit: 0, damage: [{ dice: "1", type: "piercing" }] },
  ]);
  assert.deepEqual(attacksFromText("Just some notes about the ambush."), []);
});

test("a character sheet's attacks and a stat block's scores", () => {
  assert.deepEqual(
    attacksFromSheet([
      { name: "Longsword", bonus: 5, damage: "1d8 + 3 slashing" },
      { name: "Unarmed", bonus: 2, damage: "1" },
      { name: "Odd", bonus: 0, damage: "see notes" },
    ]),
    [
      { name: "Longsword", toHit: 5, damage: [{ dice: "1d8+3", type: "slashing" }] },
      { name: "Unarmed", toHit: 2, damage: [{ dice: "1", type: "" }] },
      { name: "Odd", toHit: 0, damage: [] },
    ],
  );
  assert.deepEqual(scoresFromText("STR 8 (-1) DEX 14 (+2) CON 10 (+0) INT 10 (+0) WIS 8 (-1) CHA 8 (-1)"), {
    str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8,
  });
  assert.equal(scoresFromText("Scimitar: +4 to hit"), null);
});

const fixed = (values: number[]) => {
  let at = 0;
  return () => values[at++ % values.length];
};
test("an attack roll against AC, with damage", () => {
  const scimitar = { name: "Scimitar", toHit: 4, damage: [{ dice: "1d6+2", type: "slashing" }] };
  // 11 + 4 = 15 against AC 15 hits; 1d6 rolls 3, +2.
  assert.deepEqual(resolveAttack("5e", scimitar, 0, 15, fixed([11, 3])), {
    d20: 11, total: 15, outcome: "hit", damage: 5, parts: [{ amount: 5, type: "slashing" }],
  });
  // The same roll at -5 misses and deals nothing.
  assert.equal(resolveAttack("custom", scimitar, -5, 15, fixed([11, 3])).outcome, "miss");
  assert.equal(resolveAttack("custom", scimitar, -5, 15, fixed([11, 3])).damage, 0);
  // Natural 20: dice rolled twice (4 + 4 + 2). Natural 1 misses whatever the total.
  assert.equal(resolveAttack("5e", scimitar, 0, 30, fixed([20, 4, 4])).damage, 10);
  assert.equal(resolveAttack("5e", scimitar, 0, 2, fixed([1])).outcome, "miss");
  // Pathfinder: 10 over the AC is a critical hit and doubles the damage ((3 + 2) x 2).
  const crit = resolveAttack("pathfinder", scimitar, 0, 10, fixed([16, 3]));
  assert.equal(crit.outcome, "critical");
  assert.equal(crit.damage, 10);
  // A natural 20 that would miss becomes a hit; a natural 1 that would hit becomes a miss.
  assert.equal(resolveAttack("pathfinder", scimitar, 0, 40, fixed([20, 3])).outcome, "hit");
  assert.equal(resolveAttack("pathfinder", scimitar, 0, 5, fixed([1])).outcome, "miss");
});

test("spell slots are read from a stat block and kept within their maximum", () => {
  const mage =
    "Spellcasting: The mage is a 9th-level spellcaster. It has the following wizard spells prepared:\n" +
    "Cantrips (at will): fire bolt, light\n1st level (4 slots): detect magic, mage armor\n2nd level (3 slots): misty step\n5th level (1 slot): cone of cold";
  assert.deepEqual(slotsFromText(mage), [
    { level: 1, max: 4, used: 0 },
    { level: 2, max: 3, used: 0 },
    { level: 5, max: 1, used: 0 },
  ]);
  assert.deepEqual(slotsFromText("Pact Magic (2 5th-level slots): hold monster"), [{ level: 5, max: 2, used: 0 }]);
  assert.deepEqual(slotsFromText("Scimitar: +4 to hit"), []);
  let slots = slotsFromText(mage);
  slots = changeSlot(slots, 5, 1);
  assert.equal(slots[2].used, 1);
  assert.equal(changeSlot(slots, 5, 1)[2].used, 1); // never past the maximum
  assert.equal(changeSlot(changeSlot(slots, 5, -1), 5, -1)[2].used, 0); // never below none
  assert.deepEqual(changeSlot(slots, 3, 1), slots);
});

test("a character sheet's details for the current turn screen", () => {
  const d = sheetDetails({
    species: "Wood Elf",
    classes: "Ranger",
    level: 5,
    scores: { str: 12, dex: 18, con: 14, int: 10, wis: 15, cha: 8 },
    proficiency: 3,
    saves: { str: { rank: 1, extra: 0 }, dex: { rank: 1, extra: 1 }, con: { rank: 0, extra: 0 }, int: { rank: 0, extra: 0 }, wis: { rank: 0, extra: 0 }, cha: { rank: 0, extra: 0 } },
    skills: { Perception: { rank: 2, extra: 0 } },
    tempHp: 4,
    inspiration: true,
    spellAbility: "wis",
    spellAttackExtra: 1,
    spellDcExtra: 0,
    attacks: [{ name: "Longbow", notes: "Range 150/600" }, { name: "Shortsword", notes: "" }],
    spells: [
      { name: "Spike Growth", level: 2, prepared: false, formula: "2d4", description: "" },
      { name: "Hunter's Mark", level: 1, prepared: true, formula: "1d6", description: "Bonus action." },
      { name: "Guidance", level: 0, prepared: false, formula: "", description: "" },
    ],
    resources: [{ name: "Favored Foe", max: 3, current: 2 }, { name: "Unused", max: 0, current: 0 }],
    features: "Extra Attack.",
  });
  assert.equal(d.summary, "Level 5 Wood Elf Ranger");
  assert.deepEqual(d.saves.slice(0, 3), [
    { key: "str", bonus: 4, trained: true },
    { key: "dex", bonus: 8, trained: true },
    { key: "con", bonus: 2, trained: false },
  ]);
  assert.deepEqual([d.spellAttack, d.spellDc, d.passivePerception], [6, 13, 18]);
  // Cantrips and prepared spells first; the unprepared one is still listed.
  assert.deepEqual(d.spells.map((x) => x.name), ["Guidance", "Hunter's Mark", "Spike Growth"]);
  assert.deepEqual(d.resources, [{ name: "Favored Foe", max: 3, current: 2 }]);
  assert.deepEqual(d.attackNotes, { Longbow: "Range 150/600" });
  // No spells: no spell attack or save DC to show.
  assert.equal(sheetDetails({ species: "", classes: "Fighter", level: 1, scores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, proficiency: 2, saves: {}, skills: {}, tempHp: 0, inspiration: false, spellAbility: "int", spellAttackExtra: 0, spellDcExtra: 0, attacks: [], spells: [], resources: [], features: "" }).spellDc, null);
});

test("a creature's attacks, actions and features read the same from the index, Open5e and a pasted stat block", async () => {
  const { referenceFromText } = await import("./turn.ts");
  const { readFileSync } = await import("node:fs");
  // The enemy index and Open5e: one "Name: description" paragraph per trait, then per action.
  const file = JSON.parse(readFileSync(new URL("../quire/srd/creatures-srd-2014.json", import.meta.url), "utf8")) as {
    rows: { key: string; name: string; traits?: { name: string; desc: string }[]; actions?: { name: string; desc: string }[] }[];
  };
  const notesOf = (c: (typeof file.rows)[number]) => [...(c.traits ?? []), ...(c.actions ?? [])].map((a) => `${a.name}: ${a.desc}`).join("\n\n");
  const goblin = file.rows.find((c) => c.key === "srd_goblin")!;
  const read = referenceFromText(notesOf(goblin), ["Nimble Escape"]);
  assert.deepEqual(read.attacks, [
    { name: "Scimitar", toHit: 4, damage: [{ dice: "1d6+2", type: "slashing" }], detail: "reach 5 ft." },
    { name: "Shortbow", toHit: 4, damage: [{ dice: "1d6+2", type: "piercing" }], detail: "range 80/320 ft." },
  ]);
  assert.deepEqual(read.features.map((f) => f.name), ["Nimble Escape"]);
  assert.match(read.features[0].text, /Disengage or Hide/);
  // Without the trait names (the bundled copy unread) the order still tells them apart here.
  assert.deepEqual(referenceFromText(notesOf(goblin)), read);
  // Every bundled creature: no trait or action is lost, and its traits are its features.
  for (const c of file.rows) {
    const traits = (c.traits ?? []).map((t) => t.name);
    const all = referenceFromText(notesOf(c), traits);
    assert.equal(all.attacks.length + all.actions.length + all.features.length, traits.length + (c.actions ?? []).length, c.name);
    assert.equal(all.features.length, traits.length, c.name);
  }
  // A pasted stat block, SRD 5.1 wording: heading lines are not entries; wrapped lines stay with theirs.
  const printed = referenceFromText(
    [
      "Bandit Captain",
      "Medium humanoid (any race), any non-lawful alignment",
      "Armor Class 15 (studded leather)",
      "Hit Points 65 (10d8 + 20)",
      "Speed 30 ft.",
      "STR DEX CON INT WIS CHA",
      "15 (+2) 16 (+3) 14 (+2) 14 (+2) 11 (+0) 14 (+2)",
      "Saving Throws Str +4, Dex +5, Wis +2",
      "Senses passive Perception 10",
      "Challenge 2 (450 XP)",
      "Pack Tactics. The captain has advantage on an attack roll against a creature if at least one",
      "ally is within 5 feet of the creature.",
      "Actions",
      "Multiattack. The captain makes three melee attacks: two with its scimitar and one with its dagger.",
      "Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target.",
      "Hit: 5 (1d4 + 3) piercing damage.",
      "Reactions",
      "Parry. The captain adds 2 to its AC against one melee attack that would hit it.",
    ].join("\n"),
  );
  assert.deepEqual(printed.attacks, [{ name: "Dagger", toHit: 5, damage: [{ dice: "1d4+3", type: "piercing" }], detail: "reach 5 ft. or range 20/60 ft." }]);
  assert.deepEqual(printed.actions.map((a) => [a.name, a.note ?? ""]), [["Multiattack", ""], ["Parry", "Reaction"]]);
  assert.deepEqual(printed.features.map((f) => f.name), ["Pack Tactics"]);
  assert.match(printed.features[0].text, /within 5 feet of the creature\.$/);
  // SRD 5.2 wording, with a bonus action.
  const newer = referenceFromText(
    ["Goblin Warrior", "Small Fey (Goblinoid), Chaotic Neutral", "AC 15", "HP 10 (3d6)", "Speed 30 ft.", "Actions", "Scimitar. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage.", "Bonus Actions", "Nimble Escape. The goblin takes the Disengage or Hide action."].join("\n"),
  );
  assert.deepEqual(newer.attacks.map((a) => [a.name, a.toHit, a.damage[0].dice]), [["Scimitar", 4, "1d6+2"]]);
  assert.deepEqual(newer.actions.map((a) => [a.name, a.note]), [["Nimble Escape", "Bonus action"]]);
  // Plain notes with nothing of the kind: nothing is made up.
  assert.deepEqual(referenceFromText("Flees at half HP"), { attacks: [], actions: [], features: [] });
});
