// Battle tracker logic for running an encounter (owner, 2026-12-18: faster than paper on the
// fly). Pure functions over the saved encounter body; the DM stays in control of every value
// ("a tool, not a game": nothing here applies a game consequence by itself).
import type { z } from "zod";
import type { combatantSchema, encounterSchema } from "./model.mjs";

type Combatant = z.infer<typeof combatantSchema>;
type Encounter = z.infer<typeof encounterSchema>;

/** The SRD conditions, plus Concentration, offered as tap choices. The stored text stays free. */
export const CONDITION_CHOICES = [
  "Blinded",
  "Charmed",
  "Deafened",
  "Exhaustion",
  "Frightened",
  "Grappled",
  "Incapacitated",
  "Invisible",
  "Paralyzed",
  "Petrified",
  "Poisoned",
  "Prone",
  "Restrained",
  "Stunned",
  "Unconscious",
  "Concentration",
] as const;

/**
 * The mark beside each combatant. The enemy mark was "✕" until 2026-12-18: at the start of a row
 * it read as a delete button (owner: "The X to delete an enemy is not working").
 */
export const SIDE_MARK = { ally: "◆", neutral: "■", enemy: "▲" } as const;
export const SIDES = ["ally", "neutral", "enemy"] as const;
export type Side = (typeof SIDES)[number];
export const SIDE_LABEL: Record<Side, string> = { ally: "Ally", neutral: "Neutral", enemy: "Enemy" };
/** Allied, neutral or enemy. Neutral is a flag beside the stored side (see model.mjs). */
export const sideOf = (c: { side: "ally" | "enemy"; neutral?: boolean }): Side => (c.neutral ? "neutral" : c.side);
/** The stored fields for a side: a neutral creature is stored as an ally with the flag. */
export const sideFields = (side: Side): { side: "ally" | "enemy"; neutral: true | undefined } =>
  side === "neutral" ? { side: "ally", neutral: true } : { side, neutral: undefined };
/** Changes one combatant's side, before or during the encounter. */
export function setSide(e: Encounter, id: string, side: Side): Encounter {
  return { ...e, combatants: e.combatants.map((c) => (c.id === id ? { ...c, ...sideFields(side) } : c)) };
}

/** The next free numbered name: "Goblin" first, then "Goblin 2", "Goblin 3". */
export function numberedName(e: Encounter, name: string): string {
  const base = name.replace(/\s+\d+$/, "").trim() || name;
  const taken = new Set(e.combatants.map((c) => c.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let number = 2;
  while (taken.has(`${base} ${number}`.toLowerCase())) number++;
  return `${base} ${number}`.slice(0, 120);
}
/** Adds one creature (from the enemy index) under the next free numbered name. */
export function addCreature(e: Encounter, creature: Combatant, id: string): Encounter {
  if (e.combatants.length >= 100) return e;
  return { ...e, combatants: [...e.combatants, { ...creature, id, name: numberedName(e, creature.name) }] };
}

/** The conditions text ("Prone, frightened") as a list, in the DM's own words and order. */
export function conditionList(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const hasCondition = (text: string, name: string) =>
  conditionList(text).some((part) => same(part, name));
/** Adds or removes one condition, keeping anything else the DM typed. Never above 500 characters. */
export function toggleCondition(text: string, name: string): string {
  const list = conditionList(text);
  const next = list.some((part) => same(part, name))
    ? list.filter((part) => !same(part, name))
    : [...list, name];
  const joined = next.join(", ");
  return joined.length > 500 ? text : joined;
}

/**
 * Damage (negative) or healing (positive) for one or more combatants, kept within 0 and each
 * one's maximum. Unknown ids are ignored.
 */
export function adjustHp(e: Encounter, ids: readonly string[], delta: number): Encounter {
  if (!Number.isSafeInteger(delta) || !delta) return e;
  const chosen = new Set(ids);
  return {
    ...e,
    combatants: e.combatants.map((c) =>
      chosen.has(c.id) ? { ...c, hp: Math.max(0, Math.min(c.maxHp, c.hp + delta)) } : c,
    ),
  };
}

const defeatedEnemy = (c: Combatant) => sideOf(c) === "enemy" && c.hp === 0;
/**
 * Next turn. With "skip defeated enemies" ticked, enemies at 0 HP are passed over (they stay in
 * the order and rejoin when healed); allies and player characters at 0 HP keep their turn. The
 * round goes up whenever the order wraps, as in `nextTurn`.
 */
export function advanceTurn(e: Encounter, skipDefeated: boolean): Encounter {
  const order = e.combatants;
  if (!order.length) return e;
  const current = order.findIndex((c) => c.id === e.activeId);
  let index = current,
    round = e.round;
  for (let step = 0; step < order.length; step++) {
    const next = (index + 1) % order.length;
    if (index >= 0 && next === 0) round++;
    index = next;
    if (!skipDefeated || !defeatedEnemy(order[index])) break;
  }
  // A new round: every lasting effect comes due, for the DM to deal with when they next pick
  // that combatant (pen and paper: Lootsplitter reminds, the DM rolls).
  const moved = { ...e, activeId: order[index].id, round };
  return round > e.round ? effectsDue(moved) : moved;
}
/** Previous turn, passing over defeated enemies the same way. Never below round 1. */
export function retreatTurn(e: Encounter, skipDefeated: boolean): Encounter {
  const order = e.combatants;
  if (!order.length) return e;
  let index = order.findIndex((c) => c.id === e.activeId),
    round = e.round;
  if (index < 0) index = 0;
  for (let step = 0; step < order.length; step++) {
    const previous = (index - 1 + order.length) % order.length;
    if (index === 0) round = Math.max(1, round - 1);
    index = previous;
    if (!skipDefeated || !defeatedEnemy(order[index])) break;
  }
  return { ...e, activeId: order[index].id, round };
}

/**
 * Initiative for enemies and neutral creatures that have none yet: a d20 plus each one's initiative modifier
 * (Virtual Mode). Scores already entered are kept. `d20` returns 1 to 20.
 */
export function rollEnemyInitiative(e: Encounter, d20: () => number): Encounter {
  return {
    ...e,
    combatants: e.combatants.map((c) =>
      sideOf(c) !== "ally" && c.initiative === null
        ? { ...c, initiative: d20() + c.initiativeBonus }
        : c,
    ),
  };
}

/** A copy of one combatant placed after it, named with the next free number ("Goblin 2"). */
export function duplicateCombatant(e: Encounter, id: string, newId: string): Encounter {
  const at = e.combatants.findIndex((c) => c.id === id);
  if (at < 0 || e.combatants.length >= 100) return e;
  const source = e.combatants[at];
  const base = source.name.replace(/\s+\d+$/, "").trim() || source.name;
  const taken = new Set(e.combatants.map((c) => c.name.toLowerCase()));
  let number = 2;
  while (taken.has(`${base} ${number}`.toLowerCase())) number++;
  const copy = { ...source, id: newId, name: `${base} ${number}`.slice(0, 120), initiative: null };
  return { ...e, combatants: [...e.combatants.slice(0, at + 1), copy, ...e.combatants.slice(at + 1)] };
}

export type PartyMember = {
  id: string;
  name: string;
  hp?: number;
  maxHp?: number;
  ac?: number;
  /** From the sheet: Dexterity modifier plus the sheet's initiative bonus. */
  initiativeBonus?: number;
  /** The conditions written on the sheet. */
  conditions?: string;
};
/**
 * Adds the party's characters as allies. A character already in the tracker (same id) is left
 * alone, so pressing it twice adds nobody twice. HP and AC come from the sheet when it has them.
 */
export function addParty(e: Encounter, members: readonly PartyMember[]): Encounter {
  const present = new Set(e.combatants.map((c) => c.id));
  const added: Combatant[] = [];
  for (const m of members) {
    if (present.has(m.id) || e.combatants.length + added.length >= 100) continue;
    const maxHp = Number.isSafeInteger(m.maxHp) && m.maxHp! > 0 ? m.maxHp! : 10;
    const hp = Number.isSafeInteger(m.hp) ? Math.max(0, Math.min(maxHp, m.hp!)) : maxHp;
    added.push({
      id: m.id,
      name: m.name.slice(0, 120) || "Character",
      side: "ally",
      hp,
      maxHp,
      ac: Number.isSafeInteger(m.ac) && m.ac! >= 0 && m.ac! <= 100 ? m.ac! : 10,
      initiative: null,
      initiativeBonus:
        Number.isSafeInteger(m.initiativeBonus) && Math.abs(m.initiativeBonus!) <= 100 ? m.initiativeBonus! : 0,
      conditions: (m.conditions ?? "").slice(0, 500),
      notes: "",
      cr: 0,
      xp: 0,
      source: "Party character",
      sourceKey: "",
    });
  }
  return added.length ? { ...e, combatants: [...e.combatants, ...added] } : e;
}

/** How a combatant is doing, for a rough state shown instead of numbers. */
export function roughState(hp: number, maxHp: number): "Healthy" | "Bloodied" | "Defeated" {
  if (hp <= 0) return "Defeated";
  return hp * 2 <= maxHp ? "Bloodied" : "Healthy";
}

// ---------------------------------------------------------------------------------------------
// Lasting effects: conditions and damage that last a number of rounds (owner, 2026-12-21).

export type Effect = NonNullable<Combatant["effects"]>[number];
/**
 * What the DM typed as one effect: "1d6 burning for 2 turns", "Stunned for 1 round", "2 poison",
 * "Blessed". The dice or number comes first, the name next, "for N turns" or "rounds" last; each
 * part but the name may be left out. Null when there is no name.
 */
export function parseEffect(text: string): { name: string; dice?: string; rounds?: number } | null {
  let rest = text.trim().replace(/\s+/g, " ");
  let rounds: number | undefined, dice: string | undefined;
  const lasting = /(?:^|\s)(?:for\s+)?(\d{1,3})\s*(?:turns?|rounds?)$/i.exec(rest);
  if (lasting) {
    rounds = Math.max(1, Math.min(999, Number(lasting[1])));
    rest = rest.slice(0, lasting.index).trim();
  }
  const rolled = /^(\d{0,2}d\d{1,4}(?:\s?[+-]\s?\d{1,4})?|\d{1,4})(?:\s+|$)/i.exec(rest);
  if (rolled) {
    dice = rolled[1].replace(/\s/g, "").toLowerCase();
    rest = rest.slice(rolled[0].length).trim();
  }
  const name = rest.replace(/\b(damage|each|every|per)\b\s*(turn|round)?/gi, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) return null;
  return { name: name[0].toUpperCase() + name.slice(1), ...(dice ? { dice } : {}), ...(rounds ? { rounds } : {}) };
}
/** "1d6 Burning, 2 turns left" as the tracker shows one effect (the owner counts them in turns). */
export function effectLabel(effect: Effect): string {
  const left = effect.rounds === undefined ? "until removed" : `${effect.rounds} ${effect.rounds === 1 ? "turn" : "turns"} left`;
  return `${effect.dice ? `${effect.dice} ` : ""}${effect.name}, ${left}`;
}
const mapEffects = (e: Encounter, id: string, change: (effects: Effect[]) => Effect[]): Encounter => ({
  ...e,
  combatants: e.combatants.map((c) => {
    if (c.id !== id) return c;
    const effects = change(c.effects ?? []);
    return { ...c, effects: effects.length ? effects : undefined };
  }),
});
/** Adds one effect to a combatant (twelve at most). It first comes due at the next round. */
export function addEffect(e: Encounter, id: string, effect: Omit<Effect, "id" | "due">, newId: string): Encounter {
  return mapEffects(e, id, (effects) => (effects.length >= 12 ? effects : [...effects, { ...effect, id: newId }]));
}
export function removeEffect(e: Encounter, id: string, effectId: string): Encounter {
  return mapEffects(e, id, (effects) => effects.filter((x) => x.id !== effectId));
}
/** The start of a round: every effect on every combatant still standing in the list comes due. */
export function effectsDue(e: Encounter): Encounter {
  if (!e.combatants.some((c) => c.effects?.length)) return e;
  return { ...e, combatants: e.combatants.map((c) => (c.effects?.length ? { ...c, effects: c.effects.map((x) => ({ ...x, due: true })) } : c)) };
}
/**
 * The DM has dealt with one due effect this round: it is no longer due and has one round fewer;
 * at none left it ends and is taken off. Damage is applied separately (the DM types what was
 * rolled). Returns the encounter and whether the effect ended.
 */
export function resolveEffect(e: Encounter, id: string, effectId: string): { encounter: Encounter; ended: boolean } {
  let ended = false;
  const encounter = mapEffects(e, id, (effects) =>
    effects.flatMap((x) => {
      if (x.id !== effectId) return [x];
      if (x.rounds !== undefined && x.rounds <= 1) {
        ended = true;
        return [];
      }
      return [{ ...x, due: undefined, ...(x.rounds !== undefined ? { rounds: x.rounds - 1 } : {}) }];
    }),
  );
  return { encounter, ended };
}
export const dueEffects = (c: Combatant): Effect[] => (c.effects ?? []).filter((x) => x.due);

/** The dice offered when a lasting effect is set up; how many of one is asked when it is picked. */
export const EFFECT_DICE = ["d4", "d6", "d8", "d10", "d12", "d20", "d100"] as const;
export const EFFECT_MAX_DICE = 99;
/** How many dice a typed number means: blank or less than one is 1, never more than 99. */
export const effectDiceCount = (value: unknown): number => Math.max(1, Math.min(EFFECT_MAX_DICE, Math.floor(Number(value)) || 1));
export const EFFECT_MAX_TURNS = 20;
/** The thirteen damage types of D&D 5e (SRD 5.1), offered beside the conditions. */
export const EFFECT_DAMAGE_TYPES = [
  "Acid",
  "Bludgeoning",
  "Cold",
  "Fire",
  "Force",
  "Lightning",
  "Necrotic",
  "Piercing",
  "Poison",
  "Psychic",
  "Radiant",
  "Slashing",
  "Thunder",
] as const;
/**
 * Whether the set-up box takes a die and a modifier (owner, 2026-12-22 01:02 ET): yes with a
 * damage type picked, alone or with a condition; no for a condition on its own, which in 5e
 * deals no damage. With nothing picked yet both stay open.
 */
export const effectTakesDice = (pick: { conditions: readonly string[]; damage: readonly string[] }): boolean =>
  pick.damage.length > 0 || pick.conditions.length === 0;
/**
 * A lasting effect from the set-up box (owner, 2026-12-22): the damage types and conditions
 * picked, how many turns, a die and a modifier. Its name is the damage types then the
 * conditions, or "Damage" when only an amount was given; a modifier without a die is a fixed
 * amount; a condition on its own carries no amount. Null when nothing was picked.
 */
export function buildEffect(input: {
  conditions: readonly string[];
  damage?: readonly string[];
  turns: number;
  die: string;
  /** How many of that die (1 when absent). */
  count?: number;
  modifier: number;
}): { name: string; dice?: string; rounds: number } | null {
  const modifier = Number.isSafeInteger(input.modifier) ? Math.max(-999, Math.min(999, input.modifier)) : 0;
  const die = (EFFECT_DICE as readonly string[]).includes(input.die) ? `${effectDiceCount(input.count)}${input.die}` : "";
  const conditions = input.conditions.map((c) => c.trim()).filter(Boolean);
  const damage = (input.damage ?? []).filter((d) => (EFFECT_DAMAGE_TYPES as readonly string[]).includes(d));
  const amount = die ? `${die}${modifier > 0 ? `+${modifier}` : modifier < 0 ? modifier : ""}` : modifier > 0 ? String(modifier) : "";
  const dice = effectTakesDice({ conditions, damage }) ? amount : "";
  if (!conditions.length && !damage.length && !dice) return null;
  return {
    name: ([...damage, ...conditions].join(", ") || "Damage").slice(0, 60),
    ...(dice ? { dice } : {}),
    rounds: Math.max(1, Math.min(EFFECT_MAX_TURNS, Math.floor(input.turns) || 1)),
  };
}

// ---- The Encounters screen as drawn on 2026-12-22 (owner: "You may go ahead with 1 through 6").
// Everything below is worked out from the encounter as it is: nothing new is stored.

/** A combatant's name without the tracker's number: "Goblin 2" is a Goblin. */
export const baseName = (name: string) => name.replace(/\s+#?\d+$/, "").trim() || name;
/** One row of the list: a combatant alone, or several enemies of one kind folded together. */
export type OrderBlock = { kind: "one"; c: Combatant } | { kind: "group"; key: string; name: string; members: Combatant[] };
/**
 * Enemy groups (proposal 4): creatures that are not party characters, stand next to each other
 * in the order, and share a name (numbers aside), a side and an initiative fold into one row.
 * Each still takes its own turn.
 */
export function orderBlocks(combatants: readonly Combatant[], party: ReadonlySet<string>): OrderBlock[] {
  const blocks: OrderBlock[] = [];
  for (const c of combatants) {
    const last = blocks[blocks.length - 1];
    const lead = last ? (last.kind === "group" ? last.members[0] : last.c) : null;
    const alike =
      lead && !party.has(c.id) && !party.has(lead.id) && sideOf(c) === sideOf(lead) && (c.initiative ?? null) === (lead.initiative ?? null) && baseName(c.name).toLowerCase() === baseName(lead.name).toLowerCase();
    if (!last || !alike) blocks.push({ kind: "one", c });
    else if (last.kind === "group") last.members.push(c);
    else blocks[blocks.length - 1] = { kind: "group", key: last.c.id, name: baseName(last.c.name), members: [last.c, c] };
  }
  return blocks;
}
/**
 * The coming turns (proposal 1): from whoever is up, through the rest of this round, then the
 * start of the next. `nextRoundAt` is where the next round begins in that list (its length when
 * nobody is up yet). With `skipDefeated`, enemies at 0 HP are left out, as Next turn leaves them.
 */
export function comingTurns(e: Encounter, skipDefeated = false): { order: Combatant[]; nextRoundAt: number } {
  const list = e.combatants.filter((c) => c.id === e.activeId || !(skipDefeated && c.hp === 0 && sideOf(c) === "enemy"));
  const at = list.findIndex((c) => c.id === e.activeId);
  if (at < 0) return { order: list, nextRoundAt: list.length };
  return { order: [...list.slice(at), ...list.slice(0, at)], nextRoundAt: list.length - at };
}
/** At half its hit points or fewer, and still up. A label only: nothing follows from it. */
export const isBloodied = (c: Combatant) => c.hp > 0 && c.maxHp > 0 && c.hp * 2 <= c.maxHp;
/** A lasting effect as a badge: what it is, the turns left, and whether it is damage (red) or a condition (gold). */
export function effectBadge(x: Effect): { text: string; damage: boolean } {
  const damage = !!x.dice || EFFECT_DAMAGE_TYPES.some((type) => x.name.toLowerCase().split(/[,\s]+/).includes(type.toLowerCase()));
  return { text: `${x.dice ? `${x.dice} ` : ""}${x.name}${x.rounds ? ` · ${x.rounds}` : ""}`, damage };
}
