import assert from "node:assert/strict";
import test from "node:test";
import { blankCombatant, blankEncounter, encounterSchema } from "./model.mjs";
import {
  addCreature,
  numberedName,
  SIDE_MARK,
  addParty,
  adjustHp,
  advanceTurn,
  conditionList,
  duplicateCombatant,
  hasCondition,
  retreatTurn,
  rollEnemyInitiative,
  roughState,
  toggleCondition,
} from "./tracker.ts";

const fight = () => {
  const mk = (id: string, name: string, side: "enemy" | "ally", hp = 10) => ({ ...blankCombatant(), id, name, side, hp });
  return { ...blankEncounter(), combatants: [mk("a", "Ilsa", "ally"), mk("g1", "Goblin", "enemy"), mk("g2", "Goblin 2", "enemy"), mk("t", "Tor", "ally")], activeId: "a" };
};

test("damage and healing stay within 0 and the maximum, for one or several", () => {
  let e = adjustHp(fight(), ["g1"], -4);
  assert.equal(e.combatants[1].hp, 6);
  e = adjustHp(e, ["g1", "g2", "nobody"], -8);
  assert.deepEqual(e.combatants.map((c) => c.hp), [10, 0, 2, 10]);
  e = adjustHp(e, ["g1"], 50);
  assert.equal(e.combatants[1].hp, 10);
  assert.equal(adjustHp(e, ["g1"], 0), e);
  assert.equal(adjustHp(e, ["g1"], 1.5), e);
  assert.ok(encounterSchema.safeParse(e).success);
});

test("next and previous turn pass over defeated enemies only when ticked", () => {
  const e = adjustHp(fight(), ["g1"], -10);
  assert.equal(advanceTurn(e, false).activeId, "g1");
  assert.equal(advanceTurn(e, true).activeId, "g2");
  // A player character at 0 HP keeps their turn (death saves are the table's business).
  const down = adjustHp(adjustHp({ ...e, activeId: "g2" }, ["t"], -10), ["g2"], 0);
  assert.equal(advanceTurn(down, true).activeId, "t");
  // Wrapping raises the round once, even when the skip crosses the top of the order.
  const wrap = advanceTurn({ ...e, activeId: "t" }, true);
  assert.deepEqual([wrap.activeId, wrap.round], ["a", 2]);
  const allGone = adjustHp(adjustHp(e, ["g2"], -10), [], 0);
  assert.equal(advanceTurn({ ...allGone, activeId: "a" }, true).activeId, "t");
  assert.equal(retreatTurn({ ...e, activeId: "g2" }, true).activeId, "a");
  assert.equal(retreatTurn({ ...e, activeId: "g2" }, false).activeId, "g1");
  const back = retreatTurn({ ...e, activeId: "a", round: 3 }, true);
  assert.deepEqual([back.activeId, back.round], ["t", 2]);
  assert.equal(retreatTurn({ ...e, activeId: "a", round: 1 }, true).round, 1);
  assert.equal(advanceTurn({ ...blankEncounter() }, true).activeId, "");
});

test("conditions toggle without losing what the DM typed", () => {
  assert.deepEqual(conditionList("Prone,  frightened; on fire\n"), ["Prone", "frightened", "on fire"]);
  assert.equal(toggleCondition("on fire", "Prone"), "on fire, Prone");
  assert.equal(toggleCondition("on fire, prone", "Prone"), "on fire");
  assert.ok(hasCondition("on fire, PRONE", "Prone"));
  const full = "x".repeat(498);
  assert.equal(toggleCondition(full, "Prone"), full);
});

test("enemy initiative is rolled only where it is blank; players' is left to them", () => {
  const e = fight();
  e.combatants[1] = { ...e.combatants[1], initiativeBonus: 2 };
  e.combatants[2] = { ...e.combatants[2], initiative: 7 };
  const rolled = rollEnemyInitiative(e, () => 11);
  assert.deepEqual(rolled.combatants.map((c) => c.initiative), [null, 13, 7, null]);
});

test("duplicate numbers the copy and clears its initiative", () => {
  const e = duplicateCombatant(fight(), "g1", "g3");
  assert.deepEqual(e.combatants.map((c) => c.name), ["Ilsa", "Goblin", "Goblin 3", "Goblin 2", "Tor"]);
  assert.equal(e.combatants[2].initiative, null);
  assert.equal(duplicateCombatant(fight(), "missing", "x").combatants.length, 4);
  assert.ok(encounterSchema.safeParse(e).success);
});

test("add the party adds each character once, with sheet HP and AC where known", () => {
  const e = addParty(fight(), [
    { id: "a", name: "Ilsa" },
    { id: "p3", name: "Wren", hp: 7, maxHp: 22, ac: 15 },
    { id: "p4", name: "Odd", hp: 99, maxHp: 0 },
  ]);
  assert.deepEqual(e.combatants.map((c) => c.id), ["a", "g1", "g2", "t", "p3", "p4"]);
  const wren = e.combatants[4];
  assert.deepEqual([wren.side, wren.hp, wren.maxHp, wren.ac], ["ally", 7, 22, 15]);
  assert.deepEqual([e.combatants[5].hp, e.combatants[5].maxHp], [10, 10]);
  assert.equal(addParty(e, [{ id: "p3", name: "Wren" }]), e);
  assert.ok(encounterSchema.safeParse(e).success);
});

test("rough state", () => {
  assert.equal(roughState(10, 10), "Healthy");
  assert.equal(roughState(5, 10), "Bloodied");
  assert.equal(roughState(0, 10), "Defeated");
});

test("enemies added from the index are numbered to match the minis", () => {
  let e = { ...blankEncounter() };
  const goblin = { ...blankCombatant(), name: "Goblin" };
  e = addCreature(e, goblin, "g1");
  e = addCreature(e, goblin, "g2");
  e = addCreature(e, goblin, "g3");
  assert.deepEqual(e.combatants.map((c) => c.name), ["Goblin", "Goblin 2", "Goblin 3"]);
  assert.equal(numberedName(e, "Goblin 2"), "Goblin 4");
  assert.equal(numberedName(e, "Wolf"), "Wolf");
  assert.ok(encounterSchema.safeParse(e).success);
  // The enemy mark is not an X: at the start of a row it read as a delete button.
  assert.notEqual(SIDE_MARK.enemy, "✕");
  assert.equal(encounterSchema.parse({ ...e, quick: true }).quick, true);
});

test("allied, neutral or enemy: neutral is a flag an older app can ignore", async () => {
  const { setSide, sideOf, SIDES } = await import("./tracker.ts");
  assert.deepEqual([...SIDES], ["ally", "neutral", "enemy"]);
  let e = setSide(fight(), "g1", "neutral");
  assert.equal(sideOf(e.combatants[1]), "neutral");
  // Stored as an ally with the flag: the side enum is unchanged, so an older app still opens it.
  assert.deepEqual([e.combatants[1].side, e.combatants[1].neutral], ["ally", true]);
  assert.ok(encounterSchema.safeParse(e).success);
  // Neutral creatures are the DM's: Roll enemy initiative rolls for them too; party allies are left.
  e = rollEnemyInitiative(e, () => 10);
  assert.deepEqual(e.combatants.map((c) => c.initiative), [null, 10, 10, null]);
  // A defeated neutral creature keeps its turn: only enemies are skipped.
  e = adjustHp(e, ["g1"], -10);
  assert.equal(advanceTurn({ ...e, activeId: "a" }, true).activeId, "g1");
  // Back to an enemy or an ally: the flag goes.
  e = setSide(e, "g1", "enemy");
  assert.deepEqual([sideOf(e.combatants[1]), e.combatants[1].neutral], ["enemy", undefined]);
  e = setSide(e, "g1", "ally");
  assert.deepEqual([sideOf(e.combatants[1]), e.combatants[1].side], ["ally", "ally"]);
  assert.equal(setSide(e, "nobody", "enemy").combatants.length, e.combatants.length);
});

test("importing party members brings their initiative bonus and conditions, the chosen ones only", () => {
  const e = addParty(blankEncounter(), [{ id: "a", name: "Ilsa", hp: 20, maxHp: 24, ac: 15, initiativeBonus: 4, conditions: "Blessed" }]);
  const ilsa = e.combatants.find((c) => c.id === "a")!;
  assert.deepEqual([ilsa.initiativeBonus, ilsa.conditions, ilsa.hp, ilsa.ac, ilsa.side], [4, "Blessed", 20, 15, "ally"]);
  assert.ok(encounterSchema.safeParse(e).success);
  // A value the sheet could not hold is left at none.
  assert.equal(addParty(blankEncounter(), [{ id: "b", name: "Tor", initiativeBonus: 4000 }]).combatants.find((c) => c.id === "b")!.initiativeBonus, 0);
});

test("a lasting effect is read from what the DM types", async () => {
  const { parseEffect, effectLabel } = await import("./tracker.ts");
  assert.deepEqual(parseEffect("1d6 burning for 2 turns"), { name: "Burning", dice: "1d6", rounds: 2 });
  assert.deepEqual(parseEffect("Stunned for 1 round"), { name: "Stunned", rounds: 1 });
  assert.deepEqual(parseEffect("2d4 + 1 acid 3 rounds"), { name: "Acid", dice: "2d4+1", rounds: 3 });
  assert.deepEqual(parseEffect("5 poison damage each turn for 10 turns"), { name: "Poison", dice: "5", rounds: 10 });
  assert.deepEqual(parseEffect("Blessed"), { name: "Blessed" });
  assert.deepEqual(parseEffect("d8 bleeding"), { name: "Bleeding", dice: "d8" });
  assert.equal(parseEffect("  "), null);
  assert.equal(parseEffect("1d6 for 2 turns"), null); // nothing to call it
  assert.equal(effectLabel({ id: "x", name: "Burning", dice: "1d6", rounds: 2 }), "1d6 Burning, 2 turns left");
  assert.equal(effectLabel({ id: "x", name: "Stunned", rounds: 1 }), "Stunned, 1 turn left");
  assert.equal(effectLabel({ id: "x", name: "Blessed" }), "Blessed, until removed");
});

test("lasting effects come due at the start of each round and end when their rounds run out", async () => {
  const { addEffect, removeEffect, resolveEffect, dueEffects } = await import("./tracker.ts");
  let e = addEffect({ ...fight(), activeId: "g2" }, "g1", { name: "Burning", dice: "1d6", rounds: 2 }, "fx1");
  e = addEffect(e, "a", { name: "Blessed" }, "fx2");
  assert.ok(encounterSchema.safeParse(e).success);
  const g1 = (x: typeof e) => x.combatants.find((c) => c.id === "g1")!;
  // Set mid-round: nothing is due yet, and a turn inside the round changes nothing.
  assert.deepEqual(dueEffects(g1(e)), []);
  e = advanceTurn(e, false); // g2 -> b, same round
  assert.equal(e.round, 1);
  assert.deepEqual(dueEffects(g1(e)), []);
  e = advanceTurn(e, false); // b -> a: round 2
  assert.equal(e.round, 2);
  assert.deepEqual(dueEffects(g1(e)).map((x) => x.id), ["fx1"]);
  assert.equal(dueEffects(e.combatants[0]).length, 1);
  // Dealt with: one round fewer, no longer due.
  let r = resolveEffect(e, "g1", "fx1");
  assert.equal(r.ended, false);
  assert.deepEqual(g1(r.encounter).effects, [{ id: "fx1", name: "Burning", dice: "1d6", rounds: 1, due: undefined }]);
  // The next round it comes due again; dealing with it then ends it and takes it off.
  e = r.encounter;
  for (let i = 0; i < 4; i++) e = advanceTurn(e, false);
  assert.equal(e.round, 3);
  r = resolveEffect(e, "g1", "fx1");
  assert.equal(r.ended, true);
  assert.equal(g1(r.encounter).effects, undefined);
  // One without a number of rounds stays until removed.
  r = resolveEffect(r.encounter, "a", "fx2");
  assert.equal(r.ended, false);
  assert.equal(r.encounter.combatants[0].effects!.length, 1);
  assert.equal(removeEffect(r.encounter, "a", "fx2").combatants[0].effects, undefined);
  // Twelve at most; going back a turn never undoes or re-fires anything.
  let many = fight();
  for (let i = 0; i < 14; i++) many = addEffect(many, "a", { name: `E${i}` }, `m${i}`);
  assert.equal(many.combatants[0].effects!.length, 12);
  assert.deepEqual(retreatTurn(e, false).combatants.map((c) => c.effects), e.combatants.map((c) => c.effects));
});

test("a lasting effect from the set-up box: conditions, turns, a die and a modifier", async () => {
  const { buildEffect, EFFECT_DICE, EFFECT_DAMAGE_TYPES, effectTakesDice, effectDiceCount } = await import("./tracker.ts");
  assert.deepEqual([...EFFECT_DICE], ["d4", "d6", "d8", "d10", "d12", "d20", "d100"]);
  assert.equal(EFFECT_DAMAGE_TYPES.length, 13); // the damage types of D&D 5e
  // A damage type takes a die; so does a damage type with a condition.
  assert.deepEqual(buildEffect({ conditions: [], damage: ["Fire"], turns: 2, die: "d6", modifier: 0 }), { name: "Fire", dice: "1d6", rounds: 2 });
  // How many of the die: typed when it is picked; blank is one, never more than 99.
  assert.equal(buildEffect({ conditions: [], damage: ["Fire"], turns: 2, die: "d6", count: 3, modifier: 0 })!.dice, "3d6");
  assert.deepEqual([effectDiceCount(""), effectDiceCount("0"), effectDiceCount("2"), effectDiceCount(500)], [1, 1, 2, 99]);
  assert.equal(buildEffect({ conditions: [], turns: 1, die: "d100", count: 99, modifier: -999 })!.dice, "99d100-999"); // fits the 20 characters stored
  assert.deepEqual(buildEffect({ conditions: ["Poisoned"], damage: ["Poison"], turns: 3, die: "d6", modifier: 2 }), { name: "Poison, Poisoned", dice: "1d6+2", rounds: 3 });
  assert.deepEqual(buildEffect({ conditions: [], damage: ["Cold"], turns: 1, die: "", modifier: 0 }), { name: "Cold", rounds: 1 });
  // A condition on its own deals no damage: the die and modifier are left out.
  assert.deepEqual(buildEffect({ conditions: ["Poisoned"], turns: 3, die: "d6", modifier: 2 }), { name: "Poisoned", rounds: 3 });
  assert.deepEqual([effectTakesDice({ conditions: [], damage: [] }), effectTakesDice({ conditions: ["Prone"], damage: [] }), effectTakesDice({ conditions: ["Prone"], damage: ["Fire"] })], [true, false, true]);
  assert.equal(buildEffect({ conditions: [], damage: ["Burning"], turns: 1, die: "", modifier: 0 }), null); // not a 5e damage type
  assert.deepEqual(buildEffect({ conditions: ["Stunned", "Prone"], turns: 1, die: "", modifier: 0 }), { name: "Stunned, Prone", rounds: 1 });
  assert.deepEqual(buildEffect({ conditions: [], turns: 2, die: "d8", modifier: -1 }), { name: "Damage", dice: "1d8-1", rounds: 2 });
  // A modifier with no die is a fixed amount; turns stay between 1 and 20.
  assert.deepEqual(buildEffect({ conditions: [], turns: 99, die: "", modifier: 5 }), { name: "Damage", dice: "5", rounds: 20 });
  assert.equal(buildEffect({ conditions: ["Blinded"], turns: 0, die: "", modifier: 0 })!.rounds, 1);
  // Nothing picked: nothing to add. A die that is not offered is ignored.
  assert.equal(buildEffect({ conditions: [], turns: 3, die: "", modifier: 0 }), null);
  assert.equal(buildEffect({ conditions: [], turns: 3, die: "9d9", modifier: 0 }), null);
});

test("enemy groups, coming turns, Bloodied and effect badges are worked out, not stored", async () => {
  const { orderBlocks, comingTurns, isBloodied, effectBadge, baseName } = await import("./tracker.ts");
  const c = (id: string, name: string, extra: Record<string, unknown> = {}) =>
    ({ id, name, side: "enemy", hp: 7, maxHp: 7, ac: 15, initiative: 12, initiativeBonus: 0, conditions: "", cr: 0, xp: 0, sourceKey: "", source: "", notes: "", ...extra }) as never;
  assert.equal(baseName("Goblin 2"), "Goblin");
  assert.equal(baseName("Goblin #3"), "Goblin");
  assert.equal(baseName("7"), "7");
  const list = [
    c("hero", "Goblin", { side: "ally" }), // a party character who happens to share the name
    c("g1", "Goblin"),
    c("g2", "Goblin 2"),
    c("g3", "goblin 3", { hp: 0 }),
    c("w1", "Wolf", { initiative: 9 }),
    c("g4", "Goblin 4", { initiative: 3 }), // same kind, another initiative: on its own
    c("g5", "Goblin 5", { initiative: 3, side: "ally" }), // another side: on its own
    c("n1", "Guard", { side: "ally", neutral: true, initiative: 1 }),
    c("n2", "Guard 2", { side: "ally", neutral: true, initiative: 1 }),
  ];
  const blocks = orderBlocks(list, new Set(["hero"]));
  assert.deepEqual(
    blocks.map((b) => (b.kind === "group" ? `${b.name}x${b.members.length}:${b.key}` : (b.c as { id: string }).id)),
    ["hero", "Goblinx3:g1", "w1", "g4", "g5", "Guardx2:n1"],
  );
  // Coming turns: from whoever is up, round the list; the next round starts where the list wraps.
  const e = { id: "e", name: "", round: 2, activeId: "w1", combatants: list } as never;
  const ahead = comingTurns(e);
  assert.deepEqual(ahead.order.map((x: { id: string }) => x.id), ["w1", "g4", "g5", "n1", "n2", "hero", "g1", "g2", "g3"]);
  assert.equal(ahead.nextRoundAt, 5);
  assert.deepEqual(comingTurns(e, true).order.map((x: { id: string }) => x.id), ["w1", "g4", "g5", "n1", "n2", "hero", "g1", "g2"]); // the defeated goblin is skipped
  assert.equal(comingTurns({ ...(e as object), activeId: "" } as never).nextRoundAt, 9);
  assert.deepEqual([isBloodied(c("a", "A", { hp: 4, maxHp: 7 })), isBloodied(c("a", "A", { hp: 3, maxHp: 7 })), isBloodied(c("a", "A", { hp: 0 }))], [false, true, false]);
  assert.deepEqual(effectBadge({ id: "x", name: "Fire", dice: "2d6+2", rounds: 1 }), { text: "2d6+2 Fire · 1", damage: true });
  assert.deepEqual(effectBadge({ id: "x", name: "Poisoned", rounds: 3 }), { text: "Poisoned · 3", damage: false });
  assert.deepEqual(effectBadge({ id: "x", name: "Cold" }), { text: "Cold", damage: true });
});
