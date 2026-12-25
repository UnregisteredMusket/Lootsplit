// NPC and enemy stat blocks (character builder phase 4; owner 2026-12-24: "This system should also
// be able to generate stat blocks for NPCs and be used as a DM tool to build out enemies and NPCs",
// then "Build it with your suggestions": stat blocks are DM-only).
//
// Three starts, one result:
// - from a target challenge rating, a role and a creature type (`fromTarget`);
// - from classes, through the character builder's own rules (`fromBuild`);
// - from an existing creature, bundled Open5e or a campaign pack (`fromCreatureRow`), optionally
//   scaled to another challenge rating (`scaleBlock`).
// Every block prints (`statBlockText`) in the layout the encounter tools already read
// (statblock.mjs for AC, HP, CR and XP; turn.ts for traits, actions and attacks), so a built
// creature runs in the tracker like an imported one. `challengeRating` works the rating out from
// the numbers, so an edited block always shows what its numbers are worth.
//
// The guideline numbers below are Lootsplitter's own formulas, fitted to the familiar 5e curve;
// they are suggestions, never limits. XP by rating comes from SRD 5.2.1 (encounter-xp.ts).
import { CR_XP } from "../quire/encounter-xp.ts";
import { ABILITIES, STANDARD_ARRAY, blankBuild, modifier, signed, type AbilityKey, type BuildResult, type CharacterBuild, type ClassRules, type SpellRules } from "./rules.ts";
import { resourcePackSchema, type ResourcePack } from "../quire/resource-packs.ts";

export const CR_STEPS: readonly number[] = CR_XP.map(([cr]) => cr);
export const SIZES = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"] as const;
export type Size = (typeof SIZES)[number];
const HIT_DIE: Record<Size, number> = { Tiny: 4, Small: 6, Medium: 8, Large: 10, Huge: 12, Gargantuan: 20 };
/** The creature types of the SRD (5.1 and 5.2). */
export const CREATURE_TYPES = ["Aberration", "Beast", "Celestial", "Construct", "Dragon", "Elemental", "Fey", "Fiend", "Giant", "Humanoid", "Monstrosity", "Ooze", "Plant", "Undead"] as const;
export const ROLES = {
  soldier: "Soldier — stands in the line: good armor, steady damage",
  brute: "Brute — hits hard and soaks damage, easier to hit",
  skirmisher: "Skirmisher — fast, slips away, lighter on hit points",
  artillery: "Artillery — attacks from range, fragile up close",
  spellcaster: "Spellcaster — magic attacks and a saving-throw power",
  leader: "Leader — fights well and helps its allies",
} as const;
export type Role = keyof typeof ROLES;

export type BlockEntry = { name: string; text: string };
export type StatBlock = {
  name: string;
  size: Size;
  type: string;
  alignment: string;
  ac: number;
  acNote: string;
  hp: number;
  /** "8d8 + 16", or "" when the source gives only the total. */
  hitDice: string;
  speed: string;
  scores: Record<AbilityKey, number>;
  /** Proficient saving throws. */
  saves: AbilityKey[];
  skills: { name: string; bonus: number }[];
  senses: string;
  languages: string;
  /** Proficiency bonus shown in the block (from the rating it was built for). */
  proficiency: number;
  traits: BlockEntry[];
  actions: BlockEntry[];
  bonusActions: BlockEntry[];
  reactions: BlockEntry[];
  /** Where it came from: built in Lootsplitter, or the book (and licence) it is based on. */
  source: string;
};

const FRACTION_HP: Record<number, number> = { 0: 4, 0.125: 21, 0.25: 42, 0.5: 60 };
const FRACTION_DPR: Record<number, number> = { 0: 1, 0.125: 3, 0.25: 5, 0.5: 7 };
/** Suggested numbers for a challenge rating: proficiency, AC, HP, attack bonus, damage per round, save DC. */
export function guideline(cr: number) {
  const prof = cr < 1 ? 2 : 2 + Math.floor((cr - 1) / 4);
  const mod = cr < 1 ? 1 : Math.min(5, 2 + Math.floor(cr / 5));
  const ac = cr <= 3 ? 13 : Math.min(19, 13 + Math.floor((cr - 1) / 3));
  const hp = cr in FRACTION_HP ? FRACTION_HP[cr] : cr <= 20 ? 15 * cr + 63 : 25 * (cr - 20) + 363;
  const damage = cr in FRACTION_DPR ? FRACTION_DPR[cr] : 6 * cr + 5;
  return { prof, mod, ac, hp, attack: prof + mod, damage, dc: 8 + prof + mod };
}

const nearestStep = (index: number) => Math.max(0, Math.min(CR_STEPS.length - 1, Math.round(index)));
/** The highest rating whose guideline value is at most `value` (index into CR_STEPS). */
function stepFor(value: number, of: (cr: number) => number) {
  let best = 0;
  CR_STEPS.forEach((cr, i) => {
    if (of(cr) <= value) best = i;
  });
  return best;
}
export const crLabel = (cr: number) => (cr === 0.125 ? "1/8" : cr === 0.25 ? "1/4" : cr === 0.5 ? "1/2" : String(cr));
export const xpFor = (cr: number) => CR_XP.find(([c]) => c === cr)?.[1] ?? 0;

/** The average damage a round from a block's actions: its best attack times its Multiattack count. */
export function damagePerRound(block: Pick<StatBlock, "actions">) {
  const hits = block.actions.map((a) => ({ a, avg: [...a.text.matchAll(/Hit:\s*(\d+)\s*\(/gi)].reduce((n, m) => n + Number(m[1]), 0) + [...a.text.matchAll(/plus\s+(\d+)\s*\(/gi)].reduce((n, m) => n + Number(m[1]), 0) }));
  const multi = block.actions.find((a) => /^multiattack/i.test(a.name));
  const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5 };
  const count = multi ? (words[/\b(two|three|four|five)\b/i.exec(multi.text)?.[1].toLowerCase() ?? ""] ?? Number(/(\d+)\s+attacks/i.exec(multi.text)?.[1] ?? 1)) : 1;
  const best = Math.max(0, ...hits.map((h) => h.avg));
  // A saving-throw power ("takes 22 (4d10) damage") counts when it beats the attacks.
  const save = Math.max(0, ...block.actions.map((a) => Number(/(\d+)\s*\(\d+d\d+[^)]*\)\s*\w*\s*damage/i.exec(a.text)?.[1] ?? 0) * (/recharge/i.test(a.name) ? 0.75 : 1)));
  return Math.max(best * count, save);
}
const bestAttack = (block: Pick<StatBlock, "actions">) => Math.max(-99, ...block.actions.map((a) => Number(/([+-]\d+)\s+to hit/i.exec(a.text)?.[1] ?? -99)));
const bestDc = (block: Pick<StatBlock, "actions" | "traits">) => Math.max(0, ...[...block.actions, ...block.traits].map((a) => Number(/DC\s*(\d+)/.exec(a.text)?.[1] ?? 0)));

/**
 * The challenge rating a block's numbers are worth: a defensive rating from hit points (moved one
 * step for every 2 points of AC above or below the guideline) and an offensive one from damage a
 * round (moved one step for every 2 points of attack bonus, or save DC, off the guideline),
 * averaged. Returns the rating and both halves for the review.
 */
export function challengeRating(block: StatBlock) {
  const defBase = stepFor(block.hp, (cr) => guideline(cr).hp);
  const defensive = nearestStep(defBase + (block.ac - guideline(CR_STEPS[defBase]).ac) / 2);
  const dpr = damagePerRound(block);
  const offBase = stepFor(dpr, (cr) => guideline(cr).damage);
  const attack = bestAttack(block);
  const dc = bestDc(block);
  const g = guideline(CR_STEPS[offBase]);
  const shift = attack > -99 ? (attack - g.attack) / 2 : dc ? (dc - g.dc) / 2 : 0;
  const offensive = nearestStep(offBase + shift);
  const cr = CR_STEPS[nearestStep((defensive + offensive) / 2)];
  return { cr, defensive: CR_STEPS[defensive], offensive: CR_STEPS[offensive], damagePerRound: Math.round(dpr) };
}

const dieAverage = (die: number) => (die + 1) / 2;
/** Dice for an average: "2d8 + 3" and the average they give (rounded down, as printed). */
export function diceFor(average: number, die: number, bonus: number) {
  const count = Math.max(1, Math.round((average - bonus) / dieAverage(die)));
  const avg = Math.max(1, Math.floor(count * dieAverage(die)) + bonus);
  return { avg, dice: `${count}d${die}${bonus ? ` ${bonus > 0 ? "+" : "−"} ${Math.abs(bonus)}` : ""}` };
}
/** Hit dice for a total: the count of the size's die plus Constitution, and the total they give. */
export function hitDiceFor(hp: number, size: Size, con: number) {
  const die = HIT_DIE[size];
  const mod = modifier(con);
  const count = Math.max(1, Math.round(hp / (dieAverage(die) + mod || 1)));
  const total = Math.max(1, Math.floor(count * dieAverage(die)) + count * mod);
  return { hp: total, hitDice: `${count}d${die}${mod ? ` ${mod > 0 ? "+" : "−"} ${Math.abs(mod * count)}` : ""}` };
}
const attackCount = (cr: number) => (cr < 3 ? 1 : cr < 11 ? 2 : cr < 20 ? 3 : 4);
const COUNT = ["", "one", "two", "three", "four", "five"];

/** A new block for a target rating, role and type. Names and wording are Lootsplitter's own. */
export function fromTarget(opts: { name: string; cr: number; role: Role; type: string; size: Size }): StatBlock {
  // Roles trade hit points, armour and damage; the hit points are then nudged until the block's
  // own numbers rate at the target, so the role never moves the challenge.
  let factor = 1;
  let block = targetBlock(opts, factor);
  const want = CR_STEPS.indexOf(opts.cr);
  for (let i = 0; i < 24; i++) {
    const got = CR_STEPS.indexOf(challengeRating(block).cr);
    if (got === want) break;
    factor *= got > want ? 0.93 : 1.07;
    block = targetBlock(opts, factor);
  }
  return block;
}
function targetBlock(opts: { name: string; cr: number; role: Role; type: string; size: Size }, hpFactor: number): StatBlock {
  const { cr, role, size } = opts;
  const g = guideline(cr);
  const tweak = { soldier: { hp: 1, ac: 1, dmg: 1 }, brute: { hp: 1.2, ac: -2, dmg: 1.15 }, skirmisher: { hp: 0.9, ac: 0, dmg: 1 }, artillery: { hp: 0.8, ac: -1, dmg: 1.05 }, spellcaster: { hp: 0.8, ac: -1, dmg: 1 }, leader: { hp: 1, ac: 0, dmg: 0.9 } }[role];
  const primary: AbilityKey = role === "brute" || role === "soldier" ? "str" : role === "spellcaster" ? (opts.type === "Fiend" || opts.type === "Fey" ? "cha" : opts.type === "Celestial" ? "wis" : "int") : role === "leader" ? "cha" : "dex";
  const scores: Record<AbilityKey, number> = { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 10 };
  scores[primary] = 10 + 2 * g.mod;
  scores.con = Math.max(scores.con, 10 + 2 * Math.max(0, g.mod - 1));
  if (primary !== "dex") scores.dex = 12 + (role === "soldier" ? 0 : 2);
  if (role === "leader") scores.str = 10 + 2 * g.mod;
  const dice = hitDiceFor(Math.round(g.hp * tweak.hp * hpFactor), size, scores.con);
  const mod = modifier(scores[role === "leader" ? "str" : primary]);
  const n = attackCount(cr);
  const perAttack = (g.damage * tweak.dmg) / n;
  const toHit = g.prof + mod;
  const dc = 8 + g.prof + modifier(scores[primary]);
  const actions: BlockEntry[] = [];
  if (n > 1) actions.push({ name: "Multiattack", text: `The ${opts.name.toLowerCase() || "creature"} makes ${COUNT[n]} ${role === "spellcaster" ? "Arcane Bolt" : role === "artillery" ? "Longshot" : "Strike"} attacks.` });
  if (role === "spellcaster") {
    const d = diceFor(perAttack, 10, 0);
    actions.push({ name: "Arcane Bolt", text: `Ranged Spell Attack: ${signed(toHit)} to hit, range 120 ft., one target. Hit: ${d.avg} (${d.dice}) force damage.` });
    const burst = diceFor(g.damage * 0.9, 8, 0);
    actions.push({ name: "Binding Word (Recharge 5–6)", text: `Each creature of its choice in a 15-foot cube within 60 ft. makes a DC ${dc} Wisdom saving throw. On a failed save, a creature takes ${burst.avg} (${burst.dice}) psychic damage and is restrained until the end of its next turn; on a success it takes half the damage only.` });
  } else if (role === "artillery") {
    const d = diceFor(perAttack, 8, mod);
    actions.push({ name: "Longshot", text: `Ranged Weapon Attack: ${signed(toHit)} to hit, range 150/600 ft., one target. Hit: ${d.avg} (${d.dice}) piercing damage.` });
    const s = diceFor(perAttack * 0.8, 6, mod);
    actions.push({ name: "Close Strike", text: `Melee Weapon Attack: ${signed(toHit)} to hit, reach 5 ft., one target. Hit: ${s.avg} (${s.dice}) slashing damage.` });
  } else {
    const die = role === "brute" ? 12 : role === "skirmisher" ? 6 : 8;
    const d = diceFor(perAttack, die, mod);
    actions.push({ name: "Strike", text: `Melee Weapon Attack: ${signed(toHit)} to hit, reach ${size === "Large" || size === "Huge" || size === "Gargantuan" ? 10 : 5} ft., one target. Hit: ${d.avg} (${d.dice}) ${role === "brute" ? "bludgeoning" : "slashing"} damage.` });
  }
  const traits: BlockEntry[] = [];
  const bonusActions: BlockEntry[] = [];
  const reactions: BlockEntry[] = [];
  if (role === "skirmisher") bonusActions.push({ name: "Slip Away", text: "It takes the Disengage or Hide action." });
  if (role === "brute") traits.push({ name: "Crushing Momentum", text: "If it moves at least 20 feet straight toward a target and then hits it with a Strike on the same turn, the target must succeed on a DC " + dc + " Strength saving throw or be knocked prone." });
  if (role === "soldier") reactions.push({ name: "Shield Wall", text: `When a creature it can see hits an ally within 5 feet of it, it adds 2 to that ally's AC against the attack, possibly causing it to miss.` });
  if (role === "leader") bonusActions.push({ name: "Rally", text: `One ally within 30 feet that can hear it gains ${Math.max(2, g.prof * 2)} temporary hit points and can use its reaction to make one weapon attack.` });
  const block: StatBlock = {
    name: opts.name || "New creature",
    size,
    type: opts.type.toLowerCase(),
    alignment: "any alignment",
    ac: Math.max(8, g.ac + tweak.ac),
    acNote: role === "spellcaster" ? "" : role === "soldier" ? "armor and shield" : "natural armor",
    hp: dice.hp,
    hitDice: dice.hitDice,
    speed: role === "skirmisher" ? "40 ft." : "30 ft.",
    scores,
    saves: cr >= 5 ? [primary, "con"].filter((k, i, a) => a.indexOf(k) === i) as AbilityKey[] : [],
    skills: role === "skirmisher" || role === "artillery" ? [{ name: "Stealth", bonus: modifier(scores.dex) + g.prof }, { name: "Perception", bonus: modifier(scores.wis) + g.prof }] : role === "leader" ? [{ name: "Persuasion", bonus: modifier(scores.cha) + g.prof }] : [{ name: "Perception", bonus: modifier(scores.wis) + g.prof }],
    senses: "",
    languages: opts.type === "Beast" ? "—" : "Common",
    proficiency: g.prof,
    traits,
    actions,
    bonusActions,
    reactions,
    source: `Built in Lootsplitter for challenge ${crLabel(cr)} (${role})`,
  };
  return block;
}

/** Scale a block to another rating: hit points, damage, attack bonuses and DCs follow the guideline. */
export function scaleBlock(block: StatBlock, toCr: number): StatBlock {
  // Each half of the rating moves by the same number of steps, so a creature that was tough but
  // weak (or the reverse) stays that way at the new rating.
  const rated = challengeRating(block);
  const shift = CR_STEPS.indexOf(toCr) - CR_STEPS.indexOf(rated.cr);
  const step = (cr: number) => CR_STEPS[nearestStep(CR_STEPS.indexOf(cr) + shift)];
  const a = guideline(rated.cr),
    b = guideline(toCr);
  // Hit points land on the new defensive rating's guideline, keeping up to a quarter of the
  // creature's own toughness or frailty.
  const within = Math.min(1.25, Math.max(0.75, block.hp / guideline(rated.defensive).hp));
  const hpTarget = guideline(step(rated.defensive)).hp * within;
  // More attacks at higher ratings (one Multiattack added when it had none), smaller hits each.
  const hadMulti = block.actions.some((x) => /^multiattack/i.test(x.name));
  const attacks = block.actions.filter((x) => /to hit/i.test(x.text));
  const addMulti = !hadMulti && attacks.length > 0 && attackCount(toCr) > 1;
  const dmgRatio = guideline(step(rated.offensive)).damage / Math.max(1, guideline(rated.offensive).damage) / (addMulti ? attackCount(toCr) : 1),
    attackShift = b.attack - a.attack,
    dcShift = b.dc - a.dc;
  const scaleText = (text: string) =>
    text
      .replace(/([+-]\d+)(\s+to hit)/gi, (_m, n, rest) => `${signed(Number(n) + attackShift)}${rest}`)
      .replace(/DC\s*(\d+)/g, (_m, n) => `DC ${Number(n) + dcShift}`)
      .replace(/(\d+)\s*\((\d+)d(\d+)(?:\s*([+−-])\s*(\d+))?\)/g, (_m, _avg, count, die, sign, bonus) => {
        const extra = bonus ? (sign === "+" ? 1 : -1) * Number(bonus) : 0;
        const avg = Math.floor(Number(count) * dieAverage(Number(die))) + extra;
        const d = diceFor(avg * dmgRatio, Number(die), extra);
        return `${d.avg} (${d.dice})`;
      });
  const scaled = (list: BlockEntry[]) => list.map((e) => ({ ...e, text: scaleText(e.text) }));
  const multi: BlockEntry[] = addMulti ? [{ name: "Multiattack", text: `The ${block.name.toLowerCase()} makes ${COUNT[attackCount(toCr)]} ${attacks[0].name} attacks.` }] : [];
  const size = block.size;
  const withHp = (hp: number) => (block.hitDice ? hitDiceFor(Math.round(hp), size, block.scores.con) : { hp: Math.max(1, Math.round(hp)), hitDice: "" });
  const make = (hp: number): StatBlock => ({
    ...block,
    ac: Math.max(5, block.ac + (b.ac - a.ac)),
    ...withHp(hp),
    proficiency: b.prof,
    skills: block.skills.map((s) => ({ ...s, bonus: s.bonus + (b.prof - a.prof) })),
    traits: scaled(block.traits),
    actions: [...multi, ...scaled(block.actions)],
    bonusActions: scaled(block.bonusActions),
    reactions: scaled(block.reactions),
    source: `${block.source}; scaled to challenge ${crLabel(toCr)} in Lootsplitter`,
  });
  // As with a new block: nudge the hit points until the numbers rate at the target.
  let hp = hpTarget;
  let out = make(hp);
  const want = CR_STEPS.indexOf(toCr);
  for (let i = 0; i < 24; i++) {
    const got = CR_STEPS.indexOf(challengeRating(out).cr);
    if (got === want) break;
    hp *= got > want ? 0.93 : 1.07;
    out = make(hp);
  }
  return out;
}

type Row = Record<string, any>;
/** An Open5e creature row (bundled or live) as a block, with its book's credit. */
export function fromCreatureRow(row: Row, credit: string): StatBlock {
  const a = row.ability_scores ?? {};
  const speed = row.speed && typeof row.speed === "object" ? Object.entries(row.speed).filter(([k, v]) => k !== "unit" && k !== "hover" && typeof v === "number").map(([k, v]) => (k === "walk" ? `${v} ft.` : `${k} ${v} ft.`)).join(", ") : String(row.speed ?? "30 ft.");
  const entries = (list: unknown): BlockEntry[] => (Array.isArray(list) ? list : []).map((e: any) => ({ name: String(e?.name ?? "").slice(0, 80), text: String(e?.desc ?? "").slice(0, 4000) })).filter((e) => e.name);
  const actions = entries(row.actions);
  const isBonus = (e: BlockEntry) => /^bonus action/i.test(e.text);
  const isReaction = (e: BlockEntry) => /^reaction/i.test(e.text);
  const prof = Math.max(2, guideline(Number(row.challenge_rating) || 0).prof);
  return {
    name: String(row.name ?? "Creature"),
    size: (SIZES as readonly string[]).includes(row.size?.name) ? row.size.name : "Medium",
    type: String(row.type?.name ?? row.type ?? "").toLowerCase(),
    alignment: String(row.alignment ?? ""),
    ac: Number(row.armor_class) || 10,
    acNote: String(row.armor_detail ?? ""),
    hp: Number(row.hit_points) || 1,
    hitDice: String(row.hit_dice ?? ""),
    speed: speed || "30 ft.",
    scores: { str: a.strength ?? 10, dex: a.dexterity ?? 10, con: a.constitution ?? 10, int: a.intelligence ?? 10, wis: a.wisdom ?? 10, cha: a.charisma ?? 10 },
    saves: [],
    skills: [],
    senses: "",
    languages: String(row.languages?.as_string ?? row.languages ?? ""),
    proficiency: prof,
    traits: entries(row.traits),
    actions: actions.filter((e) => !isBonus(e) && !isReaction(e)),
    bonusActions: [...entries(row.bonus_actions), ...actions.filter(isBonus)],
    reactions: [...entries(row.reactions), ...actions.filter(isReaction)],
    source: `Based on ${row.name} · ${credit}`,
  };
}

const WEAPONS = {
  str: { name: "Longsword", die: 8, kind: "slashing", reach: "reach 5 ft." },
  dex: { name: "Shortbow", die: 6, kind: "piercing", reach: "range 80/320 ft." },
};
/**
 * A block from a character the builder made (an NPC with class levels). The numbers are the
 * build's own; AC follows the armour the classes can wear unless the build's AC is higher; the
 * weapon follows the better of Strength and Dexterity; casters get a Spellcasting trait with
 * their spells and slots.
 */
export function fromBuild(result: BuildResult, classes: ClassRules[], opts: { name: string; type?: string; size?: Size }): StatBlock {
  const s = result.scores;
  const prof = 2 + Math.floor((Math.max(1, result.level) - 1) / 4);
  const armor = classes.map((c) => c.armor.toLowerCase()).join(" ");
  const dexMod = modifier(s.dex);
  const built = Number(result.sheet.armorClass) || 10 + dexMod;
  const worn = /heavy/.test(armor) ? { ac: 16, note: "chain mail" } : /medium/.test(armor) ? { ac: 14 + Math.min(2, dexMod), note: "scale mail" } : /light/.test(armor) ? { ac: 11 + dexMod, note: "leather armor" } : { ac: 10 + dexMod, note: "" };
  const shield = /shield/.test(armor) && s.str >= s.dex;
  const ac = Math.max(built, worn.ac + (shield ? 2 : 0));
  const key: "str" | "dex" = s.str >= s.dex ? "str" : "dex";
  const w = WEAPONS[key];
  const mod = modifier(s[key]);
  const features = result.sheet.features;
  const extra = /Three Extra Attacks/i.test(features) ? 4 : /Two Extra Attacks/i.test(features) ? 3 : /Extra Attack/i.test(features) ? 2 : 1;
  const actions: BlockEntry[] = [];
  if (extra > 1) actions.push({ name: "Multiattack", text: `${opts.name || "It"} makes ${COUNT[extra]} ${w.name} attacks.` });
  const avg = Math.floor(dieAverage(w.die)) + mod;
  actions.push({ name: w.name, text: `${key === "str" ? "Melee" : "Ranged"} Weapon Attack: ${signed(prof + mod)} to hit, ${w.reach}, one target. Hit: ${avg} (1d${w.die}${mod ? ` ${mod > 0 ? "+" : "−"} ${Math.abs(mod)}` : ""}) ${w.kind} damage.` });
  const traits: BlockEntry[] = [];
  const caster = classes.find((c) => c.caster !== "NONE");
  if (caster && result.spells.length) {
    const ability = (["int", "wis", "cha"] as AbilityKey[]).reduce((best, k) => (s[k] > s[best] ? k : best), "int" as AbilityKey);
    const abilityName = ABILITIES.find((a) => a.key === ability)!.name;
    const castMod = modifier(s[ability]);
    const byLevel = new Map<number, string[]>();
    for (const sp of result.spells) byLevel.set(sp.level, [...(byLevel.get(sp.level) ?? []), sp.name.toLowerCase()]);
    const slotFor = (lv: number) => result.slots.find((x) => x.level === lv)?.max ?? (result.pact.level === lv ? result.pact.count : 0);
    const lines = [...byLevel.entries()].sort((a, b) => a[0] - b[0]).map(([lv, names]) => (lv === 0 ? `Cantrips (at will): ${names.join(", ")}` : `Level ${lv} (${slotFor(lv)} slot${slotFor(lv) === 1 ? "" : "s"}): ${names.join(", ")}`));
    traits.push({ name: "Spellcasting", text: `It casts spells using ${abilityName} (spell save DC ${8 + prof + castMod}, ${signed(prof + castMod)} to hit with spell attacks). ${lines.join(". ")}.` });
    const bolt = /Fire Bolt|Eldritch Blast|Sacred Flame|Ray of Frost|Toll the Dead/i.exec(result.spells.filter((x) => x.level === 0).map((x) => x.name).join(" | "));
    if (bolt) {
      const dice = 1 + (result.level >= 5 ? 1 : 0) + (result.level >= 11 ? 1 : 0) + (result.level >= 17 ? 1 : 0);
      const die = /Eldritch/i.test(bolt[0]) ? 10 : /Ray of Frost|Sacred/i.test(bolt[0]) ? 8 : 10;
      const avgSpell = Math.floor(dice * dieAverage(die));
      actions.push({ name: bolt[0], text: `Ranged Spell Attack: ${signed(prof + castMod)} to hit, range 120 ft., one target. Hit: ${avgSpell} (${dice}d${die}) ${/Fire/i.test(bolt[0]) ? "fire" : /Frost/i.test(bolt[0]) ? "cold" : /Eldritch/i.test(bolt[0]) ? "force" : "radiant"} damage.` });
    }
  }
  // The class features by name (their full text stays on the character sheet).
  // The builder writes each feature as "Name (Class 3). Text" (species traits "Name (Species). Text").
  const names = [...features.matchAll(/^([A-Z][^()\n.]{2,60}) \([^)\n]+? \d+\)\./gm)].map((m) => m[1].trim()).filter((n) => !/^(Spellcasting|Pact Magic|Proficiencies|Extra Attack|Two Extra Attacks|Three Extra Attacks)$/i.test(n));
  const unique = [...new Set(names)].slice(0, 12);
  if (unique.length) traits.push({ name: "Class Features", text: `${result.sheet.classLevel}: ${unique.join(", ")}. See the character sheet for each feature's text.` });
  const saves = (Object.entries(result.sheet.saves) as [AbilityKey, string][]).filter(([k, v]) => Number(v) > modifier(s[k])).map(([k]) => k);
  return {
    name: opts.name || result.sheet.name || "NPC",
    size: opts.size ?? "Medium",
    type: (opts.type || "Humanoid").toLowerCase() + (result.sheet.race ? ` (${result.sheet.race.toLowerCase()})` : ""),
    alignment: "any alignment",
    ac,
    acNote: ac === built && ac !== worn.ac + (shield ? 2 : 0) ? "" : [worn.note, shield ? "shield" : ""].filter(Boolean).join(", "),
    hp: Number(result.sheet.hitPoints) || 1,
    hitDice: result.sheet.hitDice,
    speed: result.sheet.speed || "30 ft.",
    scores: s,
    saves,
    skills: result.sheet.skills.map((k) => ({ name: k.name, bonus: Number(k.bonus) || 0 })).filter((k) => k.bonus > 0).slice(0, 8),
    senses: "",
    languages: "Common",
    proficiency: prof,
    traits,
    actions,
    bonusActions: [],
    reactions: [],
    source: `Built in Lootsplitter from ${result.sheet.classLevel}`,
  };
}

/**
 * A quick build for an NPC with class levels: the standard array in the class's primary
 * abilities (then Constitution and Dexterity), every Ability Score Improvement as +2 to the
 * primary ability (up to 20), average hit points, and spells chosen for it (attack cantrips
 * first, then spells spread over the levels it can cast). The DM can open it in the full
 * character builder afterwards for anything finer.
 */
export function npcBuild(cls: ClassRules, level: number, opts: { edition: "2024" | "2014"; subclass?: string; spells?: Map<string, SpellRules>; allowance?: { cantrips: number; prepared: number; maxLevel: number } }): CharacterBuild {
  const order: AbilityKey[] = [...cls.primaryAbilities.abilities];
  for (const k of ["con", "dex", "wis", "str", "cha", "int"] as AbilityKey[]) if (!order.includes(k)) order.push(k);
  const base = Object.fromEntries(order.map((k, i) => [k, STANDARD_ARRAY[i]])) as Record<AbilityKey, number>;
  const build: CharacterBuild = { ...blankBuild(), edition: opts.edition, name: "", classes: [{ key: cls.key, levels: level, ...(opts.subclass ? { subclass: opts.subclass } : {}) }], scores: { method: "standard", base } };
  const top = order[0];
  let score = base[top];
  build.improvements = cls.asiLevels.filter((l) => l <= level).map((l) => {
    const add = Math.max(0, Math.min(2, 20 - score));
    score += add;
    const second = order[1];
    return { slot: `${cls.key}@${l}`, kind: "asi" as const, asi: add === 2 ? { [top]: 2 } : add === 1 ? { [top]: 1, [second]: 1 } : { [second]: 2 } };
  });
  const allow = opts.allowance;
  if (opts.spells && allow && (allow.cantrips || allow.prepared)) {
    const mine = [...opts.spells.values()].filter((sp) => sp.classes.some((c) => c.toLowerCase() === cls.name.toLowerCase()));
    const attackFirst = (a: SpellRules, b: SpellRules) => Number(/spell attack|saving throw/i.test(b.desc)) - Number(/spell attack|saving throw/i.test(a.desc)) || a.name.localeCompare(b.name);
    const cantrips = mine.filter((sp) => sp.level === 0).sort(attackFirst).slice(0, allow.cantrips);
    const levels = Array.from({ length: allow.maxLevel }, (_, i) => allow.maxLevel - i);
    const pools = new Map(levels.map((l) => [l, mine.filter((sp) => sp.level === l).sort(attackFirst)]));
    const chosen: SpellRules[] = [];
    for (let round = 0; chosen.length < allow.prepared && round < 40; round++)
      for (const l of levels) {
        const next = pools.get(l)?.[round];
        if (next && chosen.length < allow.prepared) chosen.push(next);
      }
    build.spells = { [cls.key]: [...cantrips, ...chosen].map((sp) => sp.key) };
  }
  return build;
}

const NAMES: Record<AbilityKey, string> = { str: "Str", dex: "Dex", con: "Con", int: "Int", wis: "Wis", cha: "Cha" };
/** The printed block, in the layout the encounter tools read back. */
export function statBlockText(block: StatBlock): string {
  const rated = challengeRating(block);
  const lines = [
    block.name,
    [`${block.size} ${block.type}`.trim(), block.alignment].filter(Boolean).join(", "),
    `Armor Class ${block.ac}${block.acNote ? ` (${block.acNote})` : ""}`,
    `Hit Points ${block.hp}${block.hitDice ? ` (${block.hitDice})` : ""}`,
    `Speed ${block.speed}`,
    "STR DEX CON INT WIS CHA",
    ABILITIES.map((a) => `${block.scores[a.key]} (${signed(modifier(block.scores[a.key]))})`).join(" "),
  ];
  if (block.saves.length) lines.push(`Saving Throws ${block.saves.map((k) => `${NAMES[k]} ${signed(modifier(block.scores[k]) + block.proficiency)}`).join(", ")}`);
  if (block.skills.length) lines.push(`Skills ${block.skills.map((s) => `${s.name} ${signed(s.bonus)}`).join(", ")}`);
  const perception = block.skills.find((s) => s.name === "Perception")?.bonus ?? modifier(block.scores.wis);
  lines.push(`Senses ${[block.senses, `passive Perception ${10 + perception}`].filter(Boolean).join(", ")}`);
  lines.push(`Languages ${block.languages || "—"}`);
  lines.push(`Challenge ${crLabel(rated.cr)} (${xpFor(rated.cr).toLocaleString("en-US")} XP)`);
  lines.push(`Proficiency Bonus ${signed(block.proficiency)}`);
  const section = (title: string, list: BlockEntry[]) => (list.length ? ["", title, ...list.map((e) => `${e.name}. ${e.text}`)] : []);
  lines.push(...section("Traits", block.traits), ...section("Actions", block.actions), ...section("Bonus Actions", block.bonusActions), ...section("Reactions", block.reactions));
  lines.push("", `Source: ${block.source}`);
  return lines.join("\n");
}

/** Every block a creature pack entry needs: its printed text and the numbers the encounter builder reads. */
export const CREATURE_PACK_ID = "lootsplitter-campaign-creatures";
export const CREATURE_PACK_TITLE = "Campaign creatures";
function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
/**
 * The DM-only resource pack a save adds: the given blocks as creatures, in the same pack family
 * ("Campaign creatures") so the encounter builder's Imported campaign creatures lists them.
 */
export function creaturePack(saves: { block: StatBlock; text: string }[], id: () => string): ResourcePack {
  const entries = saves.map(({ block, text }) => {
    // The DM may have edited the printed text: its numbers are what gets saved.
    const read = readBlockText(text) ?? block;
    const { cr } = challengeRating(read);
    return {
      kind: "creature" as const,
      id: id(),
      name: read.name.slice(0, 120),
      text: text.slice(0, 14000),
      sources: [{ book: block.source.slice(0, 200), pdfPage: 1, printedPage: null }],
      warnings: [],
      tags: ["Monsters", block.type.split(" ")[0] || "creature", "Built in Lootsplitter"].map((t) => t.slice(0, 80)),
      stats: { ac: read.ac, hp: read.hp, cr, xp: xpFor(cr), initiativeBonus: modifier(read.scores.dex) },
    };
  });
  return resourcePackSchema.parse({
    format: "lootsplit.resource-pack",
    version: 1,
    id: CREATURE_PACK_ID,
    revision: `${new Date().toISOString().slice(0, 10)}-${hash(JSON.stringify(entries.map(({ id: _id, ...e }) => e)))}`,
    title: entries.length === 1 ? `${CREATURE_PACK_TITLE}: ${entries[0].name}`.slice(0, 200) : `${CREATURE_PACK_TITLE} (${entries.length})`,
    description: "Stat blocks the DM built in Lootsplitter's stat block builder.",
    attribution: "Built in Lootsplitter. A block based on a book creature names that book and its licence.",
    entries,
  });
}

/**
 * The numbers of a printed block (as statBlockText writes it, possibly edited): name, AC, HP,
 * Dexterity and the "Name. Text" entries, enough to rate it. Null when AC or HP can't be read.
 */
export function readBlockText(text: string): StatBlock | null {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const ac = /^Armor Class\s+(\d+)/im.exec(text);
  const hp = /^Hit Points\s+(\d+)/im.exec(text);
  if (!lines[0] || !ac || !hp) return null;
  const scoreLine = lines.findIndex((l) => /^STR\s+DEX/i.test(l));
  const nums = scoreLine >= 0 ? [...(lines[scoreLine + 1] ?? "").matchAll(/(\d+)\s*\(/g)].map((m) => Number(m[1])) : [];
  const scores = Object.fromEntries(ABILITIES.map((a, i) => [a.key, nums[i] ?? 10])) as Record<AbilityKey, number>;
  const sections: Record<string, BlockEntry[]> = { traits: [], actions: [], "bonus actions": [], reactions: [] };
  let section = "";
  for (const line of lines) {
    const head = line.toLowerCase();
    if (head in sections) {
      section = head;
      continue;
    }
    const m = /^([A-Z][^.\n]{0,80}?)\.\s+(.+)$/.exec(line);
    if (section && m) sections[section].push({ name: m[1], text: m[2] });
  }
  return { name: lines[0], size: "Medium", type: "", alignment: "", ac: Number(ac[1]), acNote: "", hp: Number(hp[1]), hitDice: "", speed: "", scores, saves: [], skills: [], senses: "", languages: "", proficiency: 2, traits: sections.traits, actions: sections.actions, bonusActions: sections["bonus actions"], reactions: sections.reactions, source: "" };
}
